// Profile data (BL-18, FR-87): the choices for uninstalling, how the uninstaller's clean-up combines them (the admin's
// first), deleting a profile's data now, and going back to a fresh install.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { getSetting, openDatabase, setSetting, type DB } from '../../src/core/db.js';
import { addFolder } from '../../src/core/library.js';
import { createPlaylist } from '../../src/core/playlists.js';
import { deleteAllData, planUninstall, removeProfilesNow, setUninstallChoice } from '../../src/core/profile-data.js';
import { automaticProfile, createProfile, defaultProfile, listProfiles } from '../../src/core/profiles.js';
import { Scanner } from '../../src/core/scanner.js';
import { createApp } from '../../src/core/server.js';
import { writeSampleLibrary } from '../helpers/fixtures.js';

let dir: string;
let db: DB;
let first: number;
let second: number;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'mla-data-'));
  writeSampleLibrary(join(dir, 'music'));
  writeSampleLibrary(join(dir, 'other'));
  db = openDatabase(':memory:');
  first = defaultProfile(db);
  second = createProfile(db, 'Second').id;
  addFolder(db, join(dir, 'music'), first);
  addFolder(db, join(dir, 'other'), second);
  await new Scanner(db).start(false, first);
  await new Scanner(db).start(false, second);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const songs = () => (db.prepare('SELECT count(*) AS n FROM tracks').get() as { n: number }).n;

describe('the uninstaller clean-up plan', () => {
  it('asks about every profile by default', () => {
    expect(planUninstall(db)).toEqual({ everything: false, ask: [{ id: first, name: null }, { id: second, name: 'Second' }], remove: [] });
  });

  it("follows each profile's choice when the admin's is ask", () => {
    setUninstallChoice(db, 'delete', first);
    setUninstallChoice(db, 'keep', second);
    expect(planUninstall(db)).toEqual({ everything: false, ask: [], remove: [first] });
    setUninstallChoice(db, 'delete', second);
    expect(planUninstall(db)).toMatchObject({ everything: true, remove: [first, second] });
  });

  it("puts the admin's choice first", () => {
    setUninstallChoice(db, 'delete', first);
    setUninstallChoice(db, 'keep');
    expect(planUninstall(db)).toEqual({ everything: false, ask: [], remove: [] });
    setUninstallChoice(db, 'delete');
    expect(planUninstall(db)).toEqual({ everything: true, ask: [], remove: [] });
  });

  it('deletes the chosen profiles and their songs right away, and says when none is left', () => {
    expect(songs()).toBe(12);
    expect(removeProfilesNow(db, [second])).toBe(false);
    expect(songs()).toBe(6);
    expect(listProfiles(db).map((p) => p.kind)).toEqual(['admin', 'working']);
    expect(removeProfilesNow(db, [first])).toBe(true);
    expect(songs()).toBe(0);
  });
});

describe('deleting all data', () => {
  it('goes back to a fresh install', () => {
    createPlaylist(db, 'Mix', first);
    setSetting(db, 'autoUpdate', false);
    deleteAllData(db);
    expect(songs()).toBe(0);
    expect(db.prepare('SELECT count(*) AS n FROM folders').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT count(*) AS n FROM playlists').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT count(*) AS n FROM track_fts').get()).toEqual({ n: 0 });
    expect(getSetting(db, 'autoUpdate', true)).toBe(true);
    const profiles = listProfiles(db);
    expect(profiles.map((p) => [p.kind, p.name, p.hasPassword])).toEqual([
      ['admin', null, false],
      ['working', null, false],
    ]);
    expect(automaticProfile(db)).toBe(profiles[1].id);
  });
});

describe('profile data in the API', () => {
  let app: FastifyInstance;
  const passwordFile = () => join(dir, 'admin-password.json');

  beforeEach(() => {
    app = createApp({ db, dbPath: join(dir, 'library.db'), readWorkers: 0, adminPasswordFile: passwordFile() }).app;
  });
  afterEach(() => app.close());

  type Json = Record<string, unknown>;
  const call = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: Json, session?: string) => {
    const res = await app.inject({ method, url, payload, headers: session ? { 'x-mla-session': session } : {} });
    return { status: res.statusCode, body: res.json() as Json };
  };
  const signIn = async (body: Json) => (await call('POST', '/api/session', body)).body.token as string;

  it("shows where the data is and keeps each profile's choice", async () => {
    const mine = await signIn({ profileId: second });
    expect((await call('GET', '/api/session/data', undefined, mine)).body).toEqual({ folder: dir, onUninstall: 'ask' });
    expect((await call('PUT', '/api/session/data', { onUninstall: 'delete' }, mine)).body).toMatchObject({ onUninstall: 'delete' });
    expect((await call('PUT', '/api/session/data', { onUninstall: 'maybe' }, mine)).status).toBe(400);
    expect(planUninstall(db).remove).toEqual([second]);
  });

  it('deletes my profile and its data now, signing it out', async () => {
    const mine = await signIn({ profileId: second });
    await new Promise((r) => setTimeout(r, 50)); // the scan started by signing in
    for (let i = 0; i < 50 && (await call('GET', '/api/scan/status')).body.state === 'running'; i++) await new Promise((r) => setTimeout(r, 20));
    expect((await call('DELETE', '/api/session/profile', undefined, mine)).status).toBe(200);
    expect((await call('GET', '/api/session', undefined, mine)).body).toEqual({ kind: null });
    expect(listProfiles(db).some((p) => p.id === second)).toBe(false);
    for (let i = 0; i < 50 && songs() > 6; i++) await new Promise((r) => setTimeout(r, 20));
    expect(songs()).toBe(6);
  });

  it('the admin deletes all data, resetting its own password and signing everyone out', async () => {
    const admin = await signIn({ admin: true, password: 'admin' });
    await call('PUT', '/api/session/password', { password: 'harbor-lights' }, admin);
    expect(existsSync(passwordFile())).toBe(true);
    const theirs = await signIn({ profileId: second });
    for (let i = 0; i < 50 && (await call('GET', '/api/scan/status')).body.state === 'running'; i++) await new Promise((r) => setTimeout(r, 20));
    expect((await call('PUT', '/api/admin/data', { onUninstall: 'keep' }, admin)).body).toEqual({ folder: dir, onUninstall: 'keep' });

    expect((await call('POST', '/api/admin/delete-all', {}, theirs)).status).toBe(403);
    expect((await call('POST', '/api/admin/delete-all', {}, admin)).status).toBe(200);
    expect(existsSync(passwordFile())).toBe(false);
    expect((await call('GET', '/api/session', undefined, theirs)).body).toEqual({ kind: null });
    expect((await call('GET', '/api/session', undefined, admin)).body).toEqual({ kind: null });
    expect(songs()).toBe(0);
    expect((await call('POST', '/api/search/counts', {})).body).toEqual({ songs: 0, albums: 0 });
  });
});
