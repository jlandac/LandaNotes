import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createLandaEngine,
  normalizeRelativePath,
  parseMarkdownFile,
  serializeMarkdownFile,
  type Actor,
  type LandaEngine,
} from '../index.js';

describe('@landanotes/core', () => {
  let tmpDir: string;
  let engine: LandaEngine;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'landanotes-core-'));
    engine = createLandaEngine(tmpDir, { watch: false });
  });

  afterEach(async () => {
    await engine.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('prevents path traversal and normalizes note paths', () => {
    expect(normalizeRelativePath('projects/plan', true)).toBe('projects/plan.md');
    expect(() => normalizeRelativePath('../secret.md', true)).toThrow();
    expect(() => normalizeRelativePath('.landanotes/index.db', false)).toThrow();
  });

  it('round-trips markdown with YAML frontmatter and custom properties', () => {
    const raw = serializeMarkdownFile({
      title: 'Roadmap Q1',
      tags: ['producto', 'ia'],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      properties: { status: 'activo', priority: 'alta' },
      content: '# Roadmap\n\n- [x] Diseñar core',
    });

    const parsed = parseMarkdownFile(raw, 'Roadmap.md');
    expect(parsed.title).toBe('Roadmap Q1');
    expect(parsed.tags).toEqual(['producto', 'ia']);
    expect(parsed.properties).toEqual({ status: 'activo', priority: 'alta' });
    expect(parsed.content).toContain('Diseñar core');
  });

  it('enforces multi-user permissions, folder inheritance, share links, and filtered FTS5 search', () => {
    const alice = engine.auth.register({
      email: 'alice@example.com',
      name: 'Alice',
      password: 'password123',
    });
    const bob = engine.auth.register({
      email: 'bob@example.com',
      name: 'Bob',
      password: 'password123',
    });

    expect(alice.role).toBe('admin');
    expect(bob.role).toBe('member');

    const aliceActor: Actor = { type: 'user', userId: alice.id, userRole: alice.role };
    const bobActor: Actor = { type: 'user', userId: bob.id, userRole: bob.role };

    // Alice creates two notes
    engine.vault.createNote(aliceActor, {
      path: 'privado/secreto.md',
      title: 'Plan Secreto',
      content: 'Contenido confidencial sobre arquitectura cuántica',
      tags: ['confidencial'],
    });

    engine.vault.createNote(aliceActor, {
      path: 'equipo/guia.md',
      title: 'Guía del Equipo',
      content: 'Manual compartido de onboarding para desarrolladores',
      tags: ['equipo'],
    });

    // Bob cannot read or search Alice's notes before sharing
    expect(() => engine.vault.readNote(bobActor, 'privado/secreto.md')).toThrow(/Forbidden/);
    expect(engine.vault.search(bobActor, 'cuántica')).toHaveLength(0);
    expect(engine.vault.search(bobActor, 'onboarding')).toHaveLength(0);

    // Alice shares the "equipo" folder with Bob as viewer (inherited by equipo/guia.md)
    engine.permissions.grantPermission(aliceActor, {
      resourceType: 'folder',
      resourcePath: 'equipo',
      targetUserId: bob.id,
      role: 'viewer',
    });

    const bobRead = engine.vault.readNote(bobActor, 'equipo/guia.md');
    expect(bobRead.access).toBe('viewer');
    expect(engine.vault.search(bobActor, 'onboarding')).toHaveLength(1);
    expect(engine.vault.search(bobActor, 'cuántica')).toHaveLength(0);

    // Viewer cannot write
    expect(() =>
      engine.vault.updateNote(bobActor, 'equipo/guia.md', { content: 'Editado por Bob' })
    ).toThrow(/Forbidden/);

    // Upgrade Bob to editor on the note
    engine.permissions.grantPermission(aliceActor, {
      resourceType: 'note',
      resourcePath: 'equipo/guia.md',
      targetUserId: bob.id,
      role: 'editor',
    });
    const updated = engine.vault.updateNote(bobActor, 'equipo/guia.md', {
      content: 'Manual actualizado colaborativamente por Bob',
    });
    expect(updated.content).toContain('colaborativamente');

    // Public share link
    const link = engine.permissions.createShareLink(aliceActor, {
      resourceType: 'note',
      resourcePath: 'privado/secreto.md',
      access: 'viewer',
    });
    const guestActor: Actor = { type: 'share', shareToken: link.token };
    expect(engine.vault.readNote(guestActor, 'privado/secreto.md').title).toBe('Plan Secreto');

    // Revoking link removes access
    engine.permissions.revokeShareLink(aliceActor, link.id);
    expect(() => engine.vault.readNote(guestActor, 'privado/secreto.md')).toThrow(/Forbidden/);
  });

  it('creates and validates API tokens for MCP agents', () => {
    const alice = engine.auth.register({
      email: 'alice@example.com',
      name: 'Alice',
      password: 'password123',
    });
    const { token, info } = engine.auth.createApiToken(alice.id, 'Antigravity');
    expect(token.startsWith('ln_')).toBe(true);
    expect(engine.auth.validateApiToken(token)?.id).toBe(alice.id);

    engine.auth.deleteApiToken(alice.id, info.id);
    expect(engine.auth.validateApiToken(token)).toBeNull();
  });

  it('indexes [[wikilinks]], resolves backlinks & knowledge graph, and performs semantic search', async () => {
    const alice = engine.auth.register({
      email: 'alice@example.com',
      name: 'Alice',
      password: 'password123',
    });
    const aliceActor: Actor = { type: 'user', userId: alice.id, userRole: alice.role };

    engine.vault.createNote(aliceActor, {
      path: 'Arquitectura.md',
      title: 'Arquitectura del Sistema',
      content: 'Diseño de microservicios, bases de datos SQLite y sincronización en tiempo real.',
      tags: ['ingenieria'],
      properties: { status: 'activo' },
    });

    engine.vault.createNote(aliceActor, {
      path: 'Roadmap.md',
      title: 'Roadmap 2026',
      content: 'Ver detalles técnicos en [[Arquitectura]] y revisar [[Nota Pendiente]].',
      tags: ['producto'],
      properties: { status: 'en progreso' },
    });

    const archLinks = engine.vault.getNoteLinks(aliceActor, 'Arquitectura.md');
    expect(archLinks.backlinks).toHaveLength(1);
    expect(archLinks.backlinks[0].sourcePath).toBe('Roadmap.md');

    const roadmapLinks = engine.vault.getNoteLinks(aliceActor, 'Roadmap.md');
    expect(roadmapLinks.outgoing).toHaveLength(2);
    expect(roadmapLinks.outgoing.find((l) => l.rawTarget === 'Arquitectura')?.exists).toBe(true);
    expect(roadmapLinks.outgoing.find((l) => l.rawTarget === 'Nota Pendiente')?.exists).toBe(false);

    const graph = engine.vault.getGraph(aliceActor);
    expect(graph.nodes).toHaveLength(2);
    expect(graph.edges).toEqual([{ source: 'Roadmap.md', target: 'Arquitectura.md' }]);

    const semantic = await engine.vault.semanticSearch(aliceActor, 'sincronizacion base de datos sqlite');
    expect(semantic.length).toBeGreaterThan(0);
    expect(semantic[0].path).toBe('Arquitectura.md');
    expect(semantic[0].score).toBeGreaterThan(0.1);
  });
});
