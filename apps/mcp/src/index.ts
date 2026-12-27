#!/usr/bin/env node
import path from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createLandaEngine } from '@landanotes/core';
import { createLandaMcpServer } from './server.js';

const VAULT_PATH = path.resolve(
  process.env.LANDA_VAULT_PATH ?? path.resolve(process.cwd(), '../../vault')
);
const API_TOKEN = process.env.LANDA_API_TOKEN;

async function main() {
  const engine = createLandaEngine(VAULT_PATH, { watch: false });
  const server = createLandaMcpServer(engine, API_TOKEN);
  const transport = new StdioServerTransport();
  await server.connect(transport);

  const cleanup = async () => {
    await engine.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void cleanup());
  process.on('SIGTERM', () => void cleanup());
}

main().catch((err) => {
  console.error('[LandaNotes MCP Fatal]', err);
  process.exit(1);
});
