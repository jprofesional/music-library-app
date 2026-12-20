// Benchmark on a large synthetic library (NFR-4, NFR-12). No audio files: songs are written straight into the database
// with the app's own indexer, so the timings cover the database work only. See docs/ARCHITECTURE.md, section 5.
//
// Usage: npx tsx scripts/bench.ts [--tracks 1000000] [--db <file>] [--rounds 2] [--json]
//   --db      database to use. Built when missing and kept afterwards (building 1M songs takes a few minutes), so use a
//             scratch folder, never the app's own database. Default: a file in the system temp folder.
//   --rounds  how many times each operation runs; the last round is reported (warm cache).
//   --json    print the results as JSON instead of a table.
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { analyze, openDatabase, transaction, type DB } from '../src/core/db.js';
import { storeRereadTracks, TrackIndexer, type ParsedFile } from '../src/core/indexer.js';
import { AggregateChanges, addFolder, applyAggregateChangesInChunks, rebuildAggregates } from '../src/core/library.js';
import { blankCount, search, tagValues } from '../src/core/search.js';

const { values: args } = parseArgs({
  options: {
    tracks: { type: 'string', default: '1000000' },
    db: { type: 'string' },
    rounds: { type: 'string', default: '2' },
    json: { type: 'boolean', default: false },
  },
});
const tracks = Number(args.tracks);
const rounds = Math.max(1, Number(args.rounds));
const dbPath = resolve(args.db ?? join(tmpdir(), `mla-bench-${tracks}.db`));

const GENRES = ['Rock', 'Pop', 'Jazz', 'Classical', 'Electronic', 'Folk', 'Blues', 'Metal', 'Soul', 'Reggae', 'Hip-Hop', 'Country'];
const MOODS = ['calm', 'happy', 'sad', 'energetic', 'dark'];
const SONGS_PER_ALBUM = 12;
const ALBUMS_PER_ARTIST = 8;

/** Song number i of the synthetic library: 13 tags, 12 songs per album, 8 albums per artist. */
function syntheticSong(i: number, folderId: number, title = `Song ${i} word${i % 997} love${i % 13}`): ParsedFile {
  const album = Math.floor(i / SONGS_PER_ALBUM);
  const artist = Math.floor(album / ALBUMS_PER_ARTIST);
  const year = 1950 + (album % 75);
  const trackNo = (i % SONGS_PER_ALBUM) + 1;
  const bpm = 60 + (i % 120);
  const tag = (key: string, value: string, num: number | null = null) => ({ key, value, num });
  const tags = [
    tag('TITLE', title), tag('ARTIST', `Artist ${artist}`), tag('ALBUM', `Album ${album}`),
    tag('ALBUMARTIST', `Artist ${artist}`), tag('DATE', String(year), year), tag('GENRE', GENRES[artist % GENRES.length]),
    tag('TRACKNUMBER', String(trackNo), trackNo), tag('DISCNUMBER', '1', 1), tag('COMPOSER', `Composer ${i % 5000}`),
    tag('LABEL', `Label ${artist % 300}`), tag('BPM', String(bpm), bpm), tag('MOOD', MOODS[i % MOODS.length]),
    tag('COMMENT', `ripped ${i % 50}`),
  ];
  const relPath = `Artist ${artist}/Album ${album}/${String(trackNo).padStart(2, '0')} ${title}.mp3`;
  return {
    path: `/synthetic/${relPath}`, relPath, folderId, size: 5_000_000 + i, mtime: 1_700_000_000_000, existingId: null,
    error: null,
    meta: {
      format: 'MP3', duration: 200, bitrate: 320, title, artist: `Artist ${artist}`, album: `Album ${album}`,
      albumArtist: `Artist ${artist}`, trackNo, discNo: 1, year, genre: GENRES[artist % GENRES.length], tags,
    },
  };
}

