import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { getSetting, openDatabase, setSetting, type DB } from '../../src/core/db.js';
import { listPlaylists } from '../../src/core/playlists.js';
import { automaticProfile, getProfileSetting, listProfiles, setProfileSetting } from '../../src/core/profiles.js';
import { getUiSettings } from '../../src/core/routes/settings.js';
import { findFolders, listFolderChildren } from '../../src/core/folders.js';
import { FolderRemoval } from '../../src/core/folder-removal.js';
import { addFolder, listFolders, removeFolder } from '../../src/core/library.js';
import { Scanner } from '../../src/core/scanner.js';
import { getFilterKeys, search, songsInScope, type SearchScope, type TagFilter } from '../../src/core/search.js';
import { writeSampleLibrary, writeSong } from '../helpers/fixtures.js';

let dir: string;
let music: string;
let db: DB;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'mla-folders-'));
  music = join(dir, 'music');
  writeSampleLibrary(music);
  // One song directly in the library folder and one directly in an artist folder that also has album folders.
  writeSong(music, { file: 'loose.mp3', tags: { title: 'Loose' } });
  writeSong(music, { file: 'Aurora Lane/demo.mp3', tags: { title: 'Demo' } });
  db = openDatabase(':memory:');
  addFolder(db, music);
  await new Scanner(db).start();
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const p = (...parts: string[]) => join(music, ...parts);
const titles = (filter: TagFilter) =>
  search(db, { filters: [filter], types: ['song'], sort: 'title', limit: 100 })
    .songs!.items.map((s) => s.title ?? s.filename)
    .sort();
const counts = (nodes: { name: string; songs: number; own: number; hasChildren: boolean }[]) =>
  nodes.map(({ name, songs, own, hasChildren }) => ({ name, songs, own, hasChildren }));

