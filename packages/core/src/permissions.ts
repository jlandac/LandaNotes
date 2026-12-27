import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { normalizeRelativePath } from './markdown.js';
import type {
  AccessRole,
  Actor,
  PermissionEntry,
  ResourceType,
  ShareAccess,
  ShareLink,
  SharedItemSummary,
} from './types.js';

const ROLE_WEIGHT: Record<AccessRole, number> = {
  viewer: 1,
  editor: 2,
  owner: 3,
};

function maxRole(a: AccessRole | null, b: AccessRole | null): AccessRole | null {
  if (!a) return b;
  if (!b) return a;
  return ROLE_WEIGHT[a] >= ROLE_WEIGHT[b] ? a : b;
}

/**
 * Returns ancestor folder paths from most specific to least specific.
 * Example: "projects/2026/plan.md" -> ["projects/2026", "projects"]
 */
export function getAncestorFolders(resourcePath: string): string[] {
  const parts = resourcePath.split('/').filter(Boolean);
  const ancestors: string[] = [];
  for (let i = parts.length - 1; i >= 1; i--) {
    ancestors.push(parts.slice(0, i).join('/'));
  }
  return ancestors;
}

export class PermissionService {
  constructor(private readonly db: DatabaseSync) {}

  public resolveNoteAccess(actor: Actor, rawNotePath: string): AccessRole | null {
    if (actor.type === 'system') return 'owner';

    const notePath = normalizeRelativePath(rawNotePath, true);
    let best: AccessRole | null = null;

    if (actor.type === 'user' && actor.userId) {
      const noteRow = this.db
        .prepare('SELECT owner_id FROM notes WHERE path = ?')
        .get(notePath) as { owner_id: string | null } | undefined;

      if (noteRow && noteRow.owner_id === actor.userId) {
        return 'owner';
      }

      // Admin has full access to unowned notes; for owned notes we still honor explicit ownership
      if (actor.userRole === 'admin' && (!noteRow || noteRow.owner_id === null)) {
        return 'owner';
      }

      // Direct note permission
      const direct = this.db
        .prepare(
          "SELECT role FROM permissions WHERE resource_type = 'note' AND resource_path = ? AND user_id = ?"
        )
        .get(notePath, actor.userId) as { role: AccessRole } | undefined;
      if (direct) {
        best = maxRole(best, direct.role);
      }

      // Inherited folder permissions
      for (const folder of getAncestorFolders(notePath)) {
        const inherited = this.db
          .prepare(
            "SELECT role FROM permissions WHERE resource_type = 'folder' AND resource_path = ? AND user_id = ?"
          )
          .get(folder, actor.userId) as { role: AccessRole } | undefined;
        if (inherited) {
          best = maxRole(best, inherited.role);
        }
      }
    }

    if (actor.shareToken) {
      const link = this.getValidShareLink(actor.shareToken);
      if (link) {
        if (link.resourceType === 'note' && link.resourcePath === notePath) {
          best = maxRole(best, link.access);
        } else if (
          link.resourceType === 'folder' &&
          (notePath.startsWith(`${link.resourcePath}/`) || link.resourcePath === '')
        ) {
          best = maxRole(best, link.access);
        }
      }
    }

    return best;
  }

  public canReadNote(actor: Actor, notePath: string): boolean {
    return this.resolveNoteAccess(actor, notePath) !== null;
  }

  public canWriteNote(actor: Actor, notePath: string): boolean {
    const role = this.resolveNoteAccess(actor, notePath);
    return role === 'owner' || role === 'editor';
  }

  public canShareResource(actor: Actor, resourceType: ResourceType, resourcePath: string): boolean {
    if (actor.type === 'system') return true;
    if (actor.type !== 'user' || !actor.userId) return false;
    if (actor.userRole === 'admin') return true;

    if (resourceType === 'note') {
      return this.resolveNoteAccess(actor, resourcePath) === 'owner';
    }

    const normalizedFolder = normalizeRelativePath(resourcePath, false);
    const direct = this.db
      .prepare(
        "SELECT role FROM permissions WHERE resource_type = 'folder' AND resource_path = ? AND user_id = ?"
      )
      .get(normalizedFolder, actor.userId) as { role: AccessRole } | undefined;
    if (direct?.role === 'owner') return true;

    // Allow sharing a folder if the user owns at least one note inside it and no other owner conflicts
    const ownedInside = this.db
      .prepare('SELECT 1 FROM notes WHERE (folder = ? OR folder LIKE ?) AND owner_id = ? LIMIT 1')
      .get(normalizedFolder, `${normalizedFolder}/%`, actor.userId);
    return Boolean(ownedInside);
  }

