import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Actor, LandaEngine } from '@landanotes/core';

export function resolveMcpActor(engine: LandaEngine, apiToken?: string): Actor {
  if (apiToken) {
    const user = engine.auth.validateApiToken(apiToken);
    if (!user) {
      throw new Error('Invalid LANDA_API_TOKEN');
    }
    return { type: 'user', userId: user.id, userRole: user.role };
  }

  const admin = engine.auth.getFirstAdmin();
  if (admin) {
    return { type: 'user', userId: admin.id, userRole: admin.role };
  }

  return { type: 'system' };
}

function okJson(data: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

function errorText(err: unknown) {
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: err instanceof Error ? err.message : String(err),
      },
    ],
  };
}

export function createLandaMcpServer(engine: LandaEngine, apiToken?: string): McpServer {
  const server = new McpServer({
    name: 'landanotes',
    version: '0.1.0',
  });

  const getActor = () => resolveMcpActor(engine, apiToken);

  server.tool(
    'get_folder_tree',
    'Returns the full hierarchical folder and note tree of the LandaNotes vault.',
    {},
    async () => {
      try {
        return okJson(engine.vault.getTree(getActor()));
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.tool(
    'list_notes',
    'Lists notes in the vault, optionally filtered by folder or tag.',
    {
      folder: z.string().optional().describe('Relative folder path (e.g. "projects/2026")'),
      tag: z.string().optional().describe('Tag name without leading #'),
      limit: z.number().int().min(1).max(500).optional().describe('Maximum number of notes'),
    },
    async ({ folder, tag, limit }) => {
      try {
        return okJson(engine.vault.listNotes(getActor(), { folder, tag, limit }));
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.tool(
    'read_note',
    'Reads the full Markdown content, tags, and YAML frontmatter properties of a note.',
    {
      path: z.string().describe('Relative path to the note (e.g. "Bienvenida.md" or "ideas/ai.md")'),
    },
    async ({ path }) => {
      try {
        return okJson(engine.vault.readNote(getActor(), path));
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.tool(
    'create_note',
    'Creates a new Markdown note with optional title, tags, and custom YAML properties.',
    {
      path: z.string().describe('Relative path for the new note (e.g. "projects/roadmap.md")'),
      title: z.string().optional().describe('Display title for the note'),
      content: z.string().optional().describe('Markdown body of the note'),
      tags: z.array(z.string()).optional().describe('List of tags'),
      properties: z.record(z.unknown()).optional().describe('Custom YAML frontmatter key-value pairs'),
    },
    async (input) => {
      try {
        return okJson(engine.vault.createNote(getActor(), input));
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.tool(
    'update_note',
    'Updates the content, title, tags, or properties of an existing note.',
    {
      path: z.string().describe('Relative path to the note'),
      title: z.string().optional(),
      content: z.string().optional(),
      tags: z.array(z.string()).optional(),
      properties: z.record(z.unknown()).optional(),
    },
    async ({ path, ...rest }) => {
      try {
        return okJson(engine.vault.updateNote(getActor(), path, rest));
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.tool(
    'append_to_note',
    'Appends Markdown text to the end of an existing note without overwriting previous content.',
    {
      path: z.string().describe('Relative path to the note'),
      content: z.string().describe('Markdown content to append'),
    },
    async ({ path, content }) => {
      try {
        return okJson(engine.vault.appendToNote(getActor(), path, content));
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.tool(
    'update_properties',
    'Merges or updates YAML frontmatter properties and/or tags on a note without changing its body.',
    {
      path: z.string().describe('Relative path to the note'),
      tags: z.array(z.string()).optional().describe('Replace tags list'),
      properties: z.record(z.unknown()).describe('Properties to merge into existing frontmatter'),
    },
    async ({ path, tags, properties }) => {
      try {
        const actor = getActor();
        const existing = engine.vault.readNote(actor, path);
        const merged = { ...existing.properties, ...properties };
        return okJson(engine.vault.updateNote(actor, path, { tags, properties: merged }));
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.tool(
    'move_note',
    'Renames or moves a note to another folder while preserving sharing permissions.',
    {
      fromPath: z.string().describe('Current relative path of the note'),
      toPath: z.string().describe('New relative path of the note'),
    },
    async ({ fromPath, toPath }) => {
      try {
        return okJson(engine.vault.moveNote(getActor(), fromPath, toPath));
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.tool(
    'delete_note',
    'Deletes a note from the vault.',
    {
      path: z.string().describe('Relative path of the note to delete'),
    },
    async ({ path }) => {
      try {
        engine.vault.deleteNote(getActor(), path);
        return okJson({ deleted: true, path });
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.tool(
    'search_notes',
    'Full-text search (FTS5) across note titles, tags, and bodies.',
    {
      query: z.string().describe('Search query string'),
      folder: z.string().optional().describe('Optional folder filter'),
      tag: z.string().optional().describe('Optional tag filter'),
      limit: z.number().int().min(1).max(100).optional(),
    },
    async ({ query, folder, tag, limit }) => {
      try {
        return okJson(engine.vault.search(getActor(), query, { folder, tag, limit }));
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.tool(
    'list_tags',
    'Lists all tags used across accessible notes with their counts.',
    {},
    async () => {
      try {
        return okJson(engine.vault.listTags(getActor()));
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.tool(
    'get_backlinks',
    'Returns incoming backlinks and outgoing [[wikilinks]] for a specific note.',
    {
      path: z.string().describe('Relative path to the note'),
    },
    async ({ path }) => {
      try {
        return okJson(engine.vault.getNoteLinks(getActor(), path));
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.tool(
    'get_knowledge_graph',
    'Returns the full knowledge graph (nodes and wikilink edges) of accessible notes.',
    {},
    async () => {
      try {
        return okJson(engine.vault.getGraph(getActor()));
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.tool(
    'semantic_search_notes',
    'Performs semantic vector similarity search (RAG) across accessible notes.',
    {
      query: z.string().describe('Natural language query or concept'),
      folder: z.string().optional(),
      tag: z.string().optional(),
      limit: z.number().int().min(1).max(50).optional(),
    },
    async ({ query, folder, tag, limit }) => {
      try {
        const results = await engine.vault.semanticSearch(getActor(), query, {
          folder,
          tag,
          limit,
        });
        return okJson({ model: engine.vault.embeddings.modelName, results });
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.tool(
    'share_note_with_user',
    'Shares a note or folder with a registered user by email.',
    {
      resourceType: z.enum(['note', 'folder']).default('note'),
      resourcePath: z.string().describe('Relative path of the note or folder'),
      email: z.string().email().describe('Email address of the target registered user'),
      role: z.enum(['viewer', 'editor']).default('viewer'),
    },
    async ({ resourceType, resourcePath, email, role }) => {
      try {
        const target = engine.auth.getUserByEmail(email);
        if (!target) {
          return errorText(new Error(`No user registered with email "${email}"`));
        }
        const entry = engine.permissions.grantPermission(getActor(), {
          resourceType,
          resourcePath,
          targetUserId: target.id,
          role,
        });
        return okJson(entry);
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.tool(
    'create_share_link',
    'Creates a shareable URL token for a note or folder (viewer or editor).',
    {
      resourceType: z.enum(['note', 'folder']).default('note'),
      resourcePath: z.string().describe('Relative path of the note or folder'),
      access: z.enum(['viewer', 'editor']).default('viewer'),
      expiresAt: z.string().optional().describe('Optional ISO-8601 expiration timestamp'),
    },
    async ({ resourceType, resourcePath, access, expiresAt }) => {
      try {
        const link = engine.permissions.createShareLink(getActor(), {
          resourceType,
          resourcePath,
          access,
          expiresAt: expiresAt ?? null,
        });
        return okJson({ ...link, urlPath: `/s/${link.token}` });
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.tool(
    'list_note_shares',
    'Lists all user permissions and active share links for a note or folder.',
    {
      resourceType: z.enum(['note', 'folder']).default('note'),
      resourcePath: z.string(),
    },
    async ({ resourceType, resourcePath }) => {
      try {
        const actor = getActor();
        const permissions = engine.permissions.listPermissions(actor, resourceType, resourcePath);
        const links = engine.permissions.listShareLinks(actor, resourceType, resourcePath);
        return okJson({ permissions, links });
      } catch (err) {
        return errorText(err);
      }
    }
  );

  server.tool(
    'revoke_share',
    'Revokes either a share link (by linkId) or a user permission (by email + resourcePath).',
    {
      linkId: z.string().optional(),
      resourceType: z.enum(['note', 'folder']).optional(),
      resourcePath: z.string().optional(),
      email: z.string().email().optional(),
    },
    async ({ linkId, resourceType, resourcePath, email }) => {
      try {
        const actor = getActor();
        if (linkId) {
          const ok = engine.permissions.revokeShareLink(actor, linkId);
          return okJson({ revoked: ok, linkId });
        }
        if (email && resourcePath) {
          const target = engine.auth.getUserByEmail(email);
          if (!target) return errorText(new Error(`User not found: ${email}`));
          const ok = engine.permissions.revokePermission(actor, {
            resourceType: resourceType ?? 'note',
            resourcePath,
            targetUserId: target.id,
          });
          return okJson({ revoked: ok, email, resourcePath });
        }
        return errorText(new Error('Provide either linkId or (email + resourcePath)'));
      } catch (err) {
        return errorText(err);
      }
    }
  );

  // MCP Resources
  server.resource(
    'vault-tree',
    'landa://vault/tree',
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(engine.vault.getTree(getActor()), null, 2),
        },
      ],
    })
  );

  server.resource(
    'note',
    new ResourceTemplate('landa://notes/{+path}', { list: undefined }),
    async (uri, variables) => {
      const notePath = decodeURIComponent(String(variables.path ?? ''));
      const note = engine.vault.readNote(getActor(), notePath);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'text/markdown',
            text: note.content,
          },
        ],
      };
    }
  );

  return server;
}
