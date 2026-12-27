import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { ApiTokenInfo, User, UserRole } from './types.js';

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  role: string;
  created_at: string;
}

function mapUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role as UserRole,
    createdAt: row.created_at,
  };
}

export class AuthService {
  constructor(private readonly db: DatabaseSync) {}

  public countUsers(): number {
    const row = this.db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
    return Number(row?.count ?? 0);
  }

  public getFirstAdmin(): User | null {
    const row = this.db
      .prepare("SELECT * FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1")
      .get() as UserRow | undefined;
    return row ? mapUser(row) : null;
  }

  public register(input: { email: string; name: string; password: string }): User {
    const email = input.email.trim().toLowerCase();
    const name = input.name.trim();
    if (!email || !email.includes('@')) {
      throw new Error('Invalid email address');
    }
    if (!name) {
      throw new Error('Name is required');
    }
    if (input.password.length < 6) {
      throw new Error('Password must be at least 6 characters long');
    }

    const existing = this.db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      throw new Error('A user with this email already exists');
    }

    const isFirstUser = this.countUsers() === 0;
    const role: UserRole = isFirstUser ? 'admin' : 'member';
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const passwordHash = hashPassword(input.password);

    this.db
      .prepare(
        'INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(id, email, name, passwordHash, role, createdAt);

    // If this is the very first user (admin), assign ownership of any unowned notes in the vault
    if (isFirstUser) {
      this.db.prepare('UPDATE notes SET owner_id = ? WHERE owner_id IS NULL').run(id);
    }

    return { id, email, name, role, createdAt };
  }

  public login(email: string, password: string): { user: User; sessionToken: string; expiresAt: string } {
    const normalized = email.trim().toLowerCase();
    const row = this.db.prepare('SELECT * FROM users WHERE email = ?').get(normalized) as
      | UserRow
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      throw new Error('Invalid email or password');
    }

    const session = this.createSession(row.id);
    return {
      user: mapUser(row),
      sessionToken: session.token,
      expiresAt: session.expiresAt,
    };
  }

  public createSession(userId: string): { token: string; expiresAt: string } {
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = sha256(token);
    const createdAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

    this.db
      .prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
      .run(tokenHash, userId, createdAt, expiresAt);

    return { token, expiresAt };
  }

  public validateSession(token: string): User | null {
    if (!token) return null;
    const tokenHash = sha256(token);
    const row = this.db
      .prepare(
        `SELECT u.* , s.expires_at FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`
      )
      .get(tokenHash) as (UserRow & { expires_at: string }) | undefined;

    if (!row) return null;
    if (new Date(row.expires_at).getTime() < Date.now()) {
      this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    return mapUser(row);
  }

  public logout(token: string): void {
    if (!token) return;
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  }

  public getUserById(id: string): User | null {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
    return row ? mapUser(row) : null;
  }

  public getUserByEmail(email: string): User | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(email.trim().toLowerCase()) as UserRow | undefined;
    return row ? mapUser(row) : null;
  }

  public listUsers(query?: string): User[] {
    if (query && query.trim()) {
      const like = `%${query.trim().toLowerCase()}%`;
      const rows = this.db
        .prepare(
          'SELECT * FROM users WHERE LOWER(email) LIKE ? OR LOWER(name) LIKE ? ORDER BY name ASC LIMIT 50'
        )
        .all(like, like) as unknown as UserRow[];
      return rows.map(mapUser);
    }
    const rows = this.db.prepare('SELECT * FROM users ORDER BY name ASC LIMIT 100').all() as unknown as UserRow[];
    return rows.map(mapUser);
  }

  public createApiToken(userId: string, name: string): { token: string; info: ApiTokenInfo } {
    const raw = `ln_${crypto.randomBytes(24).toString('hex')}`;
    const id = crypto.randomUUID();
    const prefix = raw.slice(0, 10);
    const createdAt = new Date().toISOString();

    this.db
      .prepare(
        'INSERT INTO api_tokens (id, user_id, name, prefix, token_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(id, userId, name.trim() || 'MCP Agent Token', prefix, sha256(raw), createdAt);

    return {
      token: raw,
      info: {
        id,
        userId,
        name: name.trim() || 'MCP Agent Token',
        prefix,
        createdAt,
        lastUsedAt: null,
      },
    };
  }

  public validateApiToken(rawToken: string): User | null {
    if (!rawToken) return null;
    const tokenHash = sha256(rawToken);
    const row = this.db
      .prepare(
        `SELECT u.*, t.id as token_id FROM api_tokens t
         JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = ?`
      )
      .get(tokenHash) as (UserRow & { token_id: string }) | undefined;

    if (!row) return null;

    this.db
      .prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?')
      .run(new Date().toISOString(), row.token_id);

    return mapUser(row);
  }

  public listApiTokens(userId: string): ApiTokenInfo[] {
    const rows = this.db
      .prepare(
        'SELECT id, user_id, name, prefix, created_at, last_used_at FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC'
      )
      .all(userId) as unknown as Array<{
      id: string;
      user_id: string;
      name: string;
      prefix: string;
      created_at: string;
      last_used_at: string | null;
    }>;

    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      name: r.name,
      prefix: r.prefix,
      createdAt: r.created_at,
      lastUsedAt: r.last_used_at,
    }));
  }

  public deleteApiToken(userId: string, tokenId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM api_tokens WHERE id = ? AND user_id = ?')
      .run(tokenId, userId);
    return Number(res.changes) > 0;
  }
}
