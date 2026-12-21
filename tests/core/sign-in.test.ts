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
const call = async (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: Json, session?: string) => {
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

describe('managing profiles (admin)', () => {
  it('renames, changes the avatar, deactivates and reactivates a profile, signing it out', async () => {
    const token = await admin();
    const id = (await call('POST', '/api/admin/profiles', { name: 'Neon', avatar: 'vinyl:pink' }, token)).body.id as number;
    expect((await call('POST', '/api/admin/profiles', { name: 'Bad', avatar: 'kazoo:red' }, token)).status).toBe(400);
    const neon = await signIn({ profileId: id });

    expect((await call('PATCH', `/api/admin/profiles/${id}`, { name: 'Neon Fields', avatar: 'star:teal' }, token)).body).toMatchObject({
      name: 'Neon Fields',
      avatar: 'star:teal',
    });
    expect((await call('PATCH', `/api/admin/profiles/${id}`, { active: false }, token)).body).toMatchObject({ active: false });
    expect((await call('GET', '/api/session', undefined, neon)).body).toEqual({ kind: null });
    expect((await call('POST', '/api/session', { profileId: id })).status).toBe(404);
    await call('PATCH', `/api/admin/profiles/${id}`, { active: true }, token);
    expect((await call('POST', '/api/session', { profileId: id })).status).toBe(200);
    expect((await call('PATCH', '/api/admin/profiles/999', { name: 'X' }, token)).status).toBe(404);
  });

  it('resets a forgotten password', async () => {
    const token = await admin();
    const id = (await call('POST', '/api/admin/profiles', { name: 'Marisol', password: 'rio' }, token)).body.id as number;
    await call('PUT', `/api/admin/profiles/${id}/password`, { password: 'raices' }, token);
    expect((await call('POST', '/api/session', { profileId: id, password: 'rio' })).status).toBe(401);
    expect((await call('POST', '/api/session', { profileId: id, password: 'raices' })).status).toBe(200);
    await call('PUT', `/api/admin/profiles/${id}/password`, { password: null }, token);
    expect((await call('POST', '/api/session', { profileId: id })).status).toBe(200);
  });

  it('deletes a profile with its playlists, and the songs no other profile sees', async () => {
    const token = await admin();
    const id = (await call('POST', '/api/admin/profiles', { name: 'Compilations' }, token)).body.id as number;
    const theirs = await signIn({ profileId: id });
    await call('POST', '/api/folders', { path: join(dir, 'music', 'Compilations') }, theirs);
    // Their own folder, inside the first profile's: the songs stay for the first profile.
    await app.inject({ method: 'POST', url: '/api/playlists', payload: { name: 'Synth' }, headers: { 'x-mla-session': theirs } });
    const outside = join(dir, 'outside');
    writeSampleLibrary(outside);
    await call('POST', '/api/folders', { path: outside }, theirs);
    await new Scanner(db).start(false, id);
    expect(db.prepare('SELECT count(*) AS n FROM tracks').get()).toEqual({ n: 12 });

    expect((await call('DELETE', `/api/admin/profiles/${id}`, undefined, token)).status).toBe(200);
    expect((await call('GET', '/api/session', undefined, theirs)).body).toEqual({ kind: null });
    expect(db.prepare('SELECT count(*) AS n FROM playlists').get()).toEqual({ n: 0 });
    // The removal runs in the background: wait for it.
    for (let i = 0; i < 50 && (db.prepare('SELECT count(*) AS n FROM folders WHERE removed_at IS NOT NULL').get() as { n: number }).n; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(db.prepare('SELECT count(*) AS n FROM tracks').get()).toEqual({ n: 6 });
    expect((await call('POST', '/api/search/counts', {})).body).toEqual({ songs: 6, albums: 3 });
    expect((await call('DELETE', `/api/admin/profiles/${id}`, undefined, token)).status).toBe(404);
  });

  it('a profile renames itself and picks its avatar', async () => {
    const token = await signIn({ profileId: first });
    expect((await call('PATCH', '/api/session/profile', { name: 'Aurora', avatar: 'moon:blue' }, token)).body).toMatchObject({
      name: 'Aurora',
      avatar: 'moon:blue',
    });
    expect((await call('PATCH', '/api/session/profile', { name: '   ' }, token)).status).toBe(400);
  });

  it('sets the picker language and automatic updates for the whole computer', async () => {
    const token = await admin();
    expect((await call('GET', '/api/admin/settings', undefined, token)).body).toEqual({ autoUpdate: true, pickerLanguage: 'last' });
    await call('PUT', '/api/admin/settings', { autoUpdate: false, pickerLanguage: 'es' }, token);
    expect((await call('GET', '/api/settings/startup')).body).toMatchObject({ language: 'es', autoUpdate: false });
    expect((await call('PUT', '/api/admin/settings', { pickerLanguage: 'es' })).status).toBe(403);
  });
});
