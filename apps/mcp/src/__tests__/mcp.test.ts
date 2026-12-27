import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLandaEngine, type LandaEngine } from '@landanotes/core';
import { createLandaMcpServer } from '../server.js';

describe('@landanotes/mcp Server', () => {
  let tmpDir: string;
  let engine: LandaEngine;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'landanotes-mcp-'));
    engine = createLandaEngine(tmpDir, { watch: false });
  });

  afterEach(async () => {
    await engine.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('allows an AI agent to create, append, search, and share notes via MCP tools', async () => {
    const admin = engine.auth.register({
      email: 'juan@landa.dev',
      name: 'Juan',
      password: 'password123',
    });
    engine.auth.register({
      email: 'ana@landa.dev',
      name: 'Ana',
      password: 'password123',
    });
    const { token } = engine.auth.createApiToken(admin.id, 'Test Agent');

    const mcpServer = createLandaMcpServer(engine, token);
    const client = new Client({ name: 'test-ai-agent', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await Promise.all([
      mcpServer.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    // 1. Create a note via MCP
    const createRes = await client.callTool({
      name: 'create_note',
      arguments: {
        path: 'agentes/resumen.md',
        title: 'Resumen generado por IA',
        content: 'Primer borrador automático.',
        tags: ['ia', 'mcp'],
      },
    });
    expect(createRes.isError).toBeFalsy();

    // 2. Append to the note via MCP
    await client.callTool({
      name: 'append_to_note',
      arguments: {
        path: 'agentes/resumen.md',
        content: '## Conclusiones\nTodo listo para producción.',
      },
    });

    // 3. Search via MCP FTS5
    const searchRes = await client.callTool({
      name: 'search_notes',
      arguments: { query: 'producción' },
    });
    const searchText = (searchRes.content as Array<{ text: string }>)[0].text;
    expect(searchText).toContain('agentes/resumen.md');

    // 4. Share note with Ana via MCP
    const shareRes = await client.callTool({
      name: 'share_note_with_user',
      arguments: {
        resourceType: 'note',
        resourcePath: 'agentes/resumen.md',
        email: 'ana@landa.dev',
        role: 'editor',
      },
    });
    expect(shareRes.isError).toBeFalsy();

    // 5. Create public share link via MCP
    const linkRes = await client.callTool({
      name: 'create_share_link',
      arguments: {
        resourceType: 'note',
        resourcePath: 'agentes/resumen.md',
        access: 'viewer',
      },
    });
    const linkJson = JSON.parse((linkRes.content as Array<{ text: string }>)[0].text) as {
      urlPath: string;
    };
    expect(linkJson.urlPath).toMatch(/^\/s\//);

    // 6. Semantic search & knowledge graph via MCP
    await client.callTool({
      name: 'create_note',
      arguments: {
        path: 'agentes/indice.md',
        title: 'Índice de Agentes',
        content: 'Consulta el resumen en [[agentes/resumen]] para más contexto.',
      },
    });

    const graphRes = await client.callTool({
      name: 'get_knowledge_graph',
      arguments: {},
    });
    const graphJson = JSON.parse((graphRes.content as Array<{ text: string }>)[0].text) as {
      nodes: unknown[];
      edges: unknown[];
    };
    expect(graphJson.nodes.length).toBe(2);
    expect(graphJson.edges.length).toBe(1);

    const semRes = await client.callTool({
      name: 'semantic_search_notes',
      arguments: { query: 'borrador automatico conclusiones produccion' },
    });
    const semText = (semRes.content as Array<{ text: string }>)[0].text;
    expect(semText).toContain('agentes/resumen.md');

    await client.close();
  });
});
