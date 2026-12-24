import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { openDatabase, type DB } from '../../src/core/db.js';
import type { EditService } from '../../src/core/edits.js';
import { addFolder } from '../../src/core/library.js';
import { LOCK_FIELD } from '../../src/core/lock.js';
import { readMetadata } from '../../src/core/metadata.js';
import type { Scanner } from '../../src/core/scanner.js';
import { createApp } from '../../src/core/server.js';
import { applyChanges, isLocked, readCoverData, readTags, setLocked } from '../../src/core/tag-editor.js';
import {
  emptyFlac, emptyM4a, emptyVorbis, emptyWma, SAMPLE_SONGS, silentAiff, silentMp3, silentOpus, silentWav, TINY_PNG, writeSampleLibrary,
} from '../helpers/fixtures.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mla-lock-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('the lock in the file', () => {
  it.each([
    ['mp3', silentMp3], ['flac', emptyFlac], ['wav', silentWav], ['aiff', silentAiff], ['m4a', emptyM4a],
    ['opus', silentOpus], ['ogg', emptyVorbis], ['wma', emptyWma],
  ])('is kept in %s, stops changes, and is taken out again', async (ext, create) => {
    const path = join(dir, `song.${ext}`);
    writeFileSync(path, create());
    await applyChanges(path, {
      set: { TITLE: ['Blue'], TRACKNUMBER: ['1'], SOURCE: ['CD'] },
      cover: ext === 'wav' ? undefined : { action: 'replace', mime: 'image/png', data: TINY_PNG },
    });
    const before = await readTags(path);
    const scannedBefore = await readMetadata(path);
    const cover = await readCoverData(path);
    expect([before.locked, scannedBefore.locked]).toEqual([false, false]);

    expect(await setLocked(path, true)).toBe(true);
    // The editor and the scanner both see the lock, and neither lists it as a tag. Everything else is as it was.
    expect(await readTags(path)).toEqual({ ...before, locked: true });
    expect(await readMetadata(path)).toEqual({ ...scannedBefore, locked: true });
    expect(await readCoverData(path)).toEqual(cover);

    const locked = readFileSync(path);
    await expect(applyChanges(path, { set: { TITLE: ['Red'] } })).rejects.toMatchObject({ code: 'LOCKED' });
    expect(await setLocked(path, true)).toBe(false); // already locked: not written again
    expect(readFileSync(path).equals(locked)).toBe(true);

    expect(await setLocked(path, false)).toBe(true);
    expect(await readTags(path)).toEqual(before);
    expect(await readMetadata(path)).toEqual(scannedBefore);
    expect(readdirSync(dir)).toEqual([`song.${ext}`]); // one file, no copies
  });

  it('cannot be set or removed as a normal tag', async () => {
    const path = join(dir, 'song.mp3');
    writeFileSync(path, silentMp3());
    await expect(applyChanges(path, { set: { [LOCK_FIELD]: ['1'] } })).rejects.toMatchObject({ code: 'INVALID_FIELD' });
    await expect(applyChanges(path, { remove: [LOCK_FIELD] })).rejects.toMatchObject({ code: 'INVALID_FIELD' });
  });

  it('treats a file whose tags cannot be read as not locked, but not a missing one', async () => {
    const path = join(dir, 'broken.flac');
    writeFileSync(path, 'not audio');
    expect(await isLocked(path)).toBe(false);
    await expect(isLocked(join(dir, 'missing.flac'))).rejects.toMatchObject({ code: 'FILE_MISSING' });
  });
});

