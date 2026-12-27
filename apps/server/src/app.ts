import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { serveStatic } from '@hono/node-server/serve-static';
import type { LandaEngine } from '@landanotes/core';
import { authMiddleware, type AuthEnv, HttpError } from './middleware/auth.js';
import { createAuthRoutes } from './routes/auth.js';
import { createNotesRoutes } from './routes/notes.js';
import { createSharingRoutes } from './routes/sharing.js';
import { createSearchRoutes } from './routes/search.js';
import { createEventsRoutes } from './routes/events.js';

export function createServerApp(
  engine: LandaEngine,
  options?: { webDistDir?: string }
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

  app.route('/api/auth', createAuthRoutes(engine));
  app.route('/api', createNotesRoutes(engine));
  app.route('/api', createSharingRoutes(engine));
  app.route('/api', createSearchRoutes(engine));
  app.route('/api', createEventsRoutes(engine));

  // In production, serve built React SPA from apps/web/dist if available
  const webDist = options?.webDistDir ?? process.env.LANDA_WEB_DIST;
  if (webDist && fs.existsSync(path.join(webDist, 'index.html'))) {
    const relRoot = path.relative(process.cwd(), webDist) || '.';
    app.use('/assets/*', serveStatic({ root: relRoot }));
    app.get('*', async (c, next) => {
      if (c.req.path.startsWith('/api/') || c.req.path.startsWith('/ws/')) {
        return next();
      }
      const html = fs.readFileSync(path.join(webDist, 'index.html'), 'utf8');
      return c.html(html);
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
