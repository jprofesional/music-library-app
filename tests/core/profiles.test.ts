// Local user profiles (BL-18): the songs are stored once, and each profile sees the songs of its own library folders,
// with its own settings and playlists. Songs belong to the deepest library folder (nested folders across profiles).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, type DB } from '../../src/core/db.js';
import { listFolderChildren } from '../../src/core/folders.js';
import { FolderRemoval } from '../../src/core/folder-removal.js';
import { addFolder, listFolders, rebuildAggregates, removeFolder } from '../../src/core/library.js';
import { addToPlaylist, createPlaylist, getPlaylist, listPlaylists } from '../../src/core/playlists.js';
import { automaticProfile, createProfile, defaultProfile, setProfileSetting } from '../../src/core/profiles.js';
import { getUiSettings } from '../../src/core/routes/settings.js';
import { Scanner } from '../../src/core/scanner.js';
import { getAlbum, getFilterKeys, search, searchCounts, tagValues } from '../../src/core/search.js';
import { createApp } from '../../src/core/server.js';
import { writeSampleLibrary, writeSong } from '../helpers/fixtures.js';

let dir: string;
let music: string;
let db: DB;
let first: number;
let second: number;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mla-profiles-'));
  music = join(dir, 'music');
  writeSampleLibrary(music);
  db = openDatabase(':memory:');
  first = defaultProfile(db);
  second = createProfile(db, 'Second').id;
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const titles = (profile: number, q?: string) =>
  search(db, { q, types: ['song'], sort: 'title', limit: 100, profile })
    .songs!.items.map((s) => s.title ?? s.filename)
    .sort();
const songFolder = (title: string) =>
  db.prepare('SELECT f.path FROM tracks t JOIN folders f ON f.id = t.folder_id WHERE t.title = ?').get(title) as { path: string };

