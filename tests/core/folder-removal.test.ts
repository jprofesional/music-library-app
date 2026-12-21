// Removing a library folder (BL-31): its songs are hidden at once, then deleted in the background a chunk at a time,
// with the same album and tag totals as a full recalculation once they are gone.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, statisticsVersion, type DB } from '../../src/core/db.js';
import { FolderRemoval } from '../../src/core/folder-removal.js';
import { listFolderChildren } from '../../src/core/folders.js';
import {
  addFolder, deleteRemovedFolderSongs, listFolders, rebuildAggregates, removeFolder, removedFolders,
} from '../../src/core/library.js';
import { addToPlaylist, createPlaylist, getPlaylist, listPlaylists } from '../../src/core/playlists.js';
import { Scanner } from '../../src/core/scanner.js';
import { blankCount, getAlbum, search, searchCounts, searchTrackIds, tagValues } from '../../src/core/search.js';
import { writeSampleLibrary, writeSong } from '../helpers/fixtures.js';

let dir: string;
let db: DB;
let removed: number;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'mla-removal-'));
  writeSampleLibrary(join(dir, 'a'));
  // The second folder shares an album with the first, so that album must be recounted, not deleted.
  writeSong(join(dir, 'b'), {
    file: 'Lantern Song (demo).mp3',
    tags: { title: 'Lantern Song (demo)', artist: 'Aurora Lane', performerInfo: 'Aurora Lane', album: 'Live at the Pier', year: '2018' },
  });
  writeSong(join(dir, 'b'), { file: 'Other.mp3', tags: { title: 'Other', artist: 'Someone', genre: 'Jazz', bpm: '100' } });
  db = openDatabase(':memory:');
  removed = addFolder(db, join(dir, 'a')).id;
  addFolder(db, join(dir, 'b'));
  await new Scanner(db).start();
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const titles = () =>
  search(db, { types: ['song'], sort: 'title', limit: 100 })
    .songs!.items.map((s) => s.title ?? s.filename)
    .sort();
const totals = () => ({
  albums: db.prepare('SELECT id, name, year, track_count, cover_track_id FROM albums ORDER BY id').all(),
  tagKeys: db.prepare('SELECT key, track_count, numeric FROM tag_keys ORDER BY key').all(),
});

describe('removing a library folder', () => {
  it('hides its songs everywhere at once', () => {
    const pier = search(db, { q: 'pier', types: ['album'] }).albums!.items[0].id;
    const list = createPlaylist(db, 'Mix');
    addToPlaylist(db, list.id, searchTrackIds(db, {}, 100).ids);
    expect(titles()).toHaveLength(8);

    expect(removeFolder(db, removed)).toBe(true);
    expect(titles()).toEqual(['Lantern Song (demo)', 'Other']);
    expect(searchCounts(db, { types: ['song', 'album'] })).toEqual({ songs: 2, albums: 1 });
    expect(search(db, { q: 'harbor', types: ['song'] }).songs!.items).toEqual([]);
    expect(searchTrackIds(db, {}, 100).total).toBe(2);
    // Sorting the whole library by a tag (its own fast path), with and without a value for that tag.
    const byBpm = search(db, { types: ['song'], songSort: { key: 'tag:bpm', dir: 'asc' }, limit: 100 }).songs!;
    expect(byBpm.items.map((s) => s.title)).toEqual(['Other', 'Lantern Song (demo)']);
    // Filter values and blanks, with and without a search.
    expect(tagValues(db, 'genre')).toEqual([{ value: 'Jazz', count: 1 }]);
    expect(tagValues(db, 'genre', '', 100, 'count', 'desc', { q: 'other' })).toEqual([{ value: 'Jazz', count: 1 }]);
    expect(blankCount(db, 'genre')).toBe(1);
    // The folder list, the folder filter's tree, an album shared with another folder, playlists.
    expect(listFolders(db).map((f) => f.path)).toEqual([join(dir, 'b')]);
    expect(listFolderChildren(db).map((f) => f.path)).toEqual([join(dir, 'b')]);
    expect(getAlbum(db, pier)!.tracks.map((t) => t.title)).toEqual(['Lantern Song (demo)']);
    expect(getPlaylist(db, list.id)!.items).toHaveLength(2);
    expect(listPlaylists(db)[0].track_count).toBe(2);
    expect(removeFolder(db, removed)).toBe(false); // already being removed
  });

  it('deletes its songs a chunk at a time, then the folder, with the same totals as a full recount', async () => {
    removeFolder(db, removed);
    expect(deleteRemovedFolderSongs(db, removed, 3)).toBe(3);
    expect(db.prepare('SELECT count(*) AS n FROM tracks WHERE folder_id = ?').get(removed)).toEqual({ n: 3 });

    const version = statisticsVersion(db);
    await new FolderRemoval(db, () => false, 2).start();
    expect(statisticsVersion(db)).toBe(version + 1); // most of the songs went: new query statistics
    expect(db.prepare('SELECT count(*) AS n FROM tracks WHERE folder_id = ?').get(removed)).toEqual({ n: 0 });
    expect(removedFolders(db)).toEqual([]);
    expect(db.prepare('SELECT count(*) AS n FROM folders').get()).toEqual({ n: 1 });
    expect(db.prepare('SELECT count(*) AS n FROM track_fts').get()).toEqual({ n: 2 });
    expect(db.prepare('SELECT count(*) AS n FROM tags WHERE track_id NOT IN (SELECT id FROM tracks)').get()).toEqual({ n: 0 });
    const incremental = totals();
    rebuildAggregates(db);
    expect(incremental).toEqual(totals());
    expect(incremental.albums).toMatchObject([{ name: 'Live at the Pier', year: 2018, track_count: 1 }]);
  });

  it('keeps the songs not deleted yet when the folder is added back', () => {
    removeFolder(db, removed);
    deleteRemovedFolderSongs(db, removed, 3);
    expect(addFolder(db, join(dir, 'a')).id).toBe(removed);
    expect(titles()).toHaveLength(5);
    expect(deleteRemovedFolderSongs(db, removed, 3)).toBeNull();
  });

  it('waits while a scan runs, and stops when asked', async () => {
    removeFolder(db, removed);
    let scanning = true;
    const removal = new FolderRemoval(db, () => scanning, 2);
    const done = removal.start();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(removal.getStatus()).toMatchObject({ state: 'running', folder: join(dir, 'a'), removed: 0, total: 6 });
    scanning = false;
    await done;
    expect(removal.getStatus().state).toBe('idle');
    expect(removedFolders(db)).toEqual([]);

    // Stopped (the app closes): the rest is deleted at the next start.
    addFolder(db, join(dir, 'a'));
    await new Scanner(db).start();
    removed = listFolders(db).find((f) => f.path === join(dir, 'a'))!.id;
    removeFolder(db, removed);
    const second = new FolderRemoval(db, () => false, 2);
    const running = second.start();
    await second.stop();
    await running;
    expect(removedFolders(db)).toHaveLength(1);
    await new FolderRemoval(db, () => false, 2).start();
    expect(removedFolders(db)).toEqual([]);
  });

  it('is not scanned while being removed', async () => {
    removeFolder(db, removed);
    const status = await new Scanner(db).start();
    expect(status.removed).toBe(0);
    expect(db.prepare('SELECT count(*) AS n FROM tracks WHERE folder_id = ?').get(removed)).toEqual({ n: 6 });
  });
});