  public grantPermission(
    actor: Actor,
    input: {
      resourceType: ResourceType;
      resourcePath: string;
      targetUserId: string;
      role: AccessRole;
    }
  ): PermissionEntry {
    const normalizedPath = normalizeRelativePath(input.resourcePath, input.resourceType === 'note');
    if (!this.canShareResource(actor, input.resourceType, normalizedPath)) {
      throw new Error('Forbidden: only owners can manage sharing permissions');
    }

    const userRow = this.db
      .prepare('SELECT id, email, name FROM users WHERE id = ?')
      .get(input.targetUserId) as { id: string; email: string; name: string } | undefined;
    if (!userRow) {
      throw new Error('Target user not found');
    }

    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO permissions (id, resource_type, resource_path, user_id, role, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(resource_type, resource_path, user_id)
         DO UPDATE SET role = excluded.role`
      )
      .run(id, input.resourceType, normalizedPath, input.targetUserId, input.role, createdAt);

    const saved = this.db
      .prepare(
        `SELECT p.id, p.resource_type, p.resource_path, p.user_id, p.role, p.created_at,
                u.email as user_email, u.name as user_name
         FROM permissions p
         JOIN users u ON u.id = p.user_id
         WHERE p.resource_type = ? AND p.resource_path = ? AND p.user_id = ?`
      )
      .get(input.resourceType, normalizedPath, input.targetUserId) as {
      id: string;
      resource_type: ResourceType;
      resource_path: string;
      user_id: string;
      role: AccessRole;
      created_at: string;
      user_email: string;
      user_name: string;
    };

    return {
      id: saved.id,
      resourceType: saved.resource_type,
      resourcePath: saved.resource_path,
      userId: saved.user_id,
      userEmail: saved.user_email,
      userName: saved.user_name,
      role: saved.role,
      createdAt: saved.created_at,
    };
  }

  public revokePermission(
    actor: Actor,
    input: { resourceType: ResourceType; resourcePath: string; targetUserId: string }
  ): boolean {
    const normalizedPath = normalizeRelativePath(input.resourcePath, input.resourceType === 'note');
    if (!this.canShareResource(actor, input.resourceType, normalizedPath)) {
      throw new Error('Forbidden: only owners can revoke permissions');
    }
    const res = this.db
      .prepare(
        'DELETE FROM permissions WHERE resource_type = ? AND resource_path = ? AND user_id = ?'
      )
      .run(input.resourceType, normalizedPath, input.targetUserId);
    return Number(res.changes) > 0;
  }

  public listPermissions(
    actor: Actor,
    resourceType: ResourceType,
    resourcePath: string
  ): PermissionEntry[] {
    const normalizedPath = normalizeRelativePath(resourcePath, resourceType === 'note');
    if (!this.canShareResource(actor, resourceType, normalizedPath)) {
      throw new Error('Forbidden: cannot view sharing permissions for this resource');
    }

    const rows = this.db
      .prepare(
        `SELECT p.id, p.resource_type, p.resource_path, p.user_id, p.role, p.created_at,
                u.email as user_email, u.name as user_name
         FROM permissions p
         JOIN users u ON u.id = p.user_id
         WHERE p.resource_type = ? AND p.resource_path = ?
         ORDER BY p.created_at ASC`
      )
      .all(resourceType, normalizedPath) as unknown as Array<{
      id: string;
      resource_type: ResourceType;
      resource_path: string;
      user_id: string;
      role: AccessRole;
      created_at: string;
      user_email: string;
      user_name: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      resourceType: r.resource_type,
      resourcePath: r.resource_path,
      userId: r.user_id,
      userEmail: r.user_email,
      userName: r.user_name,
      role: r.role,
      createdAt: r.created_at,
    }));
  }

  public createShareLink(
    actor: Actor,
    input: {
      resourceType: ResourceType;
      resourcePath: string;
      access: ShareAccess;
      expiresAt?: string | null;
    }
  ): ShareLink {
    const normalizedPath = normalizeRelativePath(input.resourcePath, input.resourceType === 'note');
    if (!this.canShareResource(actor, input.resourceType, normalizedPath)) {
      throw new Error('Forbidden: only owners can create share links');
    }

    const creatorId =
      actor.userId ??
      ((this.db.prepare('SELECT id FROM users ORDER BY created_at ASC LIMIT 1').get() as
        | { id: string }
        | undefined)?.id ?? null);

    if (!creatorId) {
      throw new Error('At least one registered user is required to create a share link');
    }

    const id = crypto.randomUUID();
    const token = crypto.randomBytes(18).toString('base64url');
    const createdAt = new Date().toISOString();
    const expiresAt = input.expiresAt ?? null;

    this.db
      .prepare(
        `INSERT INTO share_links (id, token, resource_type, resource_path, access, created_by, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, token, input.resourceType, normalizedPath, input.access, creatorId, createdAt, expiresAt);

    return {
      id,
      token,
      resourceType: input.resourceType,
      resourcePath: normalizedPath,
      access: input.access,
      createdBy: creatorId,
      createdAt,
      expiresAt,
      revokedAt: null,
    };
  }

  public getValidShareLink(token: string): ShareLink | null {
    if (!token) return null;
    const row = this.db
      .prepare('SELECT * FROM share_links WHERE token = ? AND revoked_at IS NULL')
      .get(token) as
      | {
          id: string;
          token: string;
          resource_type: ResourceType;
          resource_path: string;
          access: ShareAccess;
          created_by: string;
          created_at: string;
          expires_at: string | null;
          revoked_at: string | null;
        }
      | undefined;

    if (!row) return null;
    if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
      return null;
    }

    return {
      id: row.id,
      token: row.token,
      resourceType: row.resource_type,
      resourcePath: row.resource_path,
      access: row.access,
      createdBy: row.created_by,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      revokedAt: row.revoked_at,
    };
  }