describe('profiles', () => {
  it('each sees only the songs of its own library folders', async () => {
    addFolder(db, join(music, 'Aurora Lane'), first);
    addFolder(db, join(music, 'Compilations'), second);
    await new Scanner(db).start(false, first);
    await new Scanner(db).start(false, second);

    expect(titles(first)).toEqual(['Lantern Song', 'Midnight Harbor']);
    expect(titles(second)).toEqual(['Chrome Sunset', 'Velvet Circuit']);
    expect(searchCounts(db, { profile: second })).toEqual({ songs: 2, albums: 1 });
    expect(tagValues(db, 'genre', '', 10, 'name', 'asc', { profile: second })).toEqual([{ value: 'Synthwave', count: 2 }]);
    expect(listFolderChildren(db, undefined, null, second).map((f) => [f.name, f.songs])).toEqual([['Compilations', 2]]);
    expect(listFolders(db, first).map((f) => f.path)).toEqual([join(music, 'Aurora Lane')]);
  });

  it('a scan only goes through the profile signing in, not the others', async () => {
    addFolder(db, join(music, 'Aurora Lane'), first);
    addFolder(db, join(music, 'Compilations'), second);
    const status = await new Scanner(db).start(false, first);
    expect(status.added).toBe(2);
    expect(titles(second)).toEqual([]);
  });

  it('shares nested folders: the deepest library folder has the songs, and both profiles see them', async () => {
    addFolder(db, music, first);
    await new Scanner(db).start(false, first);
    expect(songFolder('Velvet Circuit').path).toBe(music);

    // The second profile adds a folder inside the first one's: its songs move to it at the next scan, without being
    // read again, and can be found by their new path.
    addFolder(db, join(music, 'Compilations'), second);
    const status = await new Scanner(db).start(false, second);
    expect(status).toMatchObject({ added: 0, updated: 0, unchanged: 2 });
    expect(songFolder('Velvet Circuit').path).toBe(join(music, 'Compilations'));
    expect(db.prepare("SELECT rel_path FROM tracks WHERE title = 'Velvet Circuit'").get()).toEqual({
      rel_path: join('Synthwave Nights Vol. 2', '01_velvet_circuit.mp3'),
    });
    expect(titles(second, 'synthwave nights')).toEqual(['Chrome Sunset', 'Velvet Circuit']);

    expect(titles(first)).toHaveLength(6);
    expect(titles(second)).toEqual(['Chrome Sunset', 'Velvet Circuit']);
    // A scan of the outer folder leaves the inner one to its own scan, and keeps its songs.
    const again = await new Scanner(db).start(false, first);
    expect(again).toMatchObject({ added: 0, removed: 0, unchanged: 6 });
    expect(songFolder('Velvet Circuit').path).toBe(join(music, 'Compilations'));
    // Each profile's folder tree starts at its own library folders.
    expect(listFolderChildren(db, undefined, null, first).map((f) => [f.name, f.songs])).toEqual([['music', 6]]);
    expect(listFolders(db, first).map((f) => f.track_count)).toEqual([6]);
  });

  it('counts an album only with the songs the profile sees', async () => {
    addFolder(db, music, first);
    // The second profile's folder has another song of the same album.
    const extra = join(dir, 'extra');
    writeSong(extra, {
      file: 'Lantern Song (demo).mp3',
      tags: { title: 'Lantern Song (demo)', artist: 'Aurora Lane', performerInfo: 'Aurora Lane', album: 'Live at the Pier' },
    });
    addFolder(db, extra, second);
    await new Scanner(db).start(false, first);
    await new Scanner(db).start(false, second);
    const pier = (profile: number) => search(db, { q: 'pier', types: ['album'], profile }).albums!.items[0];
    expect(pier(first).track_count).toBe(2);
    expect(pier(second).track_count).toBe(1);
    expect(getAlbum(db, pier(first).id, first)!.tracks).toHaveLength(2);
    expect(getAlbum(db, pier(first).id, second)!).toMatchObject({ track_count: 1, tracks: [{ title: 'Lantern Song (demo)' }] });
  });

  it('removing a folder another profile still has hides it for this profile only', async () => {
    addFolder(db, join(music, 'Compilations'), first);
    const shared = addFolder(db, join(music, 'Compilations'), second);
    await new Scanner(db).start(false, first);
    expect(removeFolder(db, shared.id, second)).toBe(true);
    expect(removeFolder(db, shared.id, second)).toBe(false);
    expect(titles(second)).toEqual([]);
    expect(titles(first)).toEqual(['Chrome Sunset', 'Velvet Circuit']);
    expect(db.prepare('SELECT removed_at FROM folders WHERE id = ?').get(shared.id)).toEqual({ removed_at: null });
  });

  it('removing a nested folder moves its songs to the folder around it, keeping playlist entries', async () => {
    addFolder(db, music, first);
    const inner = addFolder(db, join(music, 'Compilations'), second);
    await new Scanner(db).start(false, first);
    const list = createPlaylist(db, 'Synth', first);
    const velvet = (db.prepare("SELECT id FROM tracks WHERE title = 'Velvet Circuit'").get() as { id: number }).id;
    addToPlaylist(db, list.id, [velvet], first);

    removeFolder(db, inner.id, second);
    expect(titles(second)).toEqual([]);
    expect(titles(first)).toHaveLength(6); // still seen while they move
    await new FolderRemoval(db, () => false, 1).start();
    expect(songFolder('Velvet Circuit').path).toBe(music);
    expect(db.prepare("SELECT rel_path FROM tracks WHERE title = 'Velvet Circuit'").get()).toEqual({
      rel_path: join('Compilations', 'Synthwave Nights Vol. 2', '01_velvet_circuit.mp3'),
    });
    expect(db.prepare('SELECT count(*) AS n FROM folders').get()).toEqual({ n: 1 });
    expect(getPlaylist(db, list.id, first)!.items.map((i) => i.title)).toEqual(['Velvet Circuit']);
    expect(titles(first, 'compilations')).toEqual(['Chrome Sunset', 'Velvet Circuit']);
  });

  it('removing an outer folder keeps the songs of another profile\'s folder inside it', async () => {
    const outer = addFolder(db, music, first);
    addFolder(db, join(music, 'Compilations'), second);
    await new Scanner(db).start(false, first);
    removeFolder(db, outer.id, first);
    await new FolderRemoval(db).start();
    expect(db.prepare('SELECT count(*) AS n FROM tracks').get()).toEqual({ n: 2 });
    expect(titles(second)).toEqual(['Chrome Sunset', 'Velvet Circuit']);
    const totals = db.prepare('SELECT key, track_count FROM tag_keys ORDER BY key').all();
    rebuildAggregates(db);
    expect(totals).toEqual(db.prepare('SELECT key, track_count FROM tag_keys ORDER BY key').all());
  });

  it('keeps settings, filters and playlists apart', () => {
    setProfileSetting(db, second, 'ui', { accent: 'green' });
    expect(getUiSettings(db, second).accent).toBe('green');
    expect(getUiSettings(db, first).accent).toBe('blue');
    setProfileSetting(db, second, 'filterKeys', ['genre']);
    expect(getFilterKeys(db, second)).toEqual(['genre']);
    expect(getFilterKeys(db, first)).not.toEqual(['genre']);

    const mine = createPlaylist(db, 'Mine', first);
    createPlaylist(db, 'Theirs', second);
    expect(listPlaylists(db, first).map((p) => p.name)).toEqual(['Mine']);
    expect(getPlaylist(db, mine.id, second)).toBeNull();
    expect(addToPlaylist(db, mine.id, [1], second)).toBe(0);
  });
});

describe('profiles in the API', () => {
  it('signs in the only profile without a password automatically, and refuses requests when there is no such profile', async () => {
    db.prepare('DELETE FROM profiles WHERE id = ?').run(second);
    addFolder(db, music, first);
    await new Scanner(db).start(false, first);
    const { app } = createApp({ db });
    try {
      expect(automaticProfile(db)).toBe(first);
      expect((await app.inject({ method: 'POST', url: '/api/search/counts', payload: {} })).json()).toEqual({ songs: 6, albums: 3 });
      // The profile comes from the session, never from the request body.
      const other = createProfile(db, 'Other').id;
      const res = await app.inject({ method: 'POST', url: '/api/search/counts', payload: { profile: first } });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ code: 'NO_PROFILE' });
      db.prepare('DELETE FROM profiles WHERE id = ?').run(other);
    } finally {
      await app.close();
    }
  });
});
