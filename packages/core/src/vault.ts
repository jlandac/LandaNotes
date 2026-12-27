import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import type { DatabaseSync } from 'node:sqlite';
import {
  deriveTitleFromPath,
  extractWikilinks,
  getFolderOfPath,
  normalizeRelativePath,
  normalizeTags,
  parseMarkdownFile,
  resolveVaultAbsolutePath,
  serializeMarkdownFile,
} from './markdown.js';
import { cosineSimilarity, EmbeddingService } from './embeddings.js';
import type { PermissionService } from './permissions.js';
import type {
  AccessRole,
  Actor,
  BacklinkItem,
  CreateNoteInput,
  FolderTreeNode,
  GraphEdge,
  GraphNode,
  KnowledgeGraph,
  Note,
  NoteLinksResponse,
  NoteSummary,
  OutgoingLinkItem,
  SearchResult,
  SemanticSearchResult,
  TagCount,
  UpdateNoteInput,
  VaultEvent,
} from './types.js';

interface NoteRow {
  path: string;
  title: string;
  folder: string;
  excerpt: string;
  properties_json: string;
  owner_id: string | null;
  created_at: string;
  updated_at: string;
  mtime_ms: number;
}

export class VaultService extends EventEmitter {
  public readonly vaultRoot: string;
  public readonly embeddings: EmbeddingService;
  private watcher: FSWatcher | null = null;

  constructor(
    vaultRoot: string,
    private readonly db: DatabaseSync,
    private readonly permissions: PermissionService
  ) {
    super();
    this.vaultRoot = path.resolve(vaultRoot);
    this.embeddings = new EmbeddingService(db);
    fs.mkdirSync(this.vaultRoot, { recursive: true });
    this.syncFromDisk();
  }

  private emitVaultEvent(type: VaultEvent['type'], notePath?: string): void {
    const event: VaultEvent = {
      type,
      path: notePath,
      timestamp: new Date().toISOString(),
    };
    this.emit('change', event);
  }

