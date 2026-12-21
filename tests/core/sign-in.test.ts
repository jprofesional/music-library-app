// Signing in (BL-18, FR-81 to FR-83): sessions, the profiles' passwords and the admin profile's password file.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { openDatabase, type DB } from '../../src/core/db.js';
import { addFolder } from '../../src/core/library.js';
import { AdminPassword, hashPassword, verifyPassword } from '../../src/core/passwords.js';
import { defaultProfile } from '../../src/core/profiles.js';
import { Scanner } from '../../src/core/scanner.js';
import { createApp } from '../../src/core/server.js';
import { writeSampleLibrary } from '../helpers/fixtures.js';

let dir: string;
let db: DB;
let app: FastifyInstance;
let first: number;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'mla-sign-in-'));
  writeSampleLibrary(join(dir, 'music'));
  db = openDatabase(':memory:');
  first = defaultProfile(db);
  addFolder(db, join(dir, 'music'), first);
  await new Scanner(db).start(false, first);
  app = createApp({ db, adminPasswordFile: join(dir, 'admin-password.json') }).app;
});

afterEach(async () => {
  await app.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

type Json = Record<string, unknown>;
const call = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: Json, session?: string) => {
  const res = await app.inject({ method, url, payload, headers: session ? { 'x-mla-session': session } : {} });
  return { status: res.statusCode, body: res.json() as Json };
};
const signIn = async (body: Json) => (await call('POST', '/api/session', body)).body.token as string;

/** Signs in to the admin profile, changing the default password the first time. */
async function admin(): Promise<string> {
  const token = await signIn({ admin: true, password: 'admin' });
  await call('PUT', '/api/session/password', { password: 'harbor-lights' }, token);
  return token;
}

describe('passwords', () => {
  it('are stored as slow hashes that only the right password matches', async () => {
    const hash = await hashPassword('correct horse');
    expect(hash).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(hash).not.toContain('correct horse');
    expect(await verifyPassword('correct horse', hash)).toBe(true);
    expect(await verifyPassword('correct hors', hash)).toBe(false);
    expect(await hashPassword('correct horse')).not.toBe(hash); // salted
  });

  it('keeps the admin password in its own file; deleting the file resets it to the default', async () => {
    const file = join(dir, 'admin.json');
    const store = new AdminPassword(file);
    expect(store.isDefault()).toBe(true);
    expect(await store.verify('admin')).toBe(true);
    await store.set('s3cret');
    expect(readFileSync(file, 'utf8')).not.toContain('s3cret');
    expect(await new AdminPassword(file).verify('s3cret')).toBe(true);
    expect(await new AdminPassword(file).verify('admin')).toBe(false);
    rmSync(file);
    expect(new AdminPassword(file).isDefault()).toBe(true);
  });
});

describe('signing in', () => {
  it('signs in the only profile without a password automatically', async () => {
    expect((await call('GET', '/api/profiles')).body).toMatchObject({ automatic: first, profiles: [{ id: first, hasPassword: false }] });
    expect((await call('GET', '/api/session')).body).toEqual({ kind: null });
    expect((await call('POST', '/api/search/counts', {})).body).toEqual({ songs: 6, albums: 3 });
  });

  it('asks the admin to change the default password before anything else', async () => {
    expect((await call('POST', '/api/session', { admin: true, password: 'wrong' })).status).toBe(401);
    const res = await call('POST', '/api/session', { admin: true, password: 'admin' });
    expect(res.body).toMatchObject({ kind: 'admin', mustChangePassword: true });
    const token = res.body.token as string;
    expect((await call('GET', '/api/admin/profiles', undefined, token)).body).toMatchObject({ code: 'CHANGE_PASSWORD' });
    expect((await call('PUT', '/api/session/password', { password: 'admin' }, token)).body).toMatchObject({ code: 'SAME_PASSWORD' });
    expect((await call('PUT', '/api/session/password', { password: 'harbor-lights' }, token)).status).toBe(200);
    expect(existsSync(join(dir, 'admin-password.json'))).toBe(true);
    expect((await call('GET', '/api/admin/profiles', undefined, token)).status).toBe(200);
    // The admin profile has no library.
    expect((await call('POST', '/api/search/counts', {}, token)).body).toMatchObject({ code: 'NO_PROFILE' });
    // The new password works; the default one doesn't any more.
    expect((await call('POST', '/api/session', { admin: true, password: 'admin' })).status).toBe(401);
    expect((await call('POST', '/api/session', { admin: true, password: 'harbor-lights' })).body).toMatchObject({ mustChangePassword: false });
  });

  it('with several profiles, each request acts for its own session, and signing out ends it', async () => {
    const token = await admin();
    const created = await call('POST', '/api/admin/profiles', { name: 'Marisol', password: 'rio' }, token);
    expect(created.body).toMatchObject({ kind: 'working', name: 'Marisol', hasPassword: true });
    const marisol = created.body.id as number;
    expect((await call('POST', '/api/admin/profiles', { name: 'X' })).body).toMatchObject({ code: 'ADMIN_ONLY' });

    // Nobody is signed in automatically any more.
    expect((await call('GET', '/api/profiles')).body).toMatchObject({ automatic: null });
    expect((await call('POST', '/api/search/counts', {})).body).toMatchObject({ code: 'NO_PROFILE' });

    expect((await call('POST', '/api/session', { profileId: marisol, password: 'nope' })).status).toBe(401);
    const mine = await signIn({ profileId: marisol, password: 'rio' });
    const theirs = await signIn({ profileId: first });
    expect((await call('GET', '/api/session', undefined, mine)).body).toMatchObject({ kind: 'working', profile: { id: marisol } });
    expect((await call('POST', '/api/search/counts', {}, mine)).body).toEqual({ songs: 0, albums: 0 });
    expect((await call('POST', '/api/search/counts', {}, theirs)).body).toEqual({ songs: 6, albums: 3 });
    // Media URLs carry the session in the query.
    expect((await app.inject({ method: 'GET', url: `/api/playlists?session=${mine}` })).statusCode).toBe(200);

    await call('DELETE', '/api/session', undefined, mine);
    expect((await call('GET', '/api/session', undefined, mine)).body).toEqual({ kind: null });
    expect((await call('POST', '/api/search/counts', {}, mine)).body).toMatchObject({ code: 'NO_PROFILE' });
  });

  it('lets a working profile set, change and remove its own password', async () => {
    let token = await signIn({ profileId: first });
    expect((await call('PUT', '/api/session/password', { password: 'pier' }, token)).status).toBe(200);
    expect((await call('GET', '/api/profiles')).body).toMatchObject({ automatic: null, profiles: [{ hasPassword: true }] });
    expect((await call('POST', '/api/session', { profileId: first })).status).toBe(401);
    token = await signIn({ profileId: first, password: 'pier' });
    expect((await call('PUT', '/api/session/password', { current: 'wrong', password: 'x' }, token)).status).toBe(401);
    expect((await call('PUT', '/api/session/password', { current: 'pier', password: null }, token)).status).toBe(200);
    expect((await call('GET', '/api/profiles')).body).toMatchObject({ automatic: first });
  });

  it('opens with the colors of the last profile that signed in', async () => {
    const token = await admin();
    const other = (await call('POST', '/api/admin/profiles', { name: 'Neon' }, token)).body.id as number;
    const neon = await signIn({ profileId: other });
    await call('PUT', '/api/settings/ui', { colorScheme: 'hc-dark', language: 'es' }, neon);
    expect((await call('GET', '/api/settings/startup')).body).toMatchObject({ colorScheme: 'hc-dark', language: 'es' });
    await signIn({ profileId: first });
    expect((await call('GET', '/api/settings/startup')).body).toMatchObject({ colorScheme: 'system', language: 'system' });
  });
});