  public listShareLinks(
    actor: Actor,
    resourceType: ResourceType,
    resourcePath: string
  ): ShareLink[] {
    const normalizedPath = normalizeRelativePath(resourcePath, resourceType === 'note');
    if (!this.canShareResource(actor, resourceType, normalizedPath)) {
      throw new Error('Forbidden: cannot view share links for this resource');
    }

    const rows = this.db
      .prepare(
        `SELECT * FROM share_links
         WHERE resource_type = ? AND resource_path = ? AND revoked_at IS NULL
         ORDER BY created_at DESC`
      )
      .all(resourceType, normalizedPath) as unknown as Array<{
      id: string;
      token: string;
      resource_type: ResourceType;
      resource_path: string;
      access: ShareAccess;
      created_by: string;
      created_at: string;
      expires_at: string | null;
      revoked_at: string | null;
    }>;

    return rows.map((r) => ({
      id: r.id,
      token: r.token,
      resourceType: r.resource_type,
      resourcePath: r.resource_path,
      access: r.access,
      createdBy: r.created_by,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
      revokedAt: r.revoked_at,
    }));
  }

  public revokeShareLink(actor: Actor, linkId: string): boolean {
    const row = this.db
      .prepare('SELECT resource_type, resource_path FROM share_links WHERE id = ?')
      .get(linkId) as { resource_type: ResourceType; resource_path: string } | undefined;

    if (!row) return false;
    if (!this.canShareResource(actor, row.resource_type, row.resource_path)) {
      throw new Error('Forbidden: only owners can revoke share links');
    }

    const res = this.db
      .prepare('UPDATE share_links SET revoked_at = ? WHERE id = ?')
      .run(new Date().toISOString(), linkId);
    return Number(res.changes) > 0;
  }

  public listSharedWithUser(userId: string): SharedItemSummary[] {
    const rows = this.db
      .prepare(
        `SELECT p.resource_type, p.resource_path, p.role,
                n.title as note_title,
                u.name as owner_name, u.email as owner_email
         FROM permissions p
         LEFT JOIN notes n ON p.resource_type = 'note' AND n.path = p.resource_path
         LEFT JOIN users u ON u.id = n.owner_id
         WHERE p.user_id = ?
         ORDER BY p.created_at DESC`
      )
      .all(userId) as unknown as Array<{
      resource_type: ResourceType;
      resource_path: string;
      role: AccessRole;
      note_title: string | null;
      owner_name: string | null;
      owner_email: string | null;
    }>;

    return rows.map((r) => ({
      resourceType: r.resource_type,
      resourcePath: r.resource_path,
      title: r.note_title ?? r.resource_path.split('/').pop() ?? r.resource_path,
      role: r.role,
      ownerName: r.owner_name,
      ownerEmail: r.owner_email,
    }));
  }

  public migrateResourcePath(oldPath: string, newPath: string, resourceType: ResourceType): void {
    this.db
      .prepare(
        'UPDATE permissions SET resource_path = ? WHERE resource_type = ? AND resource_path = ?'
      )
      .run(newPath, resourceType, oldPath);
    this.db
      .prepare(
        'UPDATE share_links SET resource_path = ? WHERE resource_type = ? AND resource_path = ?'
      )
      .run(newPath, resourceType, oldPath);
  }
}
