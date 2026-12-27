import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { normalizeRelativePath, type AccessRole, type LandaEngine } from '@landanotes/core';
import { resolveActorFromRequest, SESSION_COOKIE_NAME } from '../middleware/auth.js';

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;

interface CollabConn {
  ws: WebSocket;
  role: AccessRole;
  controlledClientIds: Set<number>;
}

interface CollabRoom {
  notePath: string;
  doc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  conns: Set<CollabConn>;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

export class YjsCollabServer {
  private readonly wss = new WebSocketServer({ noServer: true });
  private readonly rooms = new Map<string, CollabRoom>();

  constructor(private readonly engine: LandaEngine) {}

  public handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/ws/collab')) {
      socket.destroy();
      return;
    }

    const rawPath = url.searchParams.get('path') ?? url.pathname.replace(/^\/ws\/collab\/?/, '');
    const shareToken = url.searchParams.get('shareToken') ?? undefined;
    const cookies = parseCookies(req.headers.cookie);

    const { actor } = resolveActorFromRequest(this.engine, {
      sessionCookie: cookies[SESSION_COOKIE_NAME],
      authHeader: req.headers.authorization,
      shareToken,
    });

    if (!actor || !rawPath) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    let notePath: string;
    try {
      notePath = normalizeRelativePath(decodeURIComponent(rawPath), true);
    } catch {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const role = this.engine.permissions.resolveNoteAccess(actor, notePath);
    if (!role) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this.attachConnection(ws, notePath, role);
    });
  }

  private getOrCreateRoom(notePath: string): CollabRoom {
    const existing = this.rooms.get(notePath);
    if (existing) return existing;

    const doc = new Y.Doc();
    const awareness = new awarenessProtocol.Awareness(doc);
    const room: CollabRoom = {
      notePath,
      doc,
      awareness,
      conns: new Set(),
    };

    doc.on('update', (update: Uint8Array, origin: unknown) => {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MSG_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      const message = encoding.toUint8Array(encoder);
      for (const conn of room.conns) {
        if (conn !== origin && conn.ws.readyState === conn.ws.OPEN) {
          conn.ws.send(message);
        }
      }
    });

    awareness.on(
      'update',
      (
        { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown
      ) => {
        const changed = [...added, ...updated, ...removed];
        if (origin && typeof origin === 'object' && 'controlledClientIds' in origin) {
          const conn = origin as CollabConn;
          for (const id of added) conn.controlledClientIds.add(id);
          for (const id of removed) conn.controlledClientIds.delete(id);
        }

        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MSG_AWARENESS);
        encoding.writeVarUint8Array(
          encoder,
          awarenessProtocol.encodeAwarenessUpdate(awareness, changed)
        );
        const message = encoding.toUint8Array(encoder);
        for (const conn of room.conns) {
          if (conn.ws.readyState === conn.ws.OPEN) {
            conn.ws.send(message);
          }
        }
      }
    );

    this.rooms.set(notePath, room);
    return room;
  }

  private attachConnection(ws: WebSocket, notePath: string, role: AccessRole): void {
    const room = this.getOrCreateRoom(notePath);
    const conn: CollabConn = {
      ws,
      role,
      controlledClientIds: new Set(),
    };
    room.conns.add(conn);

    // Send Sync Step 1
    const syncEncoder = encoding.createEncoder();
    encoding.writeVarUint(syncEncoder, MSG_SYNC);
    syncProtocol.writeSyncStep1(syncEncoder, room.doc);
    ws.send(encoding.toUint8Array(syncEncoder));

    // Send existing awareness states
    const awarenessStates = room.awareness.getStates();
    if (awarenessStates.size > 0) {
      const awEncoder = encoding.createEncoder();
      encoding.writeVarUint(awEncoder, MSG_AWARENESS);
      encoding.writeVarUint8Array(
        awEncoder,
        awarenessProtocol.encodeAwarenessUpdate(room.awareness, Array.from(awarenessStates.keys()))
      );
      ws.send(encoding.toUint8Array(awEncoder));
    }

    ws.on('message', (data: Buffer | ArrayBuffer | Buffer[]) => {
      const buf = Buffer.isBuffer(data)
        ? new Uint8Array(data)
        : Array.isArray(data)
          ? new Uint8Array(Buffer.concat(data))
          : new Uint8Array(data);

      const decoder = decoding.createDecoder(buf);
      const messageType = decoding.readVarUint(decoder);

      if (messageType === MSG_SYNC) {
        const syncMessageType = decoding.peekVarUint(decoder);
        // Prevent read-only viewers from mutating the shared Y.Doc
        if (role === 'viewer' && (syncMessageType === 1 || syncMessageType === 2)) {
          return;
        }
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MSG_SYNC);
        syncProtocol.readSyncMessage(decoder, encoder, room.doc, conn);
        if (encoding.length(encoder) > 1) {
          ws.send(encoding.toUint8Array(encoder));
        }
      } else if (messageType === MSG_AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(
          room.awareness,
          decoding.readVarUint8Array(decoder),
          conn
        );
      }
    });

    ws.on('close', () => {
      room.conns.delete(conn);
      if (conn.controlledClientIds.size > 0) {
        awarenessProtocol.removeAwarenessStates(
          room.awareness,
          Array.from(conn.controlledClientIds),
          null
        );
      }
      if (room.conns.size === 0) {
        room.awareness.destroy();
        room.doc.destroy();
        this.rooms.delete(notePath);
      }
    });
  }

  public close(): void {
    for (const room of this.rooms.values()) {
      for (const conn of room.conns) {
        conn.ws.close();
      }
      room.awareness.destroy();
      room.doc.destroy();
    }
    this.rooms.clear();
    this.wss.close();
  }
}
