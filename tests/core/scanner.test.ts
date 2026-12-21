import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, statSync, unlinkSync, utimesSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  hasStatistics, openDatabase, refreshStatistics, statisticsEstimated, statisticsVersion, type DB,
} from '../../src/core/db.js';
import { addFolder, rebuildAggregates } from '../../src/core/library.js';
import { Scanner } from '../../src/core/scanner.js';
import { writeSampleLibrary, writeSong } from '../helpers/fixtures.js';

// Files whose read fails as if the disk or cloud storage didn't answer. (Removing read permission doesn't work for
// this on Windows, so the failure is simulated.)
const failingReads = new Set<string>();
vi.mock('../../src/core/metadata.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/core/metadata.js')>();
  return {
    ...original,
    readMetadata: async (path: string) => {
      if (failingReads.has(path)) throw Object.assign(new Error('read timed out'), { code: 'ETIMEDOUT' });
      return original.readMetadata(path);
    },
  };
});

let dir: string;
let db: DB;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mla-scan-'));
  writeSampleLibrary(join(dir, 'music'));
  db = openDatabase(':memory:');
  addFolder(db, join(dir, 'music'));
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const tagsOf = (title: string) =>
  db.prepare('SELECT key, value FROM tags WHERE track_id = (SELECT id FROM tracks WHERE title = ?) ORDER BY key').all(title) as {
    key: string;
    value: string;
  }[];

