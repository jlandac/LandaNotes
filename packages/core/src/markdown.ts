import path from 'node:path';
import matter from 'gray-matter';

export interface ParsedMarkdown {
  title: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  properties: Record<string, unknown>;
  content: string;
  excerpt: string;
}

const RESERVED_KEYS = new Set(['title', 'tags', 'created', 'updated']);

/**
 * Normalizes a relative note or folder path and prevents path traversal outside the vault.
 */
export function normalizeRelativePath(rawPath: string, expectMarkdown = false): string {
  let cleaned = rawPath.replace(/\\/g, '/').trim();
  cleaned = cleaned.replace(/^\/+/, '').replace(/\/+$/, '');
  if (!cleaned) {
    if (expectMarkdown) {
      throw new Error('Note path cannot be empty');
    }
    return '';
  }

  const segments = cleaned.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw new Error(`Invalid path segment in "${rawPath}"`);
    }
    if (seg.startsWith('.landanotes')) {
      throw new Error(`Access to internal directory "${seg}" is forbidden`);
    }
  }

  let normalized = segments.join('/');
  if (expectMarkdown && !normalized.toLowerCase().endsWith('.md')) {
    normalized = `${normalized}.md`;
  }
  return normalized;
}

export function resolveVaultAbsolutePath(vaultRoot: string, relativePath: string): string {
  const rootResolved = path.resolve(vaultRoot);
  const full = path.resolve(rootResolved, relativePath);
  if (full !== rootResolved && !full.startsWith(rootResolved + path.sep)) {
    throw new Error(`Path "${relativePath}" escapes the vault directory`);
  }
  return full;
}

export function getFolderOfPath(relativePath: string): string {
  const idx = relativePath.lastIndexOf('/');
  return idx === -1 ? '' : relativePath.slice(0, idx);
}

export function deriveTitleFromPath(relativePath: string): string {
  const base = relativePath.split('/').pop() ?? relativePath;
  return base.replace(/\.md$/i, '');
}

export function extractExcerpt(markdownBody: string, maxLength = 180): string {
  const plain = markdownBody
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#+\s+/gm, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_~>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (plain.length <= maxLength) return plain;
  return `${plain.slice(0, maxLength - 1).trimEnd()}…`;
}

export function extractWikilinks(markdownBody: string): string[] {
  // Strip fenced code blocks and inline code so code examples aren't treated as wikilinks
  const cleaned = markdownBody
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`]*`/g, '');

  const targets = new Set<string>();
  const regex = /\\?\[\\?\[([^[\]|#\\]+)(?:#[^[\]|\\]+)?(?:\\?\|[^[\]\\]+)?\\?\]\\?\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(cleaned)) !== null) {
    const target = match[1].trim();
    if (target) targets.add(target);
  }
  return Array.from(targets);
}

export function normalizeTags(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .map((t) => String(t).trim().replace(/^#/, ''))
          .filter(Boolean)
      )
    );
  }
  if (typeof raw === 'string') {
    return Array.from(
      new Set(
        raw
          .split(',')
          .map((t) => t.trim().replace(/^#/, ''))
          .filter(Boolean)
      )
    );
  }
  return [];
}

export function parseMarkdownFile(
  rawFile: string,
  relativePath: string,
  fallbackDate?: string
): ParsedMarkdown {
  const parsed = matter(rawFile);
  const data = (parsed.data ?? {}) as Record<string, unknown>;
  const nowIso = fallbackDate ?? new Date().toISOString();

  let title =
    typeof data.title === 'string' && data.title.trim().length > 0
      ? data.title.trim()
      : '';

  if (!title) {
    const h1Match = parsed.content.match(/^#\s+(.+)$/m);
    title = h1Match ? h1Match[1].trim() : deriveTitleFromPath(relativePath);
  }

  const tags = normalizeTags(data.tags);
  const createdAt =
    data.created instanceof Date
      ? data.created.toISOString()
      : typeof data.created === 'string' && data.created.trim()
        ? data.created
        : nowIso;

  const updatedAt =
    data.updated instanceof Date
      ? data.updated.toISOString()
      : typeof data.updated === 'string' && data.updated.trim()
        ? data.updated
        : nowIso;

  const properties: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (!RESERVED_KEYS.has(key) && value !== undefined) {
      properties[key] = value instanceof Date ? value.toISOString() : value;
    }
  }

  const content = parsed.content.replace(/^\r?\n/, '');
  return {
    title,
    tags,
    createdAt,
    updatedAt,
    properties,
    content,
    excerpt: extractExcerpt(content),
  };
}

export function serializeMarkdownFile(input: {
  title: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  properties: Record<string, unknown>;
  content: string;
}): string {
  const frontmatter: Record<string, unknown> = {
    title: input.title,
  };

  if (input.tags.length > 0) {
    frontmatter.tags = normalizeTags(input.tags);
  }
  frontmatter.created = input.createdAt;
  frontmatter.updated = input.updatedAt;

  for (const [key, value] of Object.entries(input.properties)) {
    if (!RESERVED_KEYS.has(key) && value !== undefined && value !== '') {
      frontmatter[key] = value;
    }
  }

  const normalizedContent = input.content.endsWith('\n') || input.content.length === 0
    ? input.content
    : `${input.content}\n`;

  return matter.stringify(normalizedContent, frontmatter);
}
