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

export interface Actor {
  type: 'user' | 'share' | 'system';
  userId?: string;
  userRole?: UserRole;
  shareToken?: string;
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

export interface VaultEvent {
  type: 'note:created' | 'note:updated' | 'note:deleted' | 'tree:changed' | 'share:changed';
  path?: string;
  timestamp: string;
}

export interface CreateNoteInput {
  path: string;
  title?: string;
  content?: string;
  tags?: string[];
  properties?: Record<string, unknown>;
}

export interface UpdateNoteInput {
  title?: string;
  content?: string;
  tags?: string[];
  properties?: Record<string, unknown>;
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
