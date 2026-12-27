import fs from 'node:fs';
import path from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { LandaEngine } from '@landanotes/core';
import { authMiddleware, type AuthEnv, HttpError } from './middleware/auth.js';
import { createAuthRoutes } from './routes/auth.js';
import { createNotesRoutes } from './routes/notes.js';
import { createSharingRoutes } from './routes/sharing.js';
import { createSearchRoutes } from './routes/search.js';
import { createEventsRoutes } from './routes/events.js';

export interface ServerAppOptions {
  /** Directory with the built web app. When omitted, only the API is served. */
  webDist?: string;
  /** When false, only the first (admin) account can be registered. */
  allowRegistration?: boolean;
}

export function createServerApp(
  engine: LandaEngine,
  options: ServerAppOptions = {}
): Hono<AuthEnv> {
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

  app.route('/api/auth', createAuthRoutes(engine, options.allowRegistration ?? true));
  app.route('/api', createNotesRoutes(engine));
  app.route('/api', createSharingRoutes(engine));
  app.route('/api', createSearchRoutes(engine));
  app.route('/api', createEventsRoutes(engine));

  if (options.webDist) {
    const root = path.resolve(options.webDist);
    const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

    app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));
    app.use('/assets/*', serveStatic({ root }));
    app.get('/assets/*', (c) => c.text('Not found', 404));
    // Client-side routes such as /s/:token
    app.get('*', (c) => {
      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.html(indexHtml);
    });
  }

  app.onError((err, c) => {
    if (err instanceof HttpError) {
      return c.json({ error: err.message }, err.status as 400 | 401 | 403 | 404 | 409 | 500);
    }
    console.error('[LandaNotes Server Error]', err);
    return c.json({ error: 'Internal server error' }, 500);
  });

  return app;
}
