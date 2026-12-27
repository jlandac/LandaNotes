import { Hono } from 'hono';
import type { LandaEngine } from '@landanotes/core';
import { type AuthEnv, HttpError, requireAuth } from '../middleware/auth.js';

function mapServiceError(err: unknown): never {
  const msg = err instanceof Error ? err.message : 'Operation failed';
  if (msg.startsWith('Forbidden')) throw new HttpError(403, msg);
  if (msg.includes('not found')) throw new HttpError(404, msg);
  if (msg.includes('already exists')) throw new HttpError(409, msg);
  throw new HttpError(400, msg);
}

export function createNotesRoutes(engine: LandaEngine): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>();

  app.get('/tree', (c) => {
    const actor = requireAuth(c);
    return c.json({ tree: engine.vault.getTree(actor) });
  });

  app.get('/notes', (c) => {
    const actor = requireAuth(c);
    const folder = c.req.query('folder');
    const tag = c.req.query('tag');
    const limit = c.req.query('limit') ? Number(c.req.query('limit')) : undefined;
    return c.json({
      notes: engine.vault.listNotes(actor, { folder, tag, limit }),
    });
  });

  app.get('/notes/read', (c) => {
    const actor = requireAuth(c);
    const notePath = c.req.query('path');
    if (!notePath) throw new HttpError(400, 'Missing "path" query parameter');
    try {
      const note = engine.vault.readNote(actor, notePath);
      return c.json({ note });
    } catch (err) {
      mapServiceError(err);
    }
  });

  app.get('/notes/links', (c) => {
    const actor = requireAuth(c);
    const notePath = c.req.query('path');
    if (!notePath) throw new HttpError(400, 'Missing "path" query parameter');
    try {
      const links = engine.vault.getNoteLinks(actor, notePath);
      return c.json(links);
    } catch (err) {
      mapServiceError(err);
    }
  });

  app.get('/graph', (c) => {
    const actor = requireAuth(c);
    return c.json(engine.vault.getGraph(actor));
  });

  app.post('/notes', async (c) => {
    const actor = requireAuth(c);
    const body = (await c.req.json()) as {
      path?: string;
      title?: string;
      content?: string;
      tags?: string[];
      properties?: Record<string, unknown>;
    };
    if (!body.path) throw new HttpError(400, 'Missing "path" in request body');
    try {
      const note = engine.vault.createNote(actor, {
        path: body.path,
        title: body.title,
        content: body.content,
        tags: body.tags,
        properties: body.properties,
      });
      return c.json({ note }, 201);
    } catch (err) {
      mapServiceError(err);
    }
  });

  app.put('/notes', async (c) => {
    const actor = requireAuth(c);
    const body = (await c.req.json()) as {
      path?: string;
      title?: string;
      content?: string;
      tags?: string[];
      properties?: Record<string, unknown>;
    };
    if (!body.path) throw new HttpError(400, 'Missing "path" in request body');
    try {
      const note = engine.vault.updateNote(actor, body.path, {
        title: body.title,
        content: body.content,
        tags: body.tags,
        properties: body.properties,
      });
      return c.json({ note });
    } catch (err) {
      mapServiceError(err);
    }
  });

  app.patch('/notes/move', async (c) => {
    const actor = requireAuth(c);
    const body = (await c.req.json()) as { fromPath?: string; toPath?: string };
    if (!body.fromPath || !body.toPath) {
      throw new HttpError(400, 'Missing "fromPath" or "toPath"');
    }
    try {
      const note = engine.vault.moveNote(actor, body.fromPath, body.toPath);
      return c.json({ note });
    } catch (err) {
      mapServiceError(err);
    }
  });

  app.delete('/notes', (c) => {
    const actor = requireAuth(c);
    const notePath = c.req.query('path');
    if (!notePath) throw new HttpError(400, 'Missing "path" query parameter');
    try {
      engine.vault.deleteNote(actor, notePath);
      return c.json({ ok: true });
    } catch (err) {
      mapServiceError(err);
    }
  });

  app.post('/folders', async (c) => {
    const actor = requireAuth(c);
    const body = (await c.req.json()) as { path?: string };
    if (!body.path) throw new HttpError(400, 'Missing "path"');
    try {
      const folderPath = engine.vault.createFolder(actor, body.path);
      return c.json({ path: folderPath }, 201);
    } catch (err) {
      mapServiceError(err);
    }
  });

  return app;
}
