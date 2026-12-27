import { Hono } from 'hono';
import type { LandaEngine } from '@landanotes/core';
import { type AuthEnv, requireAuth } from '../middleware/auth.js';

export function createSearchRoutes(engine: LandaEngine): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>();

  app.get('/search', (c) => {
    const actor = requireAuth(c);
    const q = c.req.query('q') ?? '';
    const folder = c.req.query('folder');
    const tag = c.req.query('tag');
    const limit = c.req.query('limit') ? Number(c.req.query('limit')) : 30;
    const results = engine.vault.search(actor, q, { folder, tag, limit });
    return c.json({ results });
  });

  app.get('/search/semantic', async (c) => {
    const actor = requireAuth(c);
    const q = c.req.query('q') ?? '';
    const folder = c.req.query('folder');
    const tag = c.req.query('tag');
    const limit = c.req.query('limit') ? Number(c.req.query('limit')) : 20;
    const results = await engine.vault.semanticSearch(actor, q, { folder, tag, limit });
    return c.json({ results, model: engine.vault.embeddings.modelName });
  });

  app.get('/tags', (c) => {
    const actor = requireAuth(c);
    return c.json({ tags: engine.vault.listTags(actor) });
  });

  return app;
}
