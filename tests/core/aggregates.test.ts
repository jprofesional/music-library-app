// Album and tag-name totals after an edit: only the touched albums and tag names are recalculated (storeRereadTracks),
// and the result must match a full recalculation of the library (rebuildAggregates).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, transaction, type DB } from '../../src/core/db.js';
import { storeRereadTracks, TrackIndexer, type ParsedFile } from '../../src/core/indexer.js';
import { addFolder, rebuildAggregates } from '../../src/core/library.js';
import type { TagValue } from '../../src/core/metadata.js';

let db: DB;
let folderId: number;

const tag = (key: string, value: string, num: number | null = null): TagValue => ({ key, value, num });

function song(n: number, album: string, tags: TagValue[], year: number | null = 2000): ParsedFile {
  const relPath = `${album}/${String(n).padStart(2, '0')}.mp3`;
  return {
    path: `/music/${relPath}`, relPath, folderId, size: 1000 + n, mtime: 1, existingId: null, error: null,
    meta: {
      format: 'MP3', duration: 100, bitrate: 128, title: `Song ${n}`, artist: 'Artist', album, albumArtist: 'Artist',
      trackNo: n, discNo: 1, year, genre: null, locked: false,
      tags: [tag('TITLE', `Song ${n}`), tag('ALBUM', album), tag('ARTIST', 'Artist'), ...tags],
    },
  };
}

/** Saves new tags for an existing song, the way the editor does after writing the file. */
function edit(id: number, file: ParsedFile) {
  const { path } = db.prepare('SELECT path FROM tracks WHERE id = ?').get(id) as { path: string };
  storeRereadTracks(db, [{ ...file, path, existingId: id, scanId: 1 }]);
}

function totals() {
  return {
    albums: db.prepare('SELECT id, name, year, track_count, cover_track_id FROM albums ORDER BY id').all(),
    tagKeys: db.prepare('SELECT key, track_count, numeric FROM tag_keys ORDER BY key').all(),
  };
}

function expectSameAsFullRecalculation() {
  const incremental = totals();
  rebuildAggregates(db);
  expect(incremental).toEqual(totals());
}

beforeEach(() => {
  db = openDatabase(':memory:');
  folderId = addFolder(db, '/music').id;
  const indexer = new TrackIndexer(db);
  transaction(db, () => {
    indexer.write(song(1, 'Alpha', [tag('BPM', '120', 120), tag('MOOD', 'calm')]), 1);
    indexer.write(song(2, 'Alpha', [tag('BPM', '90', 90)]), 1);
    indexer.write(song(3, 'Beta', [tag('BPM', '100', 100), tag('MOOD', 'dark'), tag('MOOD', 'sad')]), 1);
    indexer.write(song(4, 'Beta', [tag('BPM', 'fast')], 1995), 1);
  });
  rebuildAggregates(db);
});

afterEach(() => db.close());

describe('totals after an edit', () => {
  it('match a full recalculation when tags are added, changed and removed', () => {
    edit(1, song(1, 'Alpha', [tag('BPM', '121', 121), tag('LANGUAGE', 'en')])); // MOOD removed, LANGUAGE new
    expectSameAsFullRecalculation();
    edit(3, song(3, 'Beta', [tag('BPM', '100', 100)])); // both MOOD values removed: MOOD disappears
    expectSameAsFullRecalculation();
    expect(totals().tagKeys).not.toContainEqual(expect.objectContaining({ key: 'MOOD' }));
  });

  it('make a tag name numeric again once its only text value is fixed, and text when one is added', () => {
    expect(totals().tagKeys).toContainEqual({ key: 'BPM', track_count: 4, numeric: 0 });
    edit(4, song(4, 'Beta', [tag('BPM', '140', 140)], 1995));
    expectSameAsFullRecalculation();
    expect(totals().tagKeys).toContainEqual({ key: 'BPM', track_count: 4, numeric: 1 });
    edit(2, song(2, 'Alpha', [tag('BPM', 'slow')]));
    expectSameAsFullRecalculation();
    expect(totals().tagKeys).toContainEqual({ key: 'BPM', track_count: 4, numeric: 0 });
  });

  it('move a song to another album, empty the old one and update years and covers', () => {
    edit(4, song(4, 'Gamma', [tag('BPM', 'fast')], 1990)); // new album
    expectSameAsFullRecalculation();
    edit(3, song(3, 'Gamma', [], 1980)); // Beta is now empty and goes away
    expectSameAsFullRecalculation();
    expect(totals().albums.map((a) => (a as { name: string }).name)).toEqual(['Alpha', 'Gamma']);
  });

  it('leave everything as it was when nothing changed', () => {
    const before = totals();
    edit(1, song(1, 'Alpha', [tag('BPM', '120', 120), tag('MOOD', 'calm')]));
    expect(totals()).toEqual(before);
  });
});