function build(db: DB): void {
  const folder = addFolder(db, '/synthetic');
  const indexer = new TrackIndexer(db);
  const started = performance.now();
  for (let from = 0; from < tracks; from += 5000) {
    transaction(db, () => {
      for (let i = from; i < Math.min(tracks, from + 5000); i++) indexer.write(syntheticSong(i, folder.id), 1);
    });
    if (!args.json) process.stdout.write(`\rBuilding: ${Math.min(tracks, from + 5000).toLocaleString('en')} songs`);
  }
  rebuildAggregates(db);
  analyze(db); // as a scan does at the end
  if (!args.json) console.log(` in ${((performance.now() - started) / 1000).toFixed(0)} s`);
}

/** Saving one song's tags, as the editor does after writing the file (its title changes each round). */
function editOneSong(db: DB, round: number): void {
  const id = Math.floor(tracks / 2) + 1;
  const row = db.prepare('SELECT folder_id, path FROM tracks WHERE id = ?').get(id) as { folder_id: number; path: string };
  const song = syntheticSong(id - 1, row.folder_id, `Edited song ${id} round ${round}`);
  storeRereadTracks(db, [{ ...song, path: row.path, existingId: id, scanId: 1 }]);
}

/** Recounting every album in chunks, as after a first scan. Reports the longest time other requests had to wait. */
async function allAlbumsInChunks(db: DB): Promise<string> {
  const changes = new AggregateChanges();
  for (const { id } of db.prepare('SELECT id FROM albums').all() as { id: number }[]) changes.albums.add(id);
  let longest = 0;
  let last = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    last = now;
  }, 1);
  await applyAggregateChangesInChunks(db, changes);
  clearInterval(timer);
  longest = Math.max(longest, performance.now() - last);
  return `longest wait ${Math.round(longest)} ms`;
}

const operations: [string, (db: DB, round: number) => unknown][] = [
  ['Save one song\'s tags (database part)', editOneSong],
  ['Album and tag totals, whole library', (db) => rebuildAggregates(db)],
  ['Every album recounted in chunks (first scan)', allAlbumsInChunks],
  ['Search page, no text or filter', (db) => search(db, { limit: 100 })],
  ['Text search "love7"', (db) => search(db, { q: 'love7', limit: 100 })],
  ['Text search "love7", page 500', (db) => search(db, { q: 'love7', limit: 100, offset: 50_000 })],
  ['Filter Genre = Jazz', (db) => search(db, { filters: [{ key: 'GENRE', values: ['Jazz'] }], limit: 100 })],
  ['Filter Genre = Jazz and Year 1990-1999', (db) =>
    search(db, { filters: [{ key: 'GENRE', values: ['Jazz'] }, { key: 'DATE', min: 1990, max: 1999 }], limit: 100 })],
  ['Text + filter, songs sorted by Mood', (db) =>
    search(db, { q: 'love7', filters: [{ key: 'GENRE', values: ['Jazz'] }], types: ['song'], songSort: { key: 'tag:MOOD', dir: 'asc' }, limit: 100 })],
  ['Songs sorted by Composer', (db) => search(db, { types: ['song'], songSort: { key: 'tag:COMPOSER', dir: 'desc' }, limit: 100 })],
  ['Values of the Artist filter', (db) => tagValues(db, 'ARTIST', '', 200, 'count', 'desc')],
  ['"Blank" count of Composer', (db) => blankCount(db, 'COMPOSER')],
];

const fresh = !existsSync(dbPath);
const db = openDatabase(dbPath);
if (fresh) build(db);
const songCount = (db.prepare('SELECT count(*) AS n FROM tracks').get() as { n: number }).n;

const results: { operation: string; ms: number; note?: string }[] = [];
for (const [operation, run] of operations) {
  let ms = 0;
  let note: unknown;
  for (let round = 1; round <= rounds; round++) {
    const started = performance.now();
    note = await run(db, round);
    ms = performance.now() - started;
  }
  results.push({ operation, ms: Math.round(ms), ...(typeof note === 'string' ? { note } : {}) });
}
db.close();

if (args.json) {
  console.log(JSON.stringify({ songs: songCount, db: dbPath, results }, null, 2));
} else {
  console.log(`${songCount.toLocaleString('en')} songs · ${dbPath}`);
  const width = Math.max(...results.map((r) => r.operation.length));
  for (const r of results) console.log(`${r.operation.padEnd(width)}  ${String(r.ms).padStart(7)} ms${r.note ? `  (${r.note})` : ''}`);
}
