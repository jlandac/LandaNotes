export type UserRole = 'admin' | 'member';
export type AccessRole = 'owner' | 'editor' | 'viewer';
export type ShareAccess = 'viewer' | 'editor';
export type ResourceType = 'note' | 'folder';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export interface ApiTokenInfo {
  id: string;
  userId: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface NoteSummary {
  path: string;
  title: string;
  folder: string;
  tags: string[];
  excerpt: string;
  properties: Record<string, unknown>;
  ownerId: string | null;
  createdAt: string;
  updatedAt: string;
  access?: AccessRole;
}

export interface Note extends NoteSummary {
  content: string;
}

export interface FolderTreeNode {
  name: string;
  path: string;
  type: 'folder' | 'note';
  title?: string;
  tags?: string[];
  access?: AccessRole;
  children?: FolderTreeNode[];
}

export interface SearchResult {
  path: string;
  title: string;
  folder: string;
  tags: string[];
  snippet: string;
  updatedAt: string;
  access: AccessRole;
}

export interface TagCount {
  tag: string;
  count: number;
}

export interface PermissionEntry {
  id: string;
  resourceType: ResourceType;
  resourcePath: string;
  userId: string;
  userEmail: string;
  userName: string;
  role: AccessRole;
  createdAt: string;
}

export interface ShareLink {
  id: string;
  token: string;
  resourceType: ResourceType;
  resourcePath: string;
  access: ShareAccess;
  createdBy: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

export interface SharedItemSummary {
  resourceType: ResourceType;
  resourcePath: string;
  title: string;
  role: AccessRole;
  ownerName: string | null;
  ownerEmail: string | null;
}

export interface BacklinkItem {
  sourcePath: string;
  sourceTitle: string;
  excerpt: string;
  updatedAt: string;
}

export interface OutgoingLinkItem {
  rawTarget: string;
  resolvedPath: string | null;
  resolvedTitle: string | null;
  exists: boolean;
}

export interface NoteLinksResponse {
  backlinks: BacklinkItem[];
  outgoing: OutgoingLinkItem[];
}

export interface GraphNode {
  id: string;
  title: string;
  folder: string;
  tags: string[];
  linkCount: number;
}

export interface GraphEdge {
  source: string;
  target: string;
}

export interface KnowledgeGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface SemanticSearchResult {
  path: string;
  title: string;
  folder: string;
  tags: string[];
  excerpt: string;
  score: number;
  updatedAt: string;
  access: AccessRole;
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
    ...options,
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export const api = {
  // Auth
  authStatus: () =>
    request<{
      needsSetup: boolean;
      registrationOpen: boolean;
      authenticated: boolean;
      user: User | null;
    }>('/api/auth/status'),
  register: (payload: { email: string; name: string; password: string }) =>
    request<{ user: User }>('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  login: (payload: { email: string; password: string }) =>
    request<{ user: User }>('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  // API Tokens (MCP)
  listTokens: () => request<{ tokens: ApiTokenInfo[] }>('/api/auth/tokens'),
  createToken: (name: string) =>
    request<{ token: string; info: ApiTokenInfo }>('/api/auth/tokens', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  deleteToken: (id: string) => request<{ ok: boolean }>(`/api/auth/tokens/${id}`, { method: 'DELETE' }),

  // Notes & Folders
  getTree: () => request<{ tree: FolderTreeNode[] }>('/api/tree'),
  listNotes: (params?: { folder?: string; tag?: string }) => {
    const qs = new URLSearchParams();
    if (params?.folder) qs.set('folder', params.folder);
    if (params?.tag) qs.set('tag', params.tag);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ notes: NoteSummary[] }>(`/api/notes${query}`);
  },
  readNote: (path: string) =>
    request<{ note: Note }>(`/api/notes/read?path=${encodeURIComponent(path)}`),
  createNote: (payload: {
    path: string;
    title?: string;
    content?: string;
    tags?: string[];
    properties?: Record<string, unknown>;
  }) => request<{ note: Note }>('/api/notes', { method: 'POST', body: JSON.stringify(payload) }),
  updateNote: (payload: {
    path: string;
    title?: string;
    content?: string;
    tags?: string[];
    properties?: Record<string, unknown>;
  }) => request<{ note: Note }>('/api/notes', { method: 'PUT', body: JSON.stringify(payload) }),
  moveNote: (fromPath: string, toPath: string) =>
    request<{ note: Note }>('/api/notes/move', {
      method: 'PATCH',
      body: JSON.stringify({ fromPath, toPath }),
    }),
  deleteNote: (path: string) =>
    request<{ ok: boolean }>(`/api/notes?path=${encodeURIComponent(path)}`, { method: 'DELETE' }),
  createFolder: (path: string) =>
    request<{ path: string }>('/api/folders', { method: 'POST', body: JSON.stringify({ path }) }),

  // Search & Tags
  search: (q: string, opts?: { folder?: string; tag?: string }) => {
    const qs = new URLSearchParams({ q });
    if (opts?.folder) qs.set('folder', opts.folder);
    if (opts?.tag) qs.set('tag', opts.tag);
    return request<{ results: SearchResult[] }>(`/api/search?${qs.toString()}`);
  },
  semanticSearch: (q: string, opts?: { folder?: string; tag?: string }) => {
    const qs = new URLSearchParams({ q });
    if (opts?.folder) qs.set('folder', opts.folder);
    if (opts?.tag) qs.set('tag', opts.tag);
    return request<{ results: SemanticSearchResult[]; model: string }>(
      `/api/search/semantic?${qs.toString()}`
    );
  },
  listTags: () => request<{ tags: TagCount[] }>('/api/tags'),
  getNoteLinks: (path: string) =>
    request<NoteLinksResponse>(`/api/notes/links?path=${encodeURIComponent(path)}`),
  getGraph: () => request<KnowledgeGraph>('/api/graph'),

  // Sharing
  listUsers: (q?: string) =>
    request<{ users: User[] }>(`/api/share/users${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  sharedWithMe: () => request<{ items: SharedItemSummary[] }>('/api/share/shared-with-me'),
  listShares: (resourceType: ResourceType, resourcePath: string) =>
    request<{ permissions: PermissionEntry[]; links: ShareLink[] }>(
      `/api/share/permissions?resourceType=${resourceType}&resourcePath=${encodeURIComponent(resourcePath)}`
    ),
  grantPermission: (payload: {
    resourceType: ResourceType;
    resourcePath: string;
    email?: string;
    userId?: string;
    role: AccessRole;
  }) =>
    request<{ permission: PermissionEntry }>('/api/share/permissions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  revokePermission: (resourceType: ResourceType, resourcePath: string, userId: string) =>
    request<{ ok: boolean }>(
      `/api/share/permissions?resourceType=${resourceType}&resourcePath=${encodeURIComponent(resourcePath)}&userId=${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    ),
  createShareLink: (payload: {
    resourceType: ResourceType;
    resourcePath: string;
    access: ShareAccess;
  }) =>
    request<{ link: ShareLink }>('/api/share/links', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  revokeShareLink: (id: string) =>
    request<{ ok: boolean }>(`/api/share/links/${id}`, { method: 'DELETE' }),

  // Public shared token routes
  getSharedByToken: (token: string) =>
    request<{ link: ShareLink; note?: Note; notes?: NoteSummary[] }>(
      `/api/shared/${encodeURIComponent(token)}`
    ),
  updateSharedByToken: (
    token: string,
    payload: {
      path?: string;
      title?: string;
      content?: string;
      tags?: string[];
      properties?: Record<string, unknown>;
    }
  ) =>
    request<{ note: Note }>(`/api/shared/${encodeURIComponent(token)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
};
