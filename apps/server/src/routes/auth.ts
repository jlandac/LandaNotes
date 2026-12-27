import { Hono, type Context } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import type { LandaEngine } from '@landanotes/core';
import {
  type AuthEnv,
  HttpError,
  SESSION_COOKIE_NAME,
  requireUser,
} from '../middleware/auth.js';

function setSessionCookie(c: Context<AuthEnv>, token: string): void {
  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'Lax',
    // TLS terminates at the reverse proxy, which reports it in this header
    secure: c.req.header('X-Forwarded-Proto') === 'https',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
}

export function createAuthRoutes(
  engine: LandaEngine,
  allowRegistration = true
): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>();

  app.get('/status', (c) => {
    const userCount = engine.auth.countUsers();
    const user = c.get('user');
    return c.json({
      needsSetup: userCount === 0,
      registrationOpen: allowRegistration || userCount === 0,
      authenticated: Boolean(user),
      user,
    });
  });

  app.post('/register', async (c) => {
    if (!allowRegistration && engine.auth.countUsers() > 0) {
      throw new HttpError(403, 'El registro de cuentas nuevas está desactivado');
    }
    const body = (await c.req.json()) as {
      email?: string;
      name?: string;
      password?: string;
    };

    try {
      const user = engine.auth.register({
        email: body.email ?? '',
        name: body.name ?? '',
        password: body.password ?? '',
      });
      const session = engine.auth.createSession(user.id);
      setSessionCookie(c, session.token);
      return c.json({ user }, 201);
    } catch (err) {
      throw new HttpError(400, err instanceof Error ? err.message : 'Registration failed');
    }
  });

  app.post('/login', async (c) => {
    const body = (await c.req.json()) as { email?: string; password?: string };
    try {
      const result = engine.auth.login(body.email ?? '', body.password ?? '');
      setSessionCookie(c, result.sessionToken);
      return c.json({ user: result.user });
    } catch (err) {
      throw new HttpError(401, err instanceof Error ? err.message : 'Login failed');
    }
  });

  app.post('/logout', (c) => {
    const token = c.get('sessionToken');
    if (token) {
      engine.auth.logout(token);
    }
    deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
    return c.json({ ok: true });
  });

  app.get('/me', (c) => {
    const { user } = requireUser(c);
    return c.json({ user });
  });

  app.get('/tokens', (c) => {
    const { user } = requireUser(c);
    return c.json({ tokens: engine.auth.listApiTokens(user.id) });
  });

  app.post('/tokens', async (c) => {
    const { user } = requireUser(c);
    const body = (await c.req.json().catch(() => ({}))) as { name?: string };
    const created = engine.auth.createApiToken(user.id, body.name ?? 'MCP Agent Token');
    return c.json(created, 201);
  });

  app.delete('/tokens/:id', (c) => {
    const { user } = requireUser(c);
    const deleted = engine.auth.deleteApiToken(user.id, c.req.param('id'));
    if (!deleted) throw new HttpError(404, 'Token not found');
    return c.json({ ok: true });
  });

  return app;
}