describe('folder tree', () => {
  it('lists the library folders, then the folders inside each one, with song counts', () => {
    const roots = listFolderChildren(db);
    expect(roots.map((r) => [r.path, r.name, r.songs, r.own])).toEqual([[music, 'music', 8, 1]]);

    expect(counts(listFolderChildren(db, music))).toEqual([
      { name: 'Aurora Lane', songs: 3, own: 1, hasChildren: true },
      { name: 'Compilations', songs: 2, own: 0, hasChildren: true },
      { name: 'Marisol Vega', songs: 1, own: 0, hasChildren: true },
      { name: 'Unsorted', songs: 1, own: 1, hasChildren: false },
    ]);
    expect(counts(listFolderChildren(db, p('Aurora Lane')))).toEqual([
      { name: 'Live at the Pier', songs: 2, own: 2, hasChildren: false },
    ]);
    // A trailing separator is ignored; a folder outside the library has no children.
    expect(listFolderChildren(db, p('Compilations') + sep)).toHaveLength(1);
    expect(listFolderChildren(db, join(dir, 'elsewhere'))).toEqual([]);
  });

  it('finds folders by name at any depth, ignoring case and accents', () => {
    expect(findFolders(db, 'RAICES').map((f) => [f.rel, f.songs])).toEqual([[join('Marisol Vega', 'Raíces'), 1]]);
    // A folder that only holds other folders is found too.
    expect(findFolders(db, 'compil').map((f) => [f.name, f.songs, f.own])).toEqual([['Compilations', 2, 0]]);
    expect(findFolders(db, 'zzz')).toEqual([]);
    expect(findFolders(db, '  ')).toEqual([]);
  });

  it('counts only the songs of a search, leaving out its own selection (FR-19)', () => {
    const synthwave = { filters: [{ key: 'genre', values: ['Synthwave'] }] };
    const within = (scope: SearchScope) => songsInScope(db, scope, '@folder');
    expect(listFolderChildren(db, undefined, within(synthwave)).map((r) => [r.name, r.songs, r.own])).toEqual([['music', 2, 0]]);
    // Every folder is still listed, so the tree keeps its shape; the counts follow the search.
    expect(counts(listFolderChildren(db, music, within({ q: 'aurora' })))).toEqual([
      { name: 'Aurora Lane', songs: 3, own: 1, hasChildren: true },
      { name: 'Compilations', songs: 0, own: 0, hasChildren: true },
      { name: 'Marisol Vega', songs: 0, own: 0, hasChildren: true },
      { name: 'Unsorted', songs: 0, own: 0, hasChildren: false },
    ]);
    expect(counts(listFolderChildren(db, p('Compilations'), within(synthwave)))).toEqual([
      { name: 'Synthwave Nights Vol. 2', songs: 2, own: 2, hasChildren: false },
    ]);
    // The Folder filter's own selection doesn't narrow its counts; other filters and the text do.
    const withFolder = { q: 'aurora', filters: [{ key: '@folder', values: [p('Marisol Vega')] }] };
    expect(listFolderChildren(db, music, within(withFolder)).find((f) => f.name === 'Aurora Lane')?.songs).toBe(3);
    expect(findFolders(db, 'live', 100, within({ q: 'lantern' })).map((f) => [f.name, f.songs, f.own])).toEqual([
      ['Live at the Pier', 1, 1],
    ]);
    expect(findFolders(db, 'compil', 100, within({ q: 'aurora' })).map((f) => [f.name, f.songs])).toEqual([['Compilations', 0]]);
    expect(within({ filters: [{ key: '@folder', values: [music] }] })).toBeNull();
  });

  it('keeps the counts up to date when songs are added, removed, moved or a library folder is removed', async () => {
    unlinkSync(p('Unsorted', 'untagged_track_42.mp3'));
    writeSong(music, { file: 'Unsorted/new one.mp3', tags: { title: 'New one' } });
    writeSong(music, { file: 'Unsorted/new two.mp3', tags: { title: 'New two' } });
    await new Scanner(db).start();
    expect(listFolderChildren(db, music).find((f) => f.name === 'Unsorted')?.own).toBe(2);

    // A move inside the app (the rename feature updates the path in place).
    const id = (db.prepare("SELECT id FROM tracks WHERE title = 'Loose'").get() as { id: number }).id;
    db.prepare('UPDATE tracks SET path = ?, rel_path = ?, filename = ? WHERE id = ?').run(
      p('Unsorted', 'loose.mp3'),
      join('Unsorted', 'loose.mp3'),
      'loose.mp3',
      id,
    );
    expect(listFolderChildren(db)[0].own).toBe(0);
    expect(listFolderChildren(db, music).find((f) => f.name === 'Unsorted')?.own).toBe(3);

    removeFolder(db, (db.prepare('SELECT id FROM folders').get() as { id: number }).id);
    expect(listFolderChildren(db)).toEqual([]);
    await new FolderRemoval(db).start();
    expect(db.prepare('SELECT count(*) AS n FROM dirs').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT (SELECT count(*) FROM albums) + (SELECT count(*) FROM tag_keys) AS n').get()).toEqual({ n: 0 });
  });
});

describe('folder filter in search', () => {
  it('matches songs in a folder and its subfolders, or only its own songs', () => {
    expect(titles({ key: '@folder', values: [p('Aurora Lane')] })).toEqual(['Demo', 'Lantern Song', 'Midnight Harbor']);
    expect(titles({ key: '@folder', values: [p('Aurora Lane')], subfolders: false })).toEqual(['Demo']);
    expect(titles({ key: '@folder', values: [music], subfolders: false })).toEqual(['Loose']);
  });

  it('matches any of several folders, and combines with other filters', () => {
    expect(titles({ key: '@folder', values: [p('Marisol Vega'), p('Unsorted')] })).toEqual(['Canción del Río', 'untagged_track_42.mp3']);
    const res = search(db, {
      filters: [
        { key: '@folder', values: [music] },
        { key: 'genre', values: ['Synthwave'] },
      ],
      types: ['song', 'album'],
    });
    expect(res.songs?.total).toBe(2);
    expect(res.albums?.items.map((a) => a.name)).toEqual(['Synthwave Nights Vol. 2']);
  });

  it('does not match a folder whose name only starts the same way', () => {
    writeSong(music, { file: 'Aurora Lane Tribute/cover.mp3', tags: { title: 'Cover' } });
    return new Scanner(db).start().then(() => {
      expect(titles({ key: '@folder', values: [p('Aurora Lane')] })).not.toContain('Cover');
      expect(titles({ key: '@folder', values: [p('Aurora Lane Tribute')] })).toEqual(['Cover']);
    });
  });

  it('leaves out folders, also inside an included one, with or without their subfolders (FR-90)', () => {
    const loose = ['Canción del Río', 'Loose', 'untagged_track_42.mp3'];
    expect(titles({ key: '@folder', exclude: [p('Aurora Lane'), p('Compilations')] })).toEqual(loose);
    expect(titles({ key: '@folder', values: [p('Aurora Lane')], exclude: [p('Aurora Lane', 'Live at the Pier')] })).toEqual(['Demo']);
    expect(titles({ key: '@folder', exclude: [p('Aurora Lane')], subfolders: false })).not.toContain('Demo');
    expect(titles({ key: '@folder', exclude: [p('Aurora Lane')], subfolders: false })).toHaveLength(7);
    // The counts of the tree follow the other filters' exclusions, not the Folder filter's own.
    const scope = { filters: [{ key: '@folder', exclude: [p('Aurora Lane')] }, { key: 'genre', exclude: ['Synthwave'] }] };
    expect(listFolderChildren(db, music, songsInScope(db, scope, '@folder')).map((f) => [f.name, f.songs])).toEqual([
      ['Aurora Lane', 3], ['Compilations', 0], ['Marisol Vega', 1], ['Unsorted', 1],
    ]);
  });

  it('ignores an empty folder filter', () => {
    expect(titles({ key: '@folder', values: [] })).toHaveLength(8);
  });
});

describe('upgrading an existing library', () => {
  it('fills the folder table, adds the folder filter, dates the songs and gives everything to a first profile', () => {
    const file = join(dir, 'lib.db');
    let old = openDatabase(file);
    addFolder(old, music);
    old.prepare('INSERT INTO tracks(folder_id, path, rel_path, filename, size, mtime, scan_id) VALUES (1, ?, ?, ?, 1, 1, 1)').run(
      p('A', 'x.mp3'),
      join('A', 'x.mp3'),
      'x.mp3',
    );
    // Turn it back into a version 2 database, as left by the previous release.
    old.exec(`
      DROP TRIGGER dirs_track_insert; DROP TRIGGER dirs_track_delete; DROP TRIGGER dirs_track_move;
      DROP TABLE dirs; DROP INDEX tracks_dir; ALTER TABLE tracks DROP COLUMN dir; ALTER TABLE tracks DROP COLUMN added_at;
      ALTER TABLE tracks DROP COLUMN locked;
      ALTER TABLE folders DROP COLUMN removed_at;
      UPDATE folders SET added_at = '2026-01-02 03:04:05';
      PRAGMA foreign_keys = OFF; PRAGMA legacy_alter_table = ON;
      DROP INDEX playlists_profile; ALTER TABLE playlists RENAME TO playlists_v6;
      CREATE TABLE playlists (id INTEGER PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')));
      DROP TABLE playlists_v6; DROP TABLE profile_settings; DROP TABLE profile_folders; DROP TABLE profiles;
      PRAGMA foreign_keys = ON; PRAGMA legacy_alter_table = OFF;
      INSERT INTO playlists(name) VALUES ('Road trip');
      PRAGMA user_version = 2;
    `);
    setSetting(old, 'filterKeys', ['genre', 'year']);
    setSetting(old, 'ui', { accent: 'green', autoUpdate: false });
    old.close();

    old = openDatabase(file);
    // Version 3 adds the Folder filter to the filters picked before, version 7 the "In an album" filter (BL-32).
    expect(getFilterKeys(old)).toEqual(['@folder', '@inalbum', 'genre', 'year']);
    expect(listFolderChildren(old, music).map((f) => [f.name, f.songs])).toEqual([['A', 1]]);
    // Version 4: songs already in the library count as added when their folder was added.
    expect(old.prepare('SELECT added_at FROM tracks').get()).toEqual({ added_at: Date.UTC(2026, 0, 2, 3, 4, 5) / 1000 });
    // Version 5: folders can be marked as being removed (BL-31); none is.
    expect(old.prepare('SELECT removed_at FROM folders').get()).toEqual({ removed_at: null });
    // Version 6 (BL-18): an admin profile, and a first working profile without a password that gets the folders, the
    // settings (but automatic updates, which belong to the computer) and the playlists. It is signed in automatically.
    const profiles = listProfiles(old);
    expect(profiles.map((pr) => [pr.kind, pr.name, pr.hasPassword, pr.active])).toEqual([
      ['admin', null, false, true],
      ['working', null, false, true],
    ]);
    const working = profiles[1].id;
    expect(automaticProfile(old)).toBe(working);
    expect(listFolders(old, working).map((f) => [f.path, f.track_count])).toEqual([[music, 1]]);
    expect(getUiSettings(old, working)).toMatchObject({ accent: 'green', autoUpdate: false });
    expect(getProfileSetting(old, working, 'ui', {})).toEqual({ accent: 'green' });
    expect(getSetting(old, 'ui', null)).toBeNull();
    expect(getSetting(old, 'filterKeys', null)).toBeNull();
    expect(listPlaylists(old, working).map((pl) => pl.name)).toEqual(['Road trip']);
    // Version 7 adds its filter once: taken out by the user, it stays out. Without the Folder filter it comes first.
    const reopened = (version: number, keys: string[]) => {
      setProfileSetting(old, working, 'filterKeys', keys);
      if (version < 9) old.exec('ALTER TABLE tracks DROP COLUMN locked');
      old.exec(`PRAGMA user_version = ${version}`);
      old.close();
      old = openDatabase(file);
      return getFilterKeys(old);
    };
    expect(reopened(7, ['genre'])).toEqual(['genre']);
    expect(reopened(6, ['genre'])).toEqual(['@inalbum', 'genre']);
    // Version 8: every song is read again by the next scan, for the custom tags earlier versions left out.
    old.exec('UPDATE tracks SET mtime = 5');
    reopened(8, ['genre']);
    expect(old.prepare('SELECT mtime FROM tracks').get()).toEqual({ mtime: 5 });
    reopened(7, ['genre']);
    // Version 9: no song is locked until a scan finds a lock in its file (BL-10).
    expect(old.prepare('SELECT mtime, locked FROM tracks').get()).toEqual({ mtime: -1, locked: 0 });
    old.close();
  });
});