describe('locked songs in the library', () => {
  let db: DB;
  let app: FastifyInstance;
  let edits: EditService;
  let scanner: Scanner;

  beforeEach(async () => {
    writeSampleLibrary(join(dir, 'music'));
    db = openDatabase(':memory:');
    addFolder(db, join(dir, 'music'));
    ({ app, edits, scanner } = createApp({ db }));
    await scanner.start();
  });
  afterEach(async () => {
    await app.close();
    db.close();
  });

  const post = async (url: string, payload: object) => app.inject({ method: 'POST', url, payload });
  const track = (title: string) =>
    db.prepare('SELECT id, path, locked FROM tracks WHERE title = ?').get(title) as { id: number; path: string; locked: number };
  const lock = async (trackIds: number[], locked: boolean) => {
    expect((await post('/api/edit/lock', { trackIds, locked })).statusCode).toBe(200);
    return edits.idle();
  };

  it('are locked and unlocked in one go, show as locked, and stay out of the edit history', async () => {
    const [a, b] = SAMPLE_SONGS.slice(0, 2).map((s) => track(s.tags!.title!));
    expect(await lock([a.id, b.id], true)).toMatchObject({ kind: 'lock', done: 2, failed: 0, batchId: null });
    const items = (await post('/api/search', { types: ['song'] })).json().songs.items as { id: number; locked: number }[];
    expect(items.filter((t) => t.locked).map((t) => t.id).sort()).toEqual([a.id, b.id].sort());
    expect(db.prepare("SELECT count(*) AS n FROM tags WHERE key LIKE '%LOCKED%'").get()).toEqual({ n: 0 });
    const files = (await post('/api/edit/read', { trackIds: [a.id] })).json().files;
    expect(files[0].locked).toBe(true);
    expect(files[0].fields[LOCK_FIELD]).toBeUndefined();
    expect(edits.history()).toEqual([]);
    expect(await lock([a.id], false)).toMatchObject({ kind: 'unlock', done: 1, failed: 0 });
    expect(track(SAMPLE_SONGS[0].tags!.title!).locked).toBe(0);
    // A file that is gone is reported, and the rest are still locked.
    rmSync(a.path);
    expect(await lock([a.id, b.id], true)).toMatchObject({ done: 2, failed: 1, errors: [{ trackId: a.id, code: 'FILE_MISSING' }] });
  });

  it('are not edited, renamed or changed by an undo; the others are', async () => {
    const ids = (db.prepare("SELECT id FROM tracks WHERE album = 'Synthwave Nights Vol. 2' ORDER BY track_no").all() as { id: number }[]).map((r) => r.id);
    await post('/api/edit/tags', { trackIds: ids, set: { GENRE: ['Retro'] } });
    await edits.idle();
    const pathOf = (id: number) => (db.prepare('SELECT path FROM tracks WHERE id = ?').get(id) as { path: string }).path;
    const locked = pathOf(ids[0]);
    // Locked from another computer: the library doesn't know yet, only the file does.
    await setLocked(locked, true);
    const { mtimeMs } = statSync(locked);
    const refused = { done: 2, failed: 1, errors: [{ trackId: ids[0], code: 'LOCKED' }] };

    await post('/api/edit/rename', { trackIds: ids, pattern: 'Renamed/{track:2} {title}' });
    expect(await edits.idle()).toMatchObject({ kind: 'rename', ...refused });
    expect(existsSync(locked)).toBe(true);
    expect(pathOf(ids[1])).toContain('Renamed');

    await post(`/api/edit/history/${edits.history().find((h) => h.kind === 'tags')!.id}/undo`, {});
    expect(await edits.idle()).toMatchObject({ kind: 'undo', ...refused });
    expect((await readTags(locked)).fields.GENRE).toEqual(['Retro']);
    expect((await readTags(pathOf(ids[1]))).fields.GENRE).toEqual(['Synthwave']);

    await post('/api/edit/tags', { trackIds: ids, set: { TITLE: ['Same'] } });
    expect(await edits.idle()).toMatchObject({ kind: 'tags', ...refused });
    expect(statSync(locked).mtimeMs).toBe(mtimeMs);

    // The next scan brings the lock into the library.
    await scanner.start();
    expect(db.prepare('SELECT id FROM tracks WHERE locked = 1').all()).toEqual([{ id: ids[0] }]);
  });
});
