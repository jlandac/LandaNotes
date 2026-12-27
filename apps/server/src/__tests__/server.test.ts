import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLandaEngine, type LandaEngine } from '@landanotes/core';
import { createServerApp } from '../app.js';

function extractCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  return setCookie.split(';')[0] ?? '';
}

describe('@landanotes/server HTTP API & Sharing', () => {
  let tmpDir: string;
  let engine: LandaEngine;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'landanotes-server-'));
    engine = createLandaEngine(tmpDir, { watch: false });
  });

  afterEach(async () => {
    await engine.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('supports full auth, note CRUD, user sharing, and public share links', async () => {
    const app = createServerApp(engine);

    // 1. Register Alice (admin) and Bob (member)
    const regAlice = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Alice',
        email: 'alice@landa.dev',
        password: 'password123',
      }),
    });
    expect(regAlice.status).toBe(201);
    const aliceCookie = extractCookie(regAlice);

    const regBob = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Bob',
        email: 'bob@landa.dev',
        password: 'password123',
      }),
    });
    expect(regBob.status).toBe(201);
    const bobCookie = extractCookie(regBob);

    // 2. Alice creates a note
    const createRes = await app.request('/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({
        path: 'proyectos/lanzamiento.md',
        title: 'Lanzamiento v1',
        content: 'Checklist del lanzamiento inicial',
        tags: ['lanzamiento'],
      }),
    });
    expect(createRes.status).toBe(201);

    // 3. Bob gets 403 trying to read Alice's note
    const bobDenied = await app.request(
      '/api/notes/read?path=proyectos%2Flanzamiento.md',
      { headers: { Cookie: bobCookie } }
    );
    expect(bobDenied.status).toBe(403);

    // 4. Alice shares the note with Bob as editor
    const shareRes = await app.request('/api/share/permissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({
        resourceType: 'note',
        resourcePath: 'proyectos/lanzamiento.md',
        email: 'bob@landa.dev',
        role: 'editor',
      }),
    });
    expect(shareRes.status).toBe(201);

    // 5. Bob can now read and edit the note
    const bobEdit = await app.request('/api/notes', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: bobCookie },
      body: JSON.stringify({
        path: 'proyectos/lanzamiento.md',
        content: 'Checklist actualizado por Bob',
      }),
    });
    expect(bobEdit.status).toBe(200);

    // 6. Alice creates a public share link (read-only)
    const linkRes = await app.request('/api/share/links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({
        resourceType: 'note',
        resourcePath: 'proyectos/lanzamiento.md',
        access: 'viewer',
      }),
    });
    expect(linkRes.status).toBe(201);
    const { link } = (await linkRes.json()) as { link: { token: string } };

    // 7. Unauthenticated guest can read via /api/shared/:token, but cannot edit
    const guestRead = await app.request(`/api/shared/${link.token}`);
    expect(guestRead.status).toBe(200);
    const guestData = (await guestRead.json()) as { note: { content: string } };
    expect(guestData.note.content).toContain('actualizado por Bob');

    const guestWrite = await app.request(`/api/shared/${link.token}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'Intento de escritura' }),
    });
    expect(guestWrite.status).toBe(403);
  });
});
