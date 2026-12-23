import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { openDatabase, type DB } from '../../src/core/db.js';
import type { EditService } from '../../src/core/edits.js';
import { addFolder } from '../../src/core/library.js';
import { createPlaylist, addToPlaylist, getPlaylist } from '../../src/core/playlists.js';
import type { Scanner } from '../../src/core/scanner.js';
import { createApp } from '../../src/core/server.js';
import { applyChanges, readTags } from '../../src/core/tag-editor.js';
import { TINY_PNG, writeSampleLibrary } from '../helpers/fixtures.js';

let dir: string;
let music: string;
let db: DB;
let app: FastifyInstance;
let edits: EditService;
let scanner: Scanner;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'mla-edit-'));
  music = join(dir, 'music');
  writeSampleLibrary(music);
  db = openDatabase(':memory:');
  addFolder(db, music);
  const created = createApp({ db });
  app = created.app;
  edits = created.edits;
  scanner = created.scanner;
  await scanner.start();
});

afterEach(async () => {
  await app.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const idOf = (title: string) => (db.prepare('SELECT id FROM tracks WHERE title = ?').get(title) as { id: number }).id;
const pathOf = (id: number) => (db.prepare('SELECT path FROM tracks WHERE id = ?').get(id) as { path: string }).path;
const albumIds = () =>
  (db.prepare("SELECT id FROM tracks WHERE album = 'Synthwave Nights Vol. 2' ORDER BY track_no").all() as { id: number }[]).map((r) => r.id);
const post = async (url: string, payload: object) => app.inject({ method: 'POST', url, payload });

describe('tag edits', () => {
  it('reads the songs for the editor', async () => {
    const res = await post('/api/edit/read', { trackIds: albumIds() });
    expect(res.statusCode).toBe(200);
    const files = res.json().files;
    expect(files).toHaveLength(2);
    expect(files[0].fields).toMatchObject({ TITLE: ['Velvet Circuit'], ALBUM: ['Synthwave Nights Vol. 2'], MOOD: ['energetic'] });
  });

  it('reads many files in the order asked, reporting a missing one without stopping', async () => {
    const ids = (db.prepare('SELECT id FROM tracks ORDER BY id DESC').all() as { id: number }[]).map((r) => r.id);
    rmSync(pathOf(ids[1]));
    const files = (await post('/api/edit/read', { trackIds: ids })).json().files;
    expect(files.map((f: { trackId: number }) => f.trackId)).toEqual(ids);
    expect(files[1].error.code).toBe('FILE_MISSING');
    expect(files.filter((f: { error?: unknown }) => f.error)).toHaveLength(1);
  });

  it('saves a batch edit and updates the library right away', async () => {
    const ids = albumIds();
    const res = await post('/api/edit/tags', {
      trackIds: ids,
      set: { ALBUMARTIST: ['Neon Collective'], GENRE: ['Synthwave', 'Retro'] },
      remove: ['MOOD'],
      cover: { action: 'replace', mime: 'image/png', data: TINY_PNG.toString('base64') },
    });
    expect(res.statusCode).toBe(200);
    const status = await edits.idle();
    expect(status).toMatchObject({ kind: 'tags', total: 2, done: 2, failed: 0 });

    // Library: album artist, genres and the removed custom field, without a scan.
    const row = db.prepare('SELECT album_artist, genre FROM tracks WHERE id = ?').get(ids[0]) as { album_artist: string };
    expect(row.album_artist).toBe('Neon Collective');
    const genres = db.prepare("SELECT value FROM tags WHERE track_id = ? AND key = 'genre' ORDER BY value").all(ids[0]);
    expect(genres.map((g) => (g as { value: string }).value)).toEqual(['Retro', 'Synthwave']);
    expect(db.prepare("SELECT count(*) AS n FROM tags WHERE key = 'mood' AND track_id = ?").get(ids[0])).toEqual({ n: 0 });
    const album = db.prepare("SELECT artist FROM albums WHERE name = 'Synthwave Nights Vol. 2'").get() as { artist: string };
    expect(album.artist).toBe('Neon Collective');
    expect((await app.inject({ url: `/api/tracks/${ids[0]}/cover` })).statusCode).toBe(200);

    // A later scan finds nothing to re-read.
    const scan = await scanner.start();
    expect(scan.updated).toBe(0);

    const history = (await app.inject({ url: '/api/edit/history' })).json();
    expect(history[0]).toMatchObject({ kind: 'tags', file_count: 2, summary: { fields: ['ALBUMARTIST', 'GENRE', 'MOOD'], cover: 'replace' } });
  });

  it('undoes an edit, but not over a later change', async () => {
    const [a, b] = albumIds();
    await post('/api/edit/tags', { trackIds: [a, b], set: { ALBUM: ['Changed'] } });
    await edits.idle();
    // Song b is changed again outside this edit.
    await applyChanges(pathOf(b), { set: { ALBUM: ['Changed elsewhere'] } });

    const batch = edits.history()[0];
    const res = await post(`/api/edit/history/${batch.id}/undo`, {});
    expect(res.statusCode).toBe(200);
    const status = await edits.idle();
    expect(status).toMatchObject({ kind: 'undo', done: 2, failed: 1 });
    expect(status.errors[0]).toMatchObject({ trackId: b, code: 'CHANGED_SINCE' });
    expect((await readTags(pathOf(a))).fields.ALBUM).toEqual(['Synthwave Nights Vol. 2']);
    expect((await readTags(pathOf(b))).fields.ALBUM).toEqual(['Changed elsewhere']);
    expect(edits.history()[0].undone_at).not.toBeNull();
    expect((await post(`/api/edit/history/${batch.id}/undo`, {})).json().code).toBe('ALREADY_UNDONE');
  });

  it('reports files that cannot be edited and keeps going', async () => {
    const [a, b] = albumIds();
    rmSync(pathOf(a));
    await post('/api/edit/tags', { trackIds: [a, b], set: { COMMENT: ['ok'] } });
    const status = await edits.idle();
    expect(status).toMatchObject({ done: 2, failed: 1 });
    expect(status.errors[0]).toMatchObject({ trackId: a, code: 'FILE_MISSING' });
    expect((await readTags(pathOf(b))).fields.COMMENT).toEqual(['ok']);
  });

  it('rejects invalid requests', async () => {
    const [a] = albumIds();
    expect((await post('/api/edit/tags', { trackIds: [a], set: { 'bad name': ['x'] } })).statusCode).toBe(400);
    expect((await post('/api/edit/tags', { trackIds: [a], cover: { action: 'replace', mime: 'image/gif', data: 'x' } })).statusCode).toBe(400);
    expect((await post('/api/edit/tags', { trackIds: [a], cover: { action: 'replace' } })).json().code).toBe('INVALID_COVER');
    expect((await post('/api/edit/tags', { trackIds: [999999], set: { TITLE: ['x'] } })).json().code).toBe('NOT_FOUND');
  });

  it('runs one job at a time and never during a scan', async () => {
    const [a] = albumIds();
    await post('/api/scan', {});
    const res = await post('/api/edit/tags', { trackIds: [a], set: { TITLE: ['x'] } });
    // The scan of 6 files may already be done; either way the answer is consistent.
    if (res.statusCode === 409) expect(res.json().code).toBe('SCAN_RUNNING');
    else {
      expect((await post('/api/scan', {})).json().code).toBe('EDIT_RUNNING');
      await edits.idle();
    }
    await scanner.start();
  });

  it('is turned off in read-only installations', async () => {
    const ro = createApp({ db, readOnly: true });
    expect((await ro.app.inject({ url: '/api/edit/capabilities' })).json()).toMatchObject({ editing: false, sources: [] });
    const res = await ro.app.inject({ method: 'POST', url: '/api/edit/tags', payload: { trackIds: albumIds(), set: { TITLE: ['x'] } } });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('READ_ONLY');
    await ro.app.close();
  });
});

describe('table edits', () => {
  it('saves different values per song as one batch, and undoes it in one step', async () => {
    const [a, b] = albumIds();
    const res = await post('/api/edit/table', {
      items: [
        { trackId: a, set: { TITLE: ['Velvet Circuit (2025 mix)'], TRACKNUMBER: ['7'] } },
        { trackId: b, set: { TITLE: ['Chrome Sunset (edit)'], MOOD: [] } },
      ],
    });
    expect(res.statusCode).toBe(200);
    const status = await edits.idle();
    expect(status).toMatchObject({ kind: 'tags', total: 2, done: 2, failed: 0 });
    expect((await readTags(pathOf(a))).fields).toMatchObject({ TITLE: ['Velvet Circuit (2025 mix)'], TRACKNUMBER: ['7'], MOOD: ['energetic'] });
    expect((await readTags(pathOf(b))).fields.TITLE).toEqual(['Chrome Sunset (edit)']);
    expect((await readTags(pathOf(b))).fields.MOOD).toBeUndefined();
    expect((db.prepare('SELECT title FROM tracks WHERE id = ?').get(a) as { title: string }).title).toBe('Velvet Circuit (2025 mix)');

    const history = (await app.inject({ url: '/api/edit/history' })).json();
    expect(history[0]).toMatchObject({ kind: 'tags', file_count: 2 });
    expect(history[0].summary.fields.sort()).toEqual(['MOOD', 'TITLE', 'TRACKNUMBER']);

    await post(`/api/edit/history/${history[0].id}/undo`, {});
    await edits.idle();
    expect((await readTags(pathOf(a))).fields.TITLE).toEqual(['Velvet Circuit']);
    expect((await readTags(pathOf(b))).fields.MOOD).toBeDefined();
  });

  it('rejects invalid table requests', async () => {
    expect((await post('/api/edit/table', { items: [] })).statusCode).toBe(400);
    expect((await post('/api/edit/table', { items: [{ trackId: albumIds()[0], set: { 'bad name': ['x'] } }] })).statusCode).toBe(400);
    expect((await post('/api/edit/table', { items: [{ trackId: 999999, set: { TITLE: ['x'] } }] })).statusCode).toBe(404);
  });
});

describe('rename from tags', () => {
  const pattern = '{albumartist}/{album}/{track:2} - {title}';

  it('previews new names and marks problems', async () => {
    const ids = (db.prepare('SELECT id FROM tracks ORDER BY id').all() as { id: number }[]).map((r) => r.id);
    const res = await post('/api/edit/rename/preview', { trackIds: ids, pattern });
    const items = res.json().items as { from: string; to: string | null; status: string; missing?: string[] }[];
    expect(items.find((i) => i.from.includes('velvet_circuit'))).toMatchObject({
      to: 'Various Artists/Synthwave Nights Vol. 2/01 - Velvet Circuit.mp3',
      status: 'ok',
    });
    expect(items.find((i) => i.from.includes('untagged'))).toMatchObject({ status: 'missing', to: null });
    expect(items.find((i) => i.from.includes('untagged'))!.missing).toEqual(expect.arrayContaining(['albumartist', 'album', 'track']));

    // A file already using the new name.
    const velvet = items.find((i) => i.from.includes('velvet_circuit'))!;
    const taken = join(music, ...velvet.to!.split('/'));
    mkdirSync(dirname(taken), { recursive: true });
    writeFileSync(taken, 'x');
    const again = (await post('/api/edit/rename/preview', { trackIds: ids, pattern })).json().items as { from: string; status: string }[];
    expect(again.find((i) => i.from.includes('velvet_circuit'))!.status).toBe('exists');

    // Two songs that would get the same name.
    const dup = (await post('/api/edit/rename/preview', { trackIds: albumIds(), pattern: '{album}' })).json().items as { status: string }[];
    expect(dup.map((i) => i.status)).toEqual(['duplicate', 'duplicate']);

    expect((await post('/api/edit/rename/preview', { trackIds: ids, pattern: '../{title}' })).json().code).toBe('INVALID_PATTERN');
    expect((await post('/api/edit/rename/preview', { trackIds: ids, pattern: 'no fields' })).json().code).toBe('INVALID_PATTERN');
  });

  it('renames files, keeps playlists, removes empty folders, and undoes', async () => {
    const ids = albumIds();
    const oldPaths = ids.map(pathOf);
    const pl = createPlaylist(db, 'Mix');
    addToPlaylist(db, pl.id, ids);

    expect((await post('/api/edit/rename', { trackIds: ids, pattern: 'Renamed/{track:2} {title}' })).statusCode).toBe(200);
    const status = await edits.idle();
    expect(status).toMatchObject({ kind: 'rename', done: 2, failed: 0 });
    expect(pathOf(ids[0])).toBe(join(music, 'Renamed', '01 Velvet Circuit.mp3'));
    expect(existsSync(pathOf(ids[0]))).toBe(true);
    expect(existsSync(oldPaths[0])).toBe(false);
    expect(existsSync(join(music, 'Compilations', 'Synthwave Nights Vol. 2'))).toBe(false); // left empty, removed
    expect(getPlaylist(db, pl.id)!.items.map((i) => i.id)).toEqual(ids);

    await post(`/api/edit/history/${edits.history()[0].id}/undo`, {});
    expect(await edits.idle()).toMatchObject({ kind: 'undo', failed: 0 });
    expect(ids.map(pathOf)).toEqual(oldPaths);
    expect(oldPaths.every((p) => existsSync(p))).toBe(true);
    expect(existsSync(join(music, 'Renamed'))).toBe(false);
  });

  it('leaves a read-only file where it is and reports it', async () => {
    if (process.getuid?.() === 0) return; // root can write to it
    const ids = albumIds();
    const [locked, other] = ids.map(pathOf);
    chmodSync(locked, 0o444);
    try {
      await post('/api/edit/rename', { trackIds: ids, pattern: 'Renamed/{track:2} {title}' });
      const status = await edits.idle();
      expect(status).toMatchObject({ kind: 'rename', done: 2, failed: 1 });
      expect(status.errors).toMatchObject([{ trackId: ids[0], path: locked, code: 'READ_ONLY_FILE' }]);
      expect(existsSync(locked)).toBe(true);
      expect(pathOf(ids[0])).toBe(locked);
      expect(existsSync(other)).toBe(false);
    } finally {
      chmodSync(locked, 0o644);
    }
  });
});
