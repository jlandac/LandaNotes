import { Hono } from 'hono';
import type {
  AccessRole,
  Actor,
  LandaEngine,
  ResourceType,
  ShareAccess,
} from '@landanotes/core';
import { type AuthEnv, HttpError, requireUser } from '../middleware/auth.js';

function mapShareError(err: unknown): never {
  const msg = err instanceof Error ? err.message : 'Sharing operation failed';
  if (msg.startsWith('Forbidden')) throw new HttpError(403, msg);
  if (msg.includes('not found')) throw new HttpError(404, msg);
  throw new HttpError(400, msg);
}

export function createSharingRoutes(engine: LandaEngine): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>();

  app.get('/share/users', (c) => {
    const { user } = requireUser(c);
    const q = c.req.query('q');
    const users = engine.auth.listUsers(q).filter((u) => u.id !== user.id);
    return c.json({ users });
  });

  app.get('/share/shared-with-me', (c) => {
    const { user } = requireUser(c);
    return c.json({ items: engine.permissions.listSharedWithUser(user.id) });
  });

  app.get('/share/permissions', (c) => {
    const { actor } = requireUser(c);
    const resourceType = (c.req.query('resourceType') ?? 'note') as ResourceType;
    const resourcePath = c.req.query('resourcePath') ?? '';
    if (!resourcePath) throw new HttpError(400, 'Missing resourcePath');
    try {
      const permissions = engine.permissions.listPermissions(actor, resourceType, resourcePath);
      const links = engine.permissions.listShareLinks(actor, resourceType, resourcePath);
      return c.json({ permissions, links });
    } catch (err) {
      mapShareError(err);
    }
  });

  app.post('/share/permissions', async (c) => {
    const { actor } = requireUser(c);
    const body = (await c.req.json()) as {
      resourceType?: ResourceType;
      resourcePath?: string;
      email?: string;
      userId?: string;
      role?: AccessRole;
    };
    const resourceType = body.resourceType ?? 'note';
    const resourcePath = body.resourcePath ?? '';
    const role = body.role ?? 'viewer';
    if (!resourcePath) throw new HttpError(400, 'Missing resourcePath');

    let targetUserId = body.userId;
    if (!targetUserId && body.email) {
      const found = engine.auth.getUserByEmail(body.email);
      if (!found) throw new HttpError(404, `No user registered with email "${body.email}"`);
      targetUserId = found.id;
    }
    if (!targetUserId) throw new HttpError(400, 'Provide "userId" or "email"');

    try {
      const permission = engine.permissions.grantPermission(actor, {
        resourceType,
        resourcePath,
        targetUserId,
        role,
      });
      engine.vault.emit('change', {
        type: 'share:changed',
        path: resourcePath,
        timestamp: new Date().toISOString(),
      });
      return c.json({ permission }, 201);
    } catch (err) {
      mapShareError(err);
    }
  });

  app.delete('/share/permissions', (c) => {
    const { actor } = requireUser(c);
    const resourceType = (c.req.query('resourceType') ?? 'note') as ResourceType;
    const resourcePath = c.req.query('resourcePath') ?? '';
    const targetUserId = c.req.query('userId') ?? '';
    if (!resourcePath || !targetUserId) {
      throw new HttpError(400, 'Missing resourcePath or userId');
    }
    try {
      const revoked = engine.permissions.revokePermission(actor, {
        resourceType,
        resourcePath,
        targetUserId,
      });
      return c.json({ ok: revoked });
    } catch (err) {
      mapShareError(err);
    }
  });

  app.post('/share/links', async (c) => {
    const { actor } = requireUser(c);
    const body = (await c.req.json()) as {
      resourceType?: ResourceType;
      resourcePath?: string;
      access?: ShareAccess;
      expiresAt?: string | null;
    };
    if (!body.resourcePath) throw new HttpError(400, 'Missing resourcePath');
    try {
      const link = engine.permissions.createShareLink(actor, {
        resourceType: body.resourceType ?? 'note',
        resourcePath: body.resourcePath,
        access: body.access ?? 'viewer',
        expiresAt: body.expiresAt ?? null,
      });
      return c.json({ link }, 201);
    } catch (err) {
      mapShareError(err);
    }
  });

  app.delete('/share/links/:id', (c) => {
    const { actor } = requireUser(c);
    try {
      const revoked = engine.permissions.revokeShareLink(actor, c.req.param('id'));
      if (!revoked) throw new HttpError(404, 'Share link not found');
      return c.json({ ok: true });
    } catch (err) {
      mapShareError(err);
    }
  });

  // Public / token-based shared resource resolver
  app.get('/shared/:token', (c) => {
    const token = c.req.param('token');
    const link = engine.permissions.getValidShareLink(token);
    if (!link) throw new HttpError(404, 'Share link is invalid, expired, or revoked');

    const shareActor: Actor = { type: 'share', shareToken: token };
    if (link.resourceType === 'note') {
      try {
        const note = engine.vault.readNote(shareActor, link.resourcePath);
        return c.json({ link, note });
      } catch (err) {
        mapShareError(err);
      }
    }

    const notes = engine.vault.listNotes(shareActor, { folder: link.resourcePath });
    return c.json({ link, notes });
  });

  app.put('/shared/:token', async (c) => {
    const token = c.req.param('token');
    const link = engine.permissions.getValidShareLink(token);
    if (!link) throw new HttpError(404, 'Share link is invalid, expired, or revoked');
    if (link.access !== 'editor') {
      throw new HttpError(403, 'This share link is read-only');
    }

    const body = (await c.req.json()) as {
      path?: string;
      title?: string;
      content?: string;
      tags?: string[];
      properties?: Record<string, unknown>;
    };
    const targetPath = link.resourceType === 'note' ? link.resourcePath : body.path;
    if (!targetPath) throw new HttpError(400, 'Missing target note path');

    const shareActor: Actor = { type: 'share', shareToken: token };
    try {
      const note = engine.vault.updateNote(shareActor, targetPath, {
        title: body.title,
        content: body.content,
        tags: body.tags,
        properties: body.properties,
      });
      return c.json({ note });
    } catch (err) {
      mapShareError(err);
    }
  });

  return app;
}
