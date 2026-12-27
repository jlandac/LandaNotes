import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export class LandaDatabase {
  public readonly db: DatabaseSync;
  public readonly dbPath: string;

  constructor(vaultRoot: string) {
    const metaDir = path.join(path.resolve(vaultRoot), '.landanotes');
    fs.mkdirSync(metaDir, { recursive: true });
    this.dbPath = path.join(metaDir, 'index.db');
    this.db = new DatabaseSync(this.dbPath);

    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;
    `);

    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'member',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

      CREATE TABLE IF NOT EXISTS api_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        prefix TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        last_used_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_api_tokens_user ON api_tokens(user_id);

      CREATE TABLE IF NOT EXISTS notes (
        path TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        folder TEXT NOT NULL DEFAULT '',
        excerpt TEXT NOT NULL DEFAULT '',
        properties_json TEXT NOT NULL DEFAULT '{}',
        owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        mtime_ms REAL NOT NULL DEFAULT 0
      );

      CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(folder);
      CREATE INDEX IF NOT EXISTS idx_notes_owner ON notes(owner_id);

      CREATE TABLE IF NOT EXISTS note_tags (
        note_path TEXT NOT NULL REFERENCES notes(path) ON DELETE CASCADE,
        tag TEXT NOT NULL,
        PRIMARY KEY (note_path, tag)
      );

      CREATE INDEX IF NOT EXISTS idx_note_tags_tag ON note_tags(tag);

      CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
        path UNINDEXED,
        title,
        tags,
        body,
        tokenize='unicode61'
      );

      CREATE TABLE IF NOT EXISTS permissions (
        id TEXT PRIMARY KEY,
        resource_type TEXT NOT NULL CHECK (resource_type IN ('note', 'folder')),
        resource_path TEXT NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
        created_at TEXT NOT NULL,
        UNIQUE(resource_type, resource_path, user_id)
      );

      CREATE INDEX IF NOT EXISTS idx_permissions_resource ON permissions(resource_type, resource_path);
      CREATE INDEX IF NOT EXISTS idx_permissions_user ON permissions(user_id);

      CREATE TABLE IF NOT EXISTS share_links (
        id TEXT PRIMARY KEY,
        token TEXT NOT NULL UNIQUE,
        resource_type TEXT NOT NULL CHECK (resource_type IN ('note', 'folder')),
        resource_path TEXT NOT NULL,
        access TEXT NOT NULL CHECK (access IN ('viewer', 'editor')),
        created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT,
        revoked_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_share_links_token ON share_links(token);
      CREATE INDEX IF NOT EXISTS idx_share_links_resource ON share_links(resource_type, resource_path);

      CREATE TABLE IF NOT EXISTS note_links (
        source_path TEXT NOT NULL REFERENCES notes(path) ON DELETE CASCADE,
        raw_target TEXT NOT NULL,
        target_key TEXT NOT NULL,
        PRIMARY KEY (source_path, raw_target)
      );

      CREATE INDEX IF NOT EXISTS idx_note_links_target ON note_links(target_key);

      CREATE TABLE IF NOT EXISTS note_embeddings (
        note_path TEXT PRIMARY KEY REFERENCES notes(path) ON DELETE CASCADE,
        model TEXT NOT NULL,
        vector_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  }

  public close(): void {
    this.db.close();
  }
}
