import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { LandaEngine, VaultEvent } from '@landanotes/core';
import { type AuthEnv, requireAuth } from '../middleware/auth.js';

export function createEventsRoutes(engine: LandaEngine): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>();

  app.get('/events', (c) => {
    const actor = requireAuth(c);

    return streamSSE(c, async (stream) => {
      await stream.writeSSE({
        event: 'connected',
        data: JSON.stringify({ timestamp: new Date().toISOString() }),
      });

      const onChange = (event: VaultEvent) => {
        // Filter note-specific events to only those the actor can access
        if (
          event.path &&
          event.type !== 'note:deleted' &&
          event.type !== 'tree:changed' &&
          event.type !== 'share:changed'
        ) {
          if (!engine.permissions.canReadNote(actor, event.path)) {
            return;
          }
        }
        void stream.writeSSE({
          event: event.type,
          data: JSON.stringify(event),
        });
      };

      engine.vault.on('change', onChange);

      const keepAlive = setInterval(() => {
        void stream.writeSSE({ event: 'ping', data: '' });
      }, 25_000);

      stream.onAbort(() => {
        clearInterval(keepAlive);
        engine.vault.off('change', onChange);
      });

      // Keep stream open until aborted
      await new Promise<void>((resolve) => {
        stream.onAbort(() => resolve());
      });
    });
  });

  return app;
}