describe('Scanner', () => {
  it('indexes every file, including untagged ones', async () => {
    const status = await new Scanner(db).start();
    expect(status.errors).toEqual([]);
    expect(status.added).toBe(6);
    const untagged = db.prepare("SELECT title, filename FROM tracks WHERE filename LIKE 'untagged%'").get() as { title: string | null };
    expect(untagged.title).toBeNull();
  });

  it('gathers statistics for query plans after a scan, and again only when many songs changed', async () => {
    expect(hasStatistics(db)).toBe(false);
    await new Scanner(db).start();
    expect(hasStatistics(db)).toBe(true);
    db.exec("UPDATE sqlite_stat1 SET stat = 'marker' WHERE idx = 'tags_track'");
    await new Scanner(db).start(); // nothing changed: the statistics are kept
    expect(db.prepare("SELECT stat FROM sqlite_stat1 WHERE idx = 'tags_track'").get()).toEqual({ stat: 'marker' });
  });

  it('gives a small database without statistics its statistics when it is opened', async () => {
    const file = join(dir, 'old.db');
    const old = openDatabase(file);
    addFolder(old, join(dir, 'music'));
    await new Scanner(old).start();
    old.exec('DROP TABLE sqlite_stat1'); // as in databases from earlier versions
    old.close();
    const reopened = openDatabase(file);
    expect(hasStatistics(reopened)).toBe(true);
    reopened.close();
  });

  it('gives a large database without statistics estimated ones when it is opened, until the next scan', async () => {
    const file = join(dir, 'large.db');
    const large = openDatabase(file);
    addFolder(large, join(dir, 'music'));
    await new Scanner(large).start();
    large.exec('DROP TABLE sqlite_stat1');
    const version = statisticsVersion(large);
    refreshStatistics(large, 1); // as when opening a library over the limit for a full ANALYZE
    expect(statisticsEstimated(large)).toBe(true);
    expect(statisticsVersion(large)).toBe(version + 1);
    const { songs, rows, keys } = large.prepare(
      'SELECT (SELECT count(*) FROM tracks) AS songs, sum(track_count) AS rows, count(*) AS keys FROM tag_keys',
    ).get() as { songs: number; rows: number; keys: number };
    expect(large.prepare("SELECT idx, stat FROM sqlite_stat1 WHERE tbl = 'tags' ORDER BY idx").all()).toEqual([
      { idx: 'tags_key_num', stat: expect.stringMatching(/^\d+ \d+ 10 1$/) },
      { idx: 'tags_key_text', stat: `${rows} ${Math.round(rows / keys)} 10 1` },
      { idx: 'tags_key_value', stat: `${rows} ${Math.round(rows / keys)} 10 1` },
      { idx: 'tags_track', stat: `${rows} ${Math.round(rows / songs)}` },
    ]);
    await new Scanner(large).start(); // nothing changed, but the estimates are replaced with full statistics
    expect(statisticsEstimated(large)).toBe(false);
    expect((large.prepare("SELECT count(*) AS n FROM sqlite_stat1 WHERE tbl = 'tracks'").get() as { n: number }).n).toBeGreaterThan(0);
    expect(statisticsVersion(large)).toBe(version + 2);
    large.close();
  });

  it('stores common and custom (TXXX) tags', async () => {
    await new Scanner(db).start();
    const tags = tagsOf('Velvet Circuit');
    expect(tags).toEqual(
      expect.arrayContaining([
        { key: 'artist', value: 'Neon Fields' },
        { key: 'albumartist', value: 'Various Artists' },
        { key: 'genre', value: 'Synthwave' },
        { key: 'bpm', value: '118' },
        { key: 'comment', value: 'great for driving' },
        { key: 'mood', value: 'energetic' },
        { key: 'TXXX:SOURCE', value: 'vinyl rip' },
      ]),
    );
    const harbor = tagsOf('Midnight Harbor');
    expect(harbor).toEqual(
      expect.arrayContaining([
        { key: 'composer', value: 'J. Okafor' },
        { key: 'key', value: 'Am' },
        { key: 'label', value: 'Harbor Records' },
      ]),
    );
    expect(tagsOf('Canción del Río')).toEqual(expect.arrayContaining([{ key: 'lyrics', value: 'El río canta bajo la luna' }]));
  });

  it('groups tracks into albums by album artist + album', async () => {
    await new Scanner(db).start();
    const albums = db.prepare('SELECT name, artist, track_count FROM albums ORDER BY name').all();
    expect(albums).toEqual([
      { name: 'Live at the Pier', artist: 'Aurora Lane', track_count: 2 },
      { name: 'Raíces', artist: 'Marisol Vega', track_count: 1 },
      { name: 'Synthwave Nights Vol. 2', artist: 'Various Artists', track_count: 2 },
    ]);
  });

  it('is incremental: unchanged files are not re-read, changed/new/deleted files are handled', async () => {
    const scanner = new Scanner(db);
    await scanner.start();
    const music = join(dir, 'music');

    let status = await scanner.start();
    expect(status).toMatchObject({ added: 0, updated: 0, unchanged: 6, removed: 0 });

    writeSong(music, { file: 'New/new_song.mp3', tags: { title: 'Brand New', artist: 'Someone' } });
    const changed = join(music, 'Unsorted/untagged_track_42.mp3');
    writeSong(music, { file: 'Unsorted/untagged_track_42.mp3', tags: { title: 'Now Tagged' } });
    utimesSync(changed, new Date(), new Date(Date.now() + 5000));
    unlinkSync(join(music, 'Marisol Vega/Raíces/07 Canción del Río.mp3'));

    status = await scanner.start();
    expect(status).toMatchObject({ added: 1, updated: 1, unchanged: 4, removed: 1 });
    expect(db.prepare("SELECT count(*) AS n FROM albums WHERE name = 'Raíces'").get()).toEqual({ n: 0 });

    // A full rescan re-reads every file but only counts the ones whose tags really changed.
    status = await scanner.start(true);
    expect(status).toMatchObject({ added: 0, updated: 0, unchanged: 6, removed: 0 });
  });

  it('keeps album and tag totals right on an incremental scan, without recalculating everything', async () => {
    const totals = () => ({
      albums: db.prepare('SELECT id, name, year, track_count, cover_track_id FROM albums ORDER BY id').all(),
      tagKeys: db.prepare('SELECT key, track_count, numeric FROM tag_keys ORDER BY key').all(),
    });
    const scanner = new Scanner(db);
    await scanner.start();
    const music = join(dir, 'music');
    writeSong(music, { file: 'New/new_song.mp3', tags: { title: 'Brand New', artist: 'Someone', album: 'Fresh', bpm: '128' } });
    const changed = join(music, 'Unsorted/untagged_track_42.mp3');
    writeSong(music, { file: 'Unsorted/untagged_track_42.mp3', tags: { title: 'Now Tagged', album: 'Raíces', artist: 'Marisol Vega' } });
    utimesSync(changed, new Date(), new Date(Date.now() + 5000));
    unlinkSync(join(music, 'Compilations/Synthwave Nights Vol. 2/02_chrome_sunset.mp3'));
    // Not recalculated by an incremental scan (a full one would repair it): only what the scan changed is added.
    const { track_count: titles } = db.prepare("SELECT track_count FROM tag_keys WHERE key = 'title'").get() as { track_count: number };
    db.exec("UPDATE tag_keys SET track_count = track_count + 1000 WHERE key = 'title'");
    await scanner.start();
    const incremental = totals();
    expect(incremental.tagKeys).toContainEqual(expect.objectContaining({ key: 'title', track_count: titles + 1000 + 2 - 1 }));
    db.exec("UPDATE tag_keys SET track_count = track_count - 1000 WHERE key = 'title'");
    const afterRepair = totals();
    rebuildAggregates(db);
    expect(afterRepair).toEqual(totals());
  });

  it('full rescan finds tag changes that kept the file date and size', async () => {
    const scanner = new Scanner(db);
    await scanner.start();
    const file = join(dir, 'music', 'Unsorted/untagged_track_42.mp3');
    writeSong(join(dir, 'music'), { file: 'Unsorted/untagged_track_42.mp3', tags: { title: 'Now Tagged' } });
    // As if the tagger had kept the file's date and size: the library already has the new ones.
    const now = statSync(file);
    db.prepare('UPDATE tracks SET size = ?, mtime = ? WHERE path = ?').run(now.size, Math.floor(now.mtimeMs), file);

    expect(await scanner.start()).toMatchObject({ updated: 0, unchanged: 6 });
    expect(await scanner.start(true)).toMatchObject({ updated: 1, unchanged: 5 });
    expect(db.prepare('SELECT title FROM tracks WHERE path = ?').get(file)).toEqual({ title: 'Now Tagged' });
  });

  it("keeps a song's tags when its file can't be read during a scan (e.g. cloud storage not answering)", async () => {
    const scanner = new Scanner(db);
    await scanner.start();
    const file = join(dir, 'music', 'Compilations/Synthwave Nights Vol. 2/01_velvet_circuit.mp3');
    const tagsBefore = tagsOf('Velvet Circuit');
    failingReads.add(file);
    try {
      const status = await scanner.start(true);
      expect(status.errors.map((e) => e.code)).toEqual(['READ_FAILED']);
      expect(status).toMatchObject({ updated: 0, removed: 0 });
    } finally {
      failingReads.clear();
    }
    expect(db.prepare('SELECT title, album, error FROM tracks WHERE path = ?').get(file)).toEqual({
      title: 'Velvet Circuit',
      album: 'Synthwave Nights Vol. 2',
      error: null,
    });
    expect(tagsOf('Velvet Circuit')).toEqual(tagsBefore);
    expect(db.prepare("SELECT track_count FROM albums WHERE name = 'Synthwave Nights Vol. 2'").get()).toEqual({ track_count: 2 });
  });

  it('keeps tracks of a missing folder (e.g. unplugged drive) instead of deleting them', async () => {
    const scanner = new Scanner(db);
    await scanner.start();
    renameSync(join(dir, 'music'), join(dir, 'music-away'));
    const status = await scanner.start();
    expect(status.removed).toBe(0);
    expect(status.errors[0].code).toBe('FOLDER_MISSING');
    expect(db.prepare('SELECT count(*) AS n FROM tracks').get()).toEqual({ n: 6 });
  });

  it('records unreadable files as errors without aborting the scan', async () => {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(dir, 'music', 'broken.mp3'), 'not really an mp3');
    const status = await new Scanner(db).start();
    expect(status.added).toBe(7); // the broken file is still listed (findable by name)
    expect(status.state).toBe('idle');
  });
});
