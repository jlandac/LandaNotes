import type { Context, MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import type { Actor, LandaEngine, User } from '@landanotes/core';

export const SESSION_COOKIE_NAME = 'landa_session';

export interface AuthEnv {
  Variables: {
    actor: Actor | null;
    user: User | null;
    sessionToken: string | null;
  };
}

export function resolveActorFromRequest(
  engine: LandaEngine,
  opts: {
    sessionCookie?: string;
    authHeader?: string;
    shareToken?: string;
  }
): { actor: Actor | null; user: User | null; sessionToken: string | null } {
  const sessionToken = opts.sessionCookie ?? null;
  let user: User | null = null;

  if (sessionToken) {
    user = engine.auth.validateSession(sessionToken);
  }

  if (!user && opts.authHeader?.startsWith('Bearer ')) {
    const bearer = opts.authHeader.slice(7).trim();
    user = engine.auth.validateApiToken(bearer) ?? engine.auth.validateSession(bearer);
  }

  const shareToken = opts.shareToken?.trim() || undefined;

  if (user) {
    return {
      actor: {
        type: 'user',
        userId: user.id,
        userRole: user.role,
        shareToken,
      },
      user,
      sessionToken,
    };
  }

  if (shareToken) {
    return {
      actor: {
        type: 'share',
        shareToken,
      },
      user: null,
      sessionToken: null,
    };
  }

  return { actor: null, user: null, sessionToken: null };
}

export function authMiddleware(engine: LandaEngine): MiddlewareHandler<AuthEnv> {
  return async (c, next) => {
    const sessionCookie = getCookie(c, SESSION_COOKIE_NAME);
    const authHeader = c.req.header('Authorization');
    const shareToken = c.req.header('X-Share-Token') ?? c.req.query('shareToken');

    const resolved = resolveActorFromRequest(engine, {
      sessionCookie,
      authHeader,
      shareToken,
    });

    c.set('actor', resolved.actor);
    c.set('user', resolved.user);
    c.set('sessionToken', resolved.sessionToken);
    await next();
  };
}

export function requireAuth(c: Context<AuthEnv>): Actor {
  const actor = c.get('actor');
  if (!actor) {
    throw new HttpError(401, 'Authentication required');
  }
  return actor;
}

export function requireUser(c: Context<AuthEnv>): { actor: Actor; user: User } {
  const actor = c.get('actor');
  const user = c.get('user');
  if (!actor || !user) {
    throw new HttpError(401, 'User login required');
  }
  return { actor, user };
}

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
  }
}
