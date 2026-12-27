import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { LandaEngine } from '@landanotes/core';
import { authMiddleware, type AuthEnv, HttpError } from './middleware/auth.js';
import { createAuthRoutes } from './routes/auth.js';
import { createNotesRoutes } from './routes/notes.js';
import { createSharingRoutes } from './routes/sharing.js';
import { createSearchRoutes } from './routes/search.js';
import { createEventsRoutes } from './routes/events.js';

export function createServerApp(engine: LandaEngine): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>();

  app.use(
    '*',
    cors({
      origin: (origin) => origin || '*',
      credentials: true,
    })
  );

  app.use('/api/*', authMiddleware(engine));

  app.get('/api/health', (c) => c.json({ ok: true, service: 'landanotes-server' }));

  app.route('/api/auth', createAuthRoutes(engine));
  app.route('/api', createNotesRoutes(engine));
  app.route('/api', createSharingRoutes(engine));
  app.route('/api', createSearchRoutes(engine));
  app.route('/api', createEventsRoutes(engine));

  app.onError((err, c) => {
    if (err instanceof HttpError) {
      return c.json({ error: err.message }, err.status as 400 | 401 | 403 | 404 | 409 | 500);
    }
    console.error('[LandaNotes Server Error]', err);
    return c.json({ error: 'Internal server error' }, 500);
  });

  return app;
}
