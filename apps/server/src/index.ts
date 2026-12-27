import path from 'node:path';
import { serve } from '@hono/node-server';
import { createLandaEngine } from '@landanotes/core';
import { createServerApp } from './app.js';
import { YjsCollabServer } from './collab/yjs-server.js';

const PORT = Number(process.env.PORT ?? 3001);
const VAULT_PATH = path.resolve(
  process.env.LANDA_VAULT_PATH ?? path.resolve(process.cwd(), '../../vault')
);

const HOST = process.env.HOST;
const WEB_DIST = process.env.LANDA_WEB_DIST;
const ALLOW_REGISTRATION = process.env.LANDA_ALLOW_REGISTRATION !== 'false';

const engine = createLandaEngine(VAULT_PATH, { watch: true });
const app = createServerApp(engine, {
  webDist: WEB_DIST,
  allowRegistration: ALLOW_REGISTRATION,
});
const collab = new YjsCollabServer(engine);

const server = serve(
  {
    fetch: app.fetch,
    port: PORT,
    hostname: HOST,
  },
  (info) => {
    console.log(`[LandaNotes] Server running at http://localhost:${info.port}`);
    console.log(`[LandaNotes] Vault directory: ${VAULT_PATH}`);
  }
);

server.on('upgrade', (req, socket, head) => {
  collab.handleUpgrade(req, socket, head);
});

const shutdown = async () => {
  collab.close();
  server.close();
  await engine.close();
  process.exit(0);
};

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