  public syncFromDisk(): void {
    const diskFiles = new Set<string>();
    const defaultOwner = this.db
      .prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1")
      .get() as { id: string } | undefined;

    const walk = (dir: string, relPrefix: string) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const abs = path.join(dir, entry.name);
        const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          walk(abs, rel);
        } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
          diskFiles.add(rel);
          this.indexFileFromDisk(rel, abs, defaultOwner?.id ?? null);
        }
      }
    };

    walk(this.vaultRoot, '');

    // Remove stale entries from SQLite that no longer exist on disk
    const existingRows = this.db.prepare('SELECT path FROM notes').all() as unknown as Array<{
      path: string;
    }>;
    for (const row of existingRows) {
      if (!diskFiles.has(row.path)) {
        this.removeNoteFromIndex(row.path);
      }
    }
  }

  private indexFileFromDisk(relativePath: string, absPath: string, defaultOwnerId: string | null): void {
    const stat = fs.statSync(absPath);
    const existing = this.db
      .prepare('SELECT mtime_ms, owner_id FROM notes WHERE path = ?')
      .get(relativePath) as { mtime_ms: number; owner_id: string | null } | undefined;

    if (existing && Math.abs(existing.mtime_ms - stat.mtimeMs) < 1) {
      return;
    }

    const raw = fs.readFileSync(absPath, 'utf8');
    const parsed = parseMarkdownFile(raw, relativePath, stat.mtime.toISOString());
    const ownerId = existing?.owner_id ?? defaultOwnerId;

    this.upsertNoteIndex({
      path: relativePath,
      title: parsed.title,
      folder: getFolderOfPath(relativePath),
      excerpt: parsed.excerpt,
      properties: parsed.properties,
      tags: parsed.tags,
      body: parsed.content,
      ownerId,
      createdAt: parsed.createdAt,
      updatedAt: parsed.updatedAt,
      mtimeMs: stat.mtimeMs,
    });
  }

  private upsertNoteIndex(data: {
    path: string;
    title: string;
    folder: string;
    excerpt: string;
    properties: Record<string, unknown>;
    tags: string[];
    body: string;
    ownerId: string | null;
    createdAt: string;
    updatedAt: string;
    mtimeMs: number;
  }): void {
    this.db
      .prepare(
        `INSERT INTO notes (path, title, folder, excerpt, properties_json, owner_id, created_at, updated_at, mtime_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(path) DO UPDATE SET
           title = excluded.title,
           folder = excluded.folder,
           excerpt = excluded.excerpt,
           properties_json = excluded.properties_json,
           owner_id = COALESCE(notes.owner_id, excluded.owner_id),
           created_at = excluded.created_at,
           updated_at = excluded.updated_at,
           mtime_ms = excluded.mtime_ms`
      )
      .run(
        data.path,
        data.title,
        data.folder,
        data.excerpt,
        JSON.stringify(data.properties),
        data.ownerId,
        data.createdAt,
        data.updatedAt,
        data.mtimeMs
      );

    this.db.prepare('DELETE FROM note_tags WHERE note_path = ?').run(data.path);
    const insertTag = this.db.prepare('INSERT OR IGNORE INTO note_tags (note_path, tag) VALUES (?, ?)');
    for (const tag of data.tags) {
      insertTag.run(data.path, tag);
    }

    this.db.prepare('DELETE FROM notes_fts WHERE path = ?').run(data.path);
    this.db
      .prepare('INSERT INTO notes_fts (path, title, tags, body) VALUES (?, ?, ?, ?)')
      .run(data.path, data.title, data.tags.join(' '), data.body);

    // Index [[wikilinks]]
    this.db.prepare('DELETE FROM note_links WHERE source_path = ?').run(data.path);
    const links = extractWikilinks(data.body);
    if (links.length > 0) {
      const insertLink = this.db.prepare(
        'INSERT OR IGNORE INTO note_links (source_path, raw_target, target_key) VALUES (?, ?, ?)'
      );
      for (const rawTarget of links) {
        const key = rawTarget.replace(/\.md$/i, '').trim().toLowerCase();
        insertLink.run(data.path, rawTarget, key);
      }
    }

    // Index semantic vector
    this.embeddings.upsertEmbeddingSync(
      data.path,
      `${data.title}\n${data.tags.join(' ')}\n${data.body}`
    );
  }

  private removeNoteFromIndex(relativePath: string): void {
    this.db.prepare('DELETE FROM notes_fts WHERE path = ?').run(relativePath);
    this.db.prepare('DELETE FROM note_tags WHERE note_path = ?').run(relativePath);
    this.db.prepare('DELETE FROM note_links WHERE source_path = ?').run(relativePath);
    this.embeddings.removeEmbedding(relativePath);
    this.db.prepare('DELETE FROM notes WHERE path = ?').run(relativePath);
  }

  private getTagsForNote(notePath: string): string[] {
    const rows = this.db
      .prepare('SELECT tag FROM note_tags WHERE note_path = ? ORDER BY tag ASC')
      .all(notePath) as unknown as Array<{ tag: string }>;
    return rows.map((r) => r.tag);
  }

  private rowToSummary(row: NoteRow, access?: AccessRole): NoteSummary {
    let properties: Record<string, unknown> = {};
    try {
      properties = JSON.parse(row.properties_json) as Record<string, unknown>;
    } catch {
      properties = {};
    }
    return {
      path: row.path,
      title: row.title,
      folder: row.folder,
      tags: this.getTagsForNote(row.path),
      excerpt: row.excerpt,
      properties,
      ownerId: row.owner_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      access,
    };
  }

  public listNotes(
    actor: Actor,
    filters?: { folder?: string; tag?: string; limit?: number }
  ): NoteSummary[] {
    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (filters?.folder !== undefined && filters.folder !== '') {
      const normalizedFolder = normalizeRelativePath(filters.folder, false);
      conditions.push('(n.folder = ? OR n.folder LIKE ?)');
      params.push(normalizedFolder, `${normalizedFolder}/%`);
    }

    let sql = 'SELECT n.* FROM notes n';
    if (filters?.tag) {
      sql += ' JOIN note_tags t ON t.note_path = n.path';
      conditions.push('t.tag = ?');
      params.push(filters.tag.replace(/^#/, ''));
    }

    if (conditions.length > 0) {
      sql += ` WHERE ${conditions.join(' AND ')}`;
    }
    sql += ' ORDER BY n.updated_at DESC';

    const rows = this.db.prepare(sql).all(...params) as unknown as NoteRow[];
    const results: NoteSummary[] = [];
    const limit = filters?.limit ?? 500;

    for (const row of rows) {
      const access = this.permissions.resolveNoteAccess(actor, row.path);
      if (access) {
        results.push(this.rowToSummary(row, access));
        if (results.length >= limit) break;
      }
    }
    return results;
  }

  public getTree(actor: Actor): FolderTreeNode[] {
    const accessibleNotes = this.listNotes(actor);
    const root: FolderTreeNode = {
      name: '',
      path: '',
      type: 'folder',
      children: [],
    };

    const folderMap = new Map<string, FolderTreeNode>();
    folderMap.set('', root);

    const ensureFolder = (folderPath: string): FolderTreeNode => {
      if (folderMap.has(folderPath)) return folderMap.get(folderPath)!;
      const parts = folderPath.split('/');
      let currentPath = '';
      let parent = root;
      for (const part of parts) {
        currentPath = currentPath ? `${currentPath}/${part}` : part;
        let node = folderMap.get(currentPath);
        if (!node) {
          node = {
            name: part,
            path: currentPath,
            type: 'folder',
            children: [],
          };
          parent.children!.push(node);
          folderMap.set(currentPath, node);
        }
        parent = node;
      }
      return parent;
    };

    // Include empty folders on disk if user is admin or system
    if (actor.type === 'system' || actor.userRole === 'admin') {
      const walkFolders = (dir: string, prefix: string) => {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.name.startsWith('.')) continue;
          if (entry.isDirectory()) {
            const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
            ensureFolder(rel);
            walkFolders(path.join(dir, entry.name), rel);
          }
        }
      };
      walkFolders(this.vaultRoot, '');
    }

    for (const note of accessibleNotes) {
      const parent = ensureFolder(note.folder);
      parent.children!.push({
        name: note.path.split('/').pop() ?? note.path,
        path: note.path,
        type: 'note',
        title: note.title,
        tags: note.tags,
        access: note.access,
      });
    }

    const sortNodes = (nodes: FolderTreeNode[]) => {
      nodes.sort((a, b) => {
        if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
        return (a.title ?? a.name).localeCompare(b.title ?? b.name, 'es');
      });
      for (const n of nodes) {
        if (n.children) sortNodes(n.children);
      }
    };
    sortNodes(root.children!);
    return root.children!;
  }

  public readNote(actor: Actor, rawPath: string): Note {
    const notePath = normalizeRelativePath(rawPath, true);
    const absPath = resolveVaultAbsolutePath(this.vaultRoot, notePath);

    if (!fs.existsSync(absPath)) {
      throw new Error(`Note not found: ${notePath}`);
    }

    const access = this.permissions.resolveNoteAccess(actor, notePath);
    if (!access) {
      throw new Error(`Forbidden: you do not have access to ${notePath}`);
    }

    const raw = fs.readFileSync(absPath, 'utf8');
    const stat = fs.statSync(absPath);
    const parsed = parseMarkdownFile(raw, notePath, stat.mtime.toISOString());

    const row = this.db.prepare('SELECT owner_id FROM notes WHERE path = ?').get(notePath) as
      | { owner_id: string | null }
      | undefined;

    return {
      path: notePath,
      title: parsed.title,
      folder: getFolderOfPath(notePath),
      tags: parsed.tags,
      excerpt: parsed.excerpt,
      properties: parsed.properties,
      ownerId: row?.owner_id ?? null,
      createdAt: parsed.createdAt,
      updatedAt: parsed.updatedAt,
      access,
      content: parsed.content,
    };
  }

  public createNote(actor: Actor, input: CreateNoteInput): Note {
    if (actor.type === 'share') {
      throw new Error('Forbidden: share links cannot create new notes');
    }

    const notePath = normalizeRelativePath(input.path, true);
    const absPath = resolveVaultAbsolutePath(this.vaultRoot, notePath);
    if (fs.existsSync(absPath)) {
      throw new Error(`Note already exists: ${notePath}`);
    }

    const now = new Date().toISOString();
    const title = input.title?.trim() || deriveTitleFromPath(notePath);
    const tags = normalizeTags(input.tags);
    const properties = input.properties ?? {};
    const content = input.content ?? '';

    const serialized = serializeMarkdownFile({
      title,
      tags,
      createdAt: now,
      updatedAt: now,
      properties,
      content,
    });

    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, serialized, 'utf8');
    const stat = fs.statSync(absPath);

    const parsed = parseMarkdownFile(serialized, notePath, now);
    const ownerId =
      actor.userId ??
      ((this.db
        .prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1")
        .get() as { id: string } | undefined)?.id ?? null);

    this.upsertNoteIndex({
      path: notePath,
      title: parsed.title,
      folder: getFolderOfPath(notePath),
      excerpt: parsed.excerpt,
      properties: parsed.properties,
      tags: parsed.tags,
      body: parsed.content,
      ownerId,
      createdAt: parsed.createdAt,
      updatedAt: parsed.updatedAt,
      mtimeMs: stat.mtimeMs,
    });

    this.emitVaultEvent('note:created', notePath);
    return this.readNote(actor, notePath);
  }

  public updateNote(actor: Actor, rawPath: string, input: UpdateNoteInput): Note {
    const notePath = normalizeRelativePath(rawPath, true);
    const absPath = resolveVaultAbsolutePath(this.vaultRoot, notePath);

    if (!fs.existsSync(absPath)) {
      throw new Error(`Note not found: ${notePath}`);
    }
    if (!this.permissions.canWriteNote(actor, notePath)) {
      throw new Error(`Forbidden: you do not have write access to ${notePath}`);
    }

    const currentRaw = fs.readFileSync(absPath, 'utf8');
    const current = parseMarkdownFile(currentRaw, notePath);
    const now = new Date().toISOString();

    const nextTitle = input.title !== undefined ? input.title.trim() || current.title : current.title;
    const nextTags = input.tags !== undefined ? normalizeTags(input.tags) : current.tags;
    const nextProperties =
      input.properties !== undefined ? input.properties : current.properties;
    const nextContent = input.content !== undefined ? input.content : current.content;

    const serialized = serializeMarkdownFile({
      title: nextTitle,
      tags: nextTags,
      createdAt: current.createdAt,
      updatedAt: now,
      properties: nextProperties,
      content: nextContent,
    });

    fs.writeFileSync(absPath, serialized, 'utf8');
    const stat = fs.statSync(absPath);
    const parsed = parseMarkdownFile(serialized, notePath, now);

    const row = this.db.prepare('SELECT owner_id FROM notes WHERE path = ?').get(notePath) as
      | { owner_id: string | null }
      | undefined;

    this.upsertNoteIndex({
      path: notePath,
      title: parsed.title,
      folder: getFolderOfPath(notePath),
      excerpt: parsed.excerpt,
      properties: parsed.properties,
      tags: parsed.tags,
      body: parsed.content,
      ownerId: row?.owner_id ?? actor.userId ?? null,
      createdAt: parsed.createdAt,
      updatedAt: parsed.updatedAt,
      mtimeMs: stat.mtimeMs,
    });

    this.emitVaultEvent('note:updated', notePath);
    return this.readNote(actor, notePath);
  }

  public appendToNote(actor: Actor, rawPath: string, addition: string): Note {
    const existing = this.readNote(actor, rawPath);
    const separator = existing.content.trim().length > 0 ? '\n\n' : '';
    return this.updateNote(actor, rawPath, {
      content: `${existing.content.trimEnd()}${separator}${addition}`,
    });
  }

  public moveNote(actor: Actor, rawFrom: string, rawTo: string): Note {
    const fromPath = normalizeRelativePath(rawFrom, true);
    const toPath = normalizeRelativePath(rawTo, true);

    if (fromPath === toPath) return this.readNote(actor, fromPath);
    if (this.permissions.resolveNoteAccess(actor, fromPath) !== 'owner') {
      throw new Error('Forbidden: only the owner can move or rename a note');
    }

    const fromAbs = resolveVaultAbsolutePath(this.vaultRoot, fromPath);
    const toAbs = resolveVaultAbsolutePath(this.vaultRoot, toPath);
    if (!fs.existsSync(fromAbs)) {
      throw new Error(`Note not found: ${fromPath}`);
    }
    if (fs.existsSync(toAbs)) {
      throw new Error(`Target note already exists: ${toPath}`);
    }

    const existingRow = this.db
      .prepare('SELECT owner_id FROM notes WHERE path = ?')
      .get(fromPath) as { owner_id: string | null } | undefined;

    fs.mkdirSync(path.dirname(toAbs), { recursive: true });
    fs.renameSync(fromAbs, toAbs);

    this.removeNoteFromIndex(fromPath);
    this.permissions.migrateResourcePath(fromPath, toPath, 'note');
    this.indexFileFromDisk(toPath, toAbs, existingRow?.owner_id ?? actor.userId ?? null);

    this.emitVaultEvent('tree:changed', toPath);
    return this.readNote(actor, toPath);
  }

  public deleteNote(actor: Actor, rawPath: string): void {
    const notePath = normalizeRelativePath(rawPath, true);
    if (this.permissions.resolveNoteAccess(actor, notePath) !== 'owner') {
      throw new Error('Forbidden: only the owner can delete a note');
    }

    const absPath = resolveVaultAbsolutePath(this.vaultRoot, notePath);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Note not found: ${notePath}`);
    }

    fs.unlinkSync(absPath);
    this.removeNoteFromIndex(notePath);
    this.db
      .prepare("DELETE FROM permissions WHERE resource_type = 'note' AND resource_path = ?")
      .run(notePath);
    this.db
      .prepare("DELETE FROM share_links WHERE resource_type = 'note' AND resource_path = ?")
      .run(notePath);

    this.emitVaultEvent('note:deleted', notePath);
  }

  public createFolder(actor: Actor, rawFolderPath: string): string {
    if (actor.type === 'share') {
      throw new Error('Forbidden: share links cannot create folders');
    }
    const folderPath = normalizeRelativePath(rawFolderPath, false);
    if (!folderPath) throw new Error('Folder path cannot be empty');
    const absPath = resolveVaultAbsolutePath(this.vaultRoot, folderPath);
    fs.mkdirSync(absPath, { recursive: true });
    this.emitVaultEvent('tree:changed', folderPath);
    return folderPath;
  }

  public search(
    actor: Actor,
    query: string,
    options?: { folder?: string; tag?: string; limit?: number }
  ): SearchResult[] {
    const trimmed = query.trim();
    const limit = options?.limit ?? 30;

    if (!trimmed) {
      return this.listNotes(actor, { ...options, limit }).map((n) => ({
        path: n.path,
        title: n.title,
        folder: n.folder,
        tags: n.tags,
        snippet: n.excerpt,
        updatedAt: n.updatedAt,
        access: n.access ?? 'viewer',
      }));
    }

    // Build safe FTS5 prefix query from words
    const tokens = trimmed
      .replace(/["'()*^:]/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .map((t) => `"${t}"*`);

    if (tokens.length === 0) return [];
    const ftsQuery = tokens.join(' AND ');

    const rows = this.db
      .prepare(
        `SELECT n.path, n.title, n.folder, n.updated_at,
                snippet(notes_fts, 3, '<mark>', '</mark>', '…', 20) as snippet
         FROM notes_fts
         JOIN notes n ON n.path = notes_fts.path
         WHERE notes_fts MATCH ?
         ORDER BY bm25(notes_fts, 1.0, 5.0, 2.0, 1.0)
         LIMIT 200`
      )
      .all(ftsQuery) as unknown as Array<{
      path: string;
      title: string;
      folder: string;
      updated_at: string;
      snippet: string;
    }>;

    const results: SearchResult[] = [];
    const normalizedFolder = options?.folder
      ? normalizeRelativePath(options.folder, false)
      : undefined;
    const targetTag = options?.tag?.replace(/^#/, '');

    for (const row of rows) {
      const access = this.permissions.resolveNoteAccess(actor, row.path);
      if (!access) continue;

      if (
        normalizedFolder &&
        row.folder !== normalizedFolder &&
        !row.folder.startsWith(`${normalizedFolder}/`)
      ) {
        continue;
      }

      const tags = this.getTagsForNote(row.path);
      if (targetTag && !tags.includes(targetTag)) continue;

      results.push({
        path: row.path,
        title: row.title,
        folder: row.folder,
        tags,
        snippet: row.snippet || '',
        updatedAt: row.updated_at,
        access,
      });

      if (results.length >= limit) break;
    }

    return results;
  }

  public listTags(actor: Actor): TagCount[] {
    const notes = this.listNotes(actor);
    const counts = new Map<string, number>();
    for (const note of notes) {
      for (const tag of note.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }

  private resolveWikilinkTarget(
    targetKey: string,
    notesIndex: Map<string, NoteSummary>,
    byBaseName: Map<string, NoteSummary>,
    byTitle: Map<string, NoteSummary>
  ): NoteSummary | null {
    const normalizedPath = targetKey.endsWith('.md') ? targetKey : `${targetKey}.md`;
    return (
      notesIndex.get(normalizedPath) ??
      byBaseName.get(targetKey) ??
      byTitle.get(targetKey) ??
      null
    );
  }

  private buildNoteLookups(notes: NoteSummary[]) {
    const byPath = new Map<string, NoteSummary>();
    const byBaseName = new Map<string, NoteSummary>();
    const byTitle = new Map<string, NoteSummary>();
    for (const n of notes) {
      byPath.set(n.path.toLowerCase(), n);
      const base = (n.path.split('/').pop() ?? n.path).replace(/\.md$/i, '').toLowerCase();
      if (!byBaseName.has(base)) byBaseName.set(base, n);
      const titleKey = n.title.trim().toLowerCase();
      if (!byTitle.has(titleKey)) byTitle.set(titleKey, n);
    }
    return { byPath, byBaseName, byTitle };
  }

  public getNoteLinks(actor: Actor, rawNotePath: string): NoteLinksResponse {
    const notePath = normalizeRelativePath(rawNotePath, true);
    if (!this.permissions.canReadNote(actor, notePath)) {
      throw new Error(`Forbidden: you do not have access to ${notePath}`);
    }

    const accessible = this.listNotes(actor);
    const { byPath, byBaseName, byTitle } = this.buildNoteLookups(accessible);
    const targetNote = byPath.get(notePath.toLowerCase());
    const targetKeys = new Set<string>([
      notePath.replace(/\.md$/i, '').toLowerCase(),
      (notePath.split('/').pop() ?? notePath).replace(/\.md$/i, '').toLowerCase(),
    ]);
    if (targetNote) {
      targetKeys.add(targetNote.title.trim().toLowerCase());
    }

    // Outgoing links from this note
    const outRows = this.db
      .prepare('SELECT raw_target, target_key FROM note_links WHERE source_path = ?')
      .all(notePath) as unknown as Array<{ raw_target: string; target_key: string }>;

    const outgoing: OutgoingLinkItem[] = outRows.map((r) => {
      const resolved = this.resolveWikilinkTarget(r.target_key, byPath, byBaseName, byTitle);
      return {
        rawTarget: r.raw_target,
        resolvedPath: resolved?.path ?? null,
        resolvedTitle: resolved?.title ?? null,
        exists: Boolean(resolved),
      };
    });

    // Incoming backlinks from other accessible notes
    const allLinkRows = this.db
      .prepare('SELECT source_path, target_key FROM note_links WHERE source_path != ?')
      .all(notePath) as unknown as Array<{ source_path: string; target_key: string }>;

    const seenSources = new Set<string>();
    const backlinks: BacklinkItem[] = [];
    for (const row of allLinkRows) {
      if (!targetKeys.has(row.target_key)) continue;
      if (seenSources.has(row.source_path)) continue;
      const sourceNote = byPath.get(row.source_path.toLowerCase());
      if (!sourceNote) continue; // Not accessible to actor
      seenSources.add(row.source_path);
      backlinks.push({
        sourcePath: sourceNote.path,
        sourceTitle: sourceNote.title,
        excerpt: sourceNote.excerpt,
        updatedAt: sourceNote.updatedAt,
      });
    }

    return { backlinks, outgoing };
  }

  public getGraph(actor: Actor): KnowledgeGraph {
    const accessible = this.listNotes(actor);
    const { byPath, byBaseName, byTitle } = this.buildNoteLookups(accessible);
    const accessiblePaths = new Set(accessible.map((n) => n.path));

    const linkRows = this.db
      .prepare('SELECT source_path, target_key FROM note_links')
      .all() as unknown as Array<{ source_path: string; target_key: string }>;

    const edgeSet = new Set<string>();
    const edges: GraphEdge[] = [];
    const degree = new Map<string, number>();

    for (const row of linkRows) {
      if (!accessiblePaths.has(row.source_path)) continue;
      const resolved = this.resolveWikilinkTarget(row.target_key, byPath, byBaseName, byTitle);
      if (!resolved || resolved.path === row.source_path) continue;
      const key = `${row.source_path}::${resolved.path}`;
      if (edgeSet.has(key)) continue;
      edgeSet.add(key);
      edges.push({ source: row.source_path, target: resolved.path });
      degree.set(row.source_path, (degree.get(row.source_path) ?? 0) + 1);
      degree.set(resolved.path, (degree.get(resolved.path) ?? 0) + 1);
    }

    const nodes: GraphNode[] = accessible.map((n) => ({
      id: n.path,
      title: n.title,
      folder: n.folder,
      tags: n.tags,
      linkCount: degree.get(n.path) ?? 0,
    }));

    return { nodes, edges };
  }

  public async semanticSearch(
    actor: Actor,
    query: string,
    options?: { folder?: string; tag?: string; limit?: number }
  ): Promise<SemanticSearchResult[]> {
    const trimmed = query.trim();
    const limit = options?.limit ?? 20;
    if (!trimmed) return [];

    const queryVec = await this.embeddings.computeAsync(trimmed);
    const accessible = this.listNotes(actor, {
      folder: options?.folder,
      tag: options?.tag,
      limit: 1000,
    });
    const accessibleMap = new Map(accessible.map((n) => [n.path, n]));

    const allVecs = this.embeddings.getAllEmbeddings();
    const scored: SemanticSearchResult[] = [];

    for (const item of allVecs) {
      const note = accessibleMap.get(item.notePath);
      if (!note) continue;
      const score = cosineSimilarity(queryVec, item.vector);
      if (score <= 0.05) continue;
      scored.push({
        path: note.path,
        title: note.title,
        folder: note.folder,
        tags: note.tags,
        excerpt: note.excerpt,
        score: Math.round(score * 1000) / 1000,
        updatedAt: note.updatedAt,
        access: note.access ?? 'viewer',
      });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit);
  }

  public startWatching(): void {
    if (this.watcher) return;
    this.watcher = chokidar.watch(this.vaultRoot, {
      ignored: (p) => path.basename(p).startsWith('.') || p.includes(`${path.sep}.landanotes`),
      ignoreInitial: true,
      awaitWriteFinish: {
        stabilityThreshold: 120,
        pollInterval: 40,
      },
    });

    const toRel = (abs: string) =>
      path.relative(this.vaultRoot, abs).replace(/\\/g, '/');

    const getDefaultOwnerId = () =>
      (this.db
        .prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1")
        .get() as { id: string } | undefined)?.id ?? null;

    this.watcher.on('add', (abs) => {
      if (!abs.toLowerCase().endsWith('.md')) return;
      const rel = toRel(abs);
      this.indexFileFromDisk(rel, abs, getDefaultOwnerId());
      this.emitVaultEvent('note:created', rel);
    });

    this.watcher.on('change', (abs) => {
      if (!abs.toLowerCase().endsWith('.md')) return;
      const rel = toRel(abs);
      this.indexFileFromDisk(rel, abs, getDefaultOwnerId());
      this.emitVaultEvent('note:updated', rel);
    });

    this.watcher.on('unlink', (abs) => {
      if (!abs.toLowerCase().endsWith('.md')) return;
      const rel = toRel(abs);
      this.removeNoteFromIndex(rel);
      this.emitVaultEvent('note:deleted', rel);
    });

    this.watcher.on('addDir', () => this.emitVaultEvent('tree:changed'));
    this.watcher.on('unlinkDir', () => this.emitVaultEvent('tree:changed'));
  }

  public async stopWatching(): Promise<void> {
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }
  }
}
