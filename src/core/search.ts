import type { SQLInputValue } from 'node:sqlite';
import type { DB } from './db.js';
import { DEFAULT_FILTER_KEYS, tagLabel } from './labels.js';
import { ALBUM_FILTER_KEY, FOLDER_FILTER_KEY } from './db.js';
import { defaultProfile, getProfileSetting } from './profiles.js';
import { excludedFoldersClause, folderClause } from './folders.js';
import { visibleSongsClause } from './library.js';

export type ResultType = 'song' | 'album';

export interface TagFilter {
  key: string;
  /** Match any of these exact values (OR). */
  values?: string[];
  /** Also match songs that don't have this tag at all ("Blank"), OR-ed with values. */
  blank?: boolean;
  /** Folder filter only (key "@folder", values = folder paths): include songs in subfolders. Default true. */
  subfolders?: boolean;
  /** Numeric range (inclusive), for numeric tags such as year or BPM. */
  min?: number;
  max?: number;
  /**
   * Exclusions (FR-90), on top of the rest of the filter: songs with any of these values (or in these folders) are left
   * out, also when they have an included value too.
   */
  exclude?: string[];
  /** Leave out the songs that don't have this tag. */
  excludeBlank?: boolean;
  /** Leave out the songs inside the range min-max instead of keeping only those. Songs without the tag stay. */
  excludeRange?: boolean;
}

/** Values of the "In an album" filter (key "@inalbum"): songs in an album, and songs that aren't. */
export const IN_ALBUM = 'in';
export const NOT_IN_ALBUM = 'out';

/**
 * Whether a filter leaves songs out instead of picking some, so most of the library is usually left ("In an album"
 * counts as one, both ways). Searches with only such filters read the library in index order, as without filters:
 * that takes about the same time however many songs are left out, where looking up each remaining song's tags took 7 s
 * at 1M songs.
 */
const onlyLeavesOut = (f: TagFilter) =>
  f.key === ALBUM_FILTER_KEY || (!f.values?.length && !f.blank && ((f.min == null && f.max == null) || !!f.excludeRange));

export interface SearchRequest {
  q?: string;
  filters?: TagFilter[];
  types?: ResultType[];
  /** Album order, and the song order when `songSort` is not given. */
  sort?: 'artist' | 'title' | 'album' | 'year' | 'recent';
  /** Song order (BL-5): a song-list column, built in (see SONG_SORTS) or "tag:<key>" for any tag. */
  songSort?: SongSort;
  limit?: number;
  offset?: number;
  /**
   * Whether to count all matches (default true). The UI asks for the first page without them and gets the numbers
   * with searchCounts in a second request, so results show without waiting for the count (1-2 s at 1M songs).
   */
  counts?: boolean;
  /**
   * The working profile searching (BL-18): only the songs of its library folders are found. Set by the server from the
   * request's session, never taken from the client. Without it, the default profile's (profiles.ts).
   */
  profile?: number;
}

/**
 * The parts of a search that select songs: the text, the filters and the profile. Used to count filter values within
 * a search.
 */
export type SearchScope = Pick<SearchRequest, 'q' | 'filters' | 'profile'>;

export interface SongSort {
  key: string;
  dir: SortDir;
}

export interface TrackRow {
  id: number;
  path: string;
  rel_path: string;
  filename: string;
  title: string | null;
  artist: string | null;
  album: string | null;
  album_artist: string | null;
  album_id: number | null;
  track_no: number | null;
  disc_no: number | null;
  year: number | null;
  genre: string | null;
  duration: number | null;
  format: string | null;
  bitrate: number | null;
  /** Unix time (seconds) the song was added to the library. */
  added_at: number | null;
  /** 1 when the song is locked (BL-10), as of the last scan of its file. */
  locked: number;
}

export interface AlbumRow {
  id: number;
  name: string;
  artist: string | null;
  year: number | null;
  track_count: number;
  cover_track_id: number | null;
  matched_tracks?: number;
}

export interface SearchResponse {
  /** total is null when the request asked for no counts; more says whether another page follows. */
  songs?: { total: number | null; more: boolean; items: TrackRow[] };
  albums?: { total: number | null; more: boolean; items: AlbumRow[] };
}

const TRACK_COLUMNS = `t.id, t.path, t.rel_path, t.filename, t.title, t.artist, t.album, t.album_artist, t.album_id,
  t.track_no, t.disc_no, t.year, t.genre, t.duration, t.format, t.bitrate, t.added_at, t.locked`;

/**
 * Turns user text into an FTS5 query: every word must match, as a prefix, anywhere in the file name,
 * path or any tag value. Diacritics and case are ignored ("rio" finds "Río").
 */
export function toFtsQuery(q: string): string | null {
  const words = q.match(/[\p{L}\p{N}]+/gu);
  if (!words?.length) return null;
  return words.map((w) => `"${w}"*`).join(' ');
}

/**
 * Builds the WHERE clause selecting matching tracks (alias t). Songs the profile doesn't see (other profiles' library
 * folders, folders being removed: BL-18, BL-31) are left out; `visible` is that condition, null when it sees them all.
 * `song` is the song id's column, for queries that test it elsewhere; only folder filters that pick folders need t.
 */
function matchClause(
  db: DB,
  req: SearchRequest,
  song = 't.id',
): { sql: string; params: SQLInputValue[]; visible: string | null } {
  const visible = visibleSongsClause(db, req.profile, song);
  const parts: string[] = visible ? [visible] : [];
  const params: SQLInputValue[] = [];
  const fts = req.q ? toFtsQuery(req.q) : null;
  if (fts) {
    parts.push(`${song} IN (SELECT rowid FROM track_fts WHERE track_fts MATCH ?)`);
    params.push(fts);
  }
  for (const f of req.filters ?? []) {
    if (f.key === FOLDER_FILTER_KEY) {
      if (f.values?.length) {
        const folder = folderClause(f.values, f.subfolders !== false);
        parts.push(folder.sql);
        params.push(...folder.params);
      }
      if (f.exclude?.length) {
        const folder = excludedFoldersClause(f.exclude, f.subfolders !== false, song);
        parts.push(folder.sql);
        params.push(...folder.params);
      }
      continue;
    }
    if (f.key === ALBUM_FILTER_KEY) {
      // Sets of song ids from the album index, not a test of each song's row, so other indexes can still answer alone.
      const wanted = new Set(f.values);
      if (wanted.has(IN_ALBUM) !== wanted.has(NOT_IN_ALBUM)) {
        parts.push(`${song} ${wanted.has(IN_ALBUM) ? 'NOT IN' : 'IN'} (SELECT id FROM tracks WHERE album_id IS NULL)`);
      }
      continue;
    }
    const any: string[] = [];
    if (f.values?.length) {
      any.push(`${song} IN (SELECT track_id FROM tags WHERE key = ? AND value IN (${f.values.map(() => '?').join(',')}))`);
      params.push(f.key, ...f.values);
    }
    if (f.blank) {
      any.push(`${song} NOT IN (SELECT track_id FROM tags WHERE key = ?)`);
      params.push(f.key);
    }
    if (any.length) parts.push(any.length > 1 ? `(${any.join(' OR ')})` : any[0]);
    if (f.min != null || f.max != null) {
      parts.push(`${song} ${f.excludeRange ? 'NOT IN' : 'IN'} (SELECT track_id FROM tags WHERE key = ? AND num BETWEEN ? AND ?)`);
      params.push(f.key, f.min ?? Number.MIN_SAFE_INTEGER, f.max ?? Number.MAX_SAFE_INTEGER);
    }
    if (f.exclude?.length) {
      parts.push(`${song} NOT IN (SELECT track_id FROM tags WHERE key = ? AND value IN (${f.exclude.map(() => '?').join(',')}))`);
      params.push(f.key, ...f.exclude);
    }
    if (f.excludeBlank) {
      parts.push(`${song} IN (SELECT track_id FROM tags WHERE key = ?)`);
      params.push(f.key);
    }
  }
  return { sql: parts.length ? parts.join(' AND ') : '1', params, visible };
}

const SONG_ORDER: Record<NonNullable<SearchRequest['sort']>, string> = {
  artist: "coalesce(t.artist, '~') COLLATE NOCASE, coalesce(t.album, '~') COLLATE NOCASE, t.disc_no, t.track_no, t.filename",
  title: "coalesce(t.title, t.filename) COLLATE NOCASE",
  album: "coalesce(t.album, '~') COLLATE NOCASE, t.disc_no, t.track_no, t.filename",
  year: 't.year DESC, t.artist COLLATE NOCASE, t.album COLLATE NOCASE, t.track_no',
  recent: 't.id DESC',
};

const ALBUM_ORDER: Record<NonNullable<SearchRequest['sort']>, string> = {
  artist: 'a.artist COLLATE NOCASE, a.name COLLATE NOCASE',
  title: 'a.name COLLATE NOCASE',
  album: 'a.name COLLATE NOCASE',
  year: 'a.year DESC, a.name COLLATE NOCASE',
  recent: 'a.id DESC',
};

// Song order by column (BL-5). `value` is sorted in the chosen direction with blanks last; `then` breaks ties in a
// fixed, natural order (album order) so equal values stay grouped sensibly.
const NATURAL = "t.album COLLATE NOCASE, t.disc_no, t.track_no, t.filename COLLATE NOCASE";
const SONG_SORTS: Record<string, { value: string; then: string }> = {
  title: { value: 'coalesce(t.title, t.filename) COLLATE NOCASE', then: 't.artist COLLATE NOCASE' },
  artist: { value: 't.artist COLLATE NOCASE', then: NATURAL },
  album: { value: 't.album COLLATE NOCASE', then: 't.disc_no, t.track_no, t.filename COLLATE NOCASE' },
  albumartist: { value: 'coalesce(t.album_artist, t.artist) COLLATE NOCASE', then: NATURAL },
  track: { value: 't.track_no', then: NATURAL },
  disc: { value: 't.disc_no', then: NATURAL },
  year: { value: 't.year', then: `t.artist COLLATE NOCASE, ${NATURAL}` },
  genre: { value: 't.genre COLLATE NOCASE', then: `t.artist COLLATE NOCASE, ${NATURAL}` },
  time: { value: 't.duration', then: NATURAL },
  filename: { value: 't.filename COLLATE NOCASE', then: 't.rel_path' },
  folder: { value: 'substr(t.rel_path, 1, length(t.rel_path) - length(t.filename)) COLLATE NOCASE', then: 't.filename COLLATE NOCASE' },
  format: { value: 't.format', then: NATURAL },
  bitrate: { value: 't.bitrate', then: NATURAL },
  added: { value: 't.added_at', then: 't.id' },
};
export const SONG_SORT_KEYS = Object.keys(SONG_SORTS);
export const TAG_COLUMN_PREFIX = 'tag:';

/** Longest text value that sorting by a tag uses (see the tags_key_text index); longer ones sort with the blanks. */
export const TAG_SORT_MAX_LENGTH = 120;

/**
 * How songs are sorted by a tag (BL-5). A song sorts by its first value of the tag: by number for numeric tags
 * (BPM, rating...), else by text (case ignored, up to TAG_SORT_MAX_LENGTH characters). Songs without such a value
 * come last; ties keep library order. `cond` picks the usable values, `value` is what is compared.
 */
function tagSort(db: DB, key: string) {
  const numeric = !!(db.prepare('SELECT numeric FROM tag_keys WHERE key = ?').get(key) as { numeric: number } | undefined)?.numeric;
  const first = 'NOT EXISTS (SELECT 1 FROM tags h WHERE h.track_id = g.track_id AND h.key = g.key AND h.rowid < g.rowid)';
  return numeric
    ? { numeric, value: 'g.num', cond: `g.num IS NOT NULL AND ${first}` }
    : { numeric, value: 'g.value COLLATE NOCASE', cond: `length(g.value) <= ${TAG_SORT_MAX_LENGTH} AND ${first}` };
}

/** ORDER BY for songs, with its parameters (a tag key for tag columns). */
function songOrder(db: DB, req: SearchRequest): { sql: string; params: SQLInputValue[] } {
  const s = req.songSort;
  if (!s) return { sql: SONG_ORDER[req.sort ?? 'artist'], params: [] };
  const dir = s.dir === 'desc' ? 'DESC' : 'ASC';
  if (s.key.startsWith(TAG_COLUMN_PREFIX)) {
    const key = s.key.slice(TAG_COLUMN_PREFIX.length);
    const ts = tagSort(db, key);
    const value = `(SELECT ${ts.value} FROM tags g WHERE g.track_id = t.id AND g.key = ? AND ${ts.cond})`;
    return { sql: `${value} IS NULL, ${value} ${ts.numeric ? '' : 'COLLATE NOCASE '}${dir}, t.id ${dir}`, params: [key, key] };
  }
  const col = SONG_SORTS[s.key] ?? SONG_SORTS.artist;
  return { sql: `${col.value} IS NULL, ${col.value} ${dir}, ${col.then}`, params: [] };
}

export function search(db: DB, req: SearchRequest): SearchResponse {
  const types = req.types?.length ? req.types : (['song', 'album'] as ResultType[]);
  const limit = Math.min(Math.max(req.limit ?? 50, 1), 500);
  const offset = Math.max(req.offset ?? 0, 0);
  const sort = req.sort ?? 'artist';
  const { sql: where, params, visible } = matchClause(db, req);
  const mostSongs = !(req.q && toFtsQuery(req.q)) && (req.filters ?? []).every(onlyLeavesOut);
  const counts = req.counts !== false ? searchCounts(db, req) : null;
  const res: SearchResponse = {};

  // One row more than asked tells whether another page follows, without counting.
  if (types.includes('song')) {
    const tagKey = req.songSort?.key.startsWith(TAG_COLUMN_PREFIX) ? req.songSort.key.slice(TAG_COLUMN_PREFIX.length) : null;
    let items: TrackRow[];
    if (tagKey && mostSongs) {
      items = songsByTag(db, tagKey, req.songSort!.dir, limit + 1, offset, req);
    } else {
      const order = songOrder(db, req);
      items = db
        .prepare(`SELECT ${TRACK_COLUMNS} FROM tracks t WHERE ${where} ORDER BY ${order.sql} LIMIT ? OFFSET ?`)
        .all(...params, ...order.params, limit + 1, offset) as unknown as TrackRow[];
    }
    res.songs = { total: counts?.songs ?? null, more: items.length > limit, items: items.slice(0, limit) };
  }

  if (types.includes('album')) {
    const items = db
      .prepare(
        `SELECT a.id, a.name, a.artist, a.year, ${albumSongCount(visible)} AS track_count, a.cover_track_id,
           m.matched AS matched_tracks
         FROM (${matchedAlbums(where)}) m JOIN albums a ON a.id = m.album_id
         ORDER BY ${ALBUM_ORDER[sort]} LIMIT ? OFFSET ?`,
      )
      .all(...params, limit + 1, offset) as unknown as AlbumRow[];
    res.albums = { total: counts?.albums ?? null, more: items.length > limit, items: items.slice(0, limit) };
  }
  return res;
}

/**
 * An album's song count (alias a): the stored total, or, when the profile doesn't see every song, only the songs it
 * sees (counted for the albums shown, not the whole library).
 */
const albumSongCount = (visible: string | null) =>
  visible ? `(SELECT count(*) FROM tracks t WHERE t.album_id = a.id AND ${visible})` : 'a.track_count';

const matchedAlbums = (where: string) =>
  `SELECT t.album_id, count(*) AS matched FROM tracks t WHERE t.album_id IS NOT NULL AND ${where} GROUP BY t.album_id`;

/** Number of songs and albums that match a search (only the result types it asks for). */
export function searchCounts(db: DB, req: SearchRequest): { songs?: number; albums?: number } {
  const types = req.types?.length ? req.types : (['song', 'album'] as ResultType[]);
  const { sql: where, params } = matchClause(db, req);
  const counts: { songs?: number; albums?: number } = {};
  if (types.includes('song')) counts.songs = (db.prepare(`SELECT count(*) AS n FROM tracks t WHERE ${where}`).get(...params) as { n: number }).n;
  if (types.includes('album')) {
    counts.albums = (db.prepare(`SELECT count(*) AS n FROM (${matchedAlbums(where)})`).get(...params) as { n: number }).n;
  }
  return counts;
}

/**
 * The whole library (or most of it) sorted by a tag, read in index order instead of
 * computing every song's value (1 million songs: well under a second instead of over one). Same order as songOrder():
 * songs with a usable value first, then the rest. Only for searches with filters that leave songs out (onlyLeavesOut).
 */
function songsByTag(db: DB, key: string, dir: SortDir, limit: number, offset: number, req: SearchRequest): TrackRow[] {
  const ts = tagSort(db, key);
  const d = dir === 'desc' ? 'DESC' : 'ASC';
  // The songs are tested on the tag index, before the first-value check, which is slower. `+` stops SQLite from
  // starting from the songs of a condition and sorting them all (8 s at 1M songs).
  const tagged = matchClause(db, req, '+g.track_id');
  const items = db
    .prepare(
      `SELECT ${TRACK_COLUMNS} FROM tags g JOIN tracks t ON t.id = g.track_id WHERE g.key = ? AND ${tagged.sql} AND ${ts.cond}
       ORDER BY ${ts.value} ${d}, g.track_id ${d} LIMIT ? OFFSET ?`,
    )
    .all(key, ...tagged.params, limit, offset) as unknown as TrackRow[];
  if (items.length === limit) return items;
  // Past the songs with a value: the others, in library order. Their offset needs the number of songs with a value.
  const withValue = items.length
    ? offset + items.length
    : (db.prepare(`SELECT count(*) AS n FROM tags g WHERE g.key = ? AND ${tagged.sql} AND ${ts.cond}`).get(key, ...tagged.params) as { n: number }).n;
  const others = matchClause(db, req);
  const rest = db
    .prepare(
      `SELECT ${TRACK_COLUMNS} FROM tracks t
       WHERE ${others.sql} AND NOT EXISTS (SELECT 1 FROM tags g WHERE g.track_id = t.id AND g.key = ? AND ${ts.cond})
       ORDER BY t.id ${d} LIMIT ? OFFSET ?`,
    )
    .all(...others.params, key, limit - items.length, Math.max(0, offset - withValue)) as unknown as TrackRow[];
  return [...items, ...rest];
}

/** Ids of all matching songs, in the search's order, up to `max` (e.g. to open them in the table editor). */
export function searchTrackIds(db: DB, req: SearchRequest, max: number): { ids: number[]; total: number } {
  const { sql: where, params } = matchClause(db, req);
  const total = (db.prepare(`SELECT count(*) AS n FROM tracks t WHERE ${where}`).get(...params) as { n: number }).n;
  const order = songOrder(db, req);
  const ids = (
    db.prepare(`SELECT t.id FROM tracks t WHERE ${where} ORDER BY ${order.sql} LIMIT ?`).all(...params, ...order.params, max) as {
      id: number;
    }[]
  ).map((r) => r.id);
  return { ids, total };
}

export interface TagKeyInfo {
  key: string;
  label: string;
  trackCount: number;
  numeric: boolean;
}

/** All tag keys found in the library. */
export function listTagKeys(db: DB): TagKeyInfo[] {
  const rows = db.prepare('SELECT key, track_count, numeric FROM tag_keys WHERE key NOT IN (?, ?) ORDER BY track_count DESC, key').all(FOLDER_FILTER_KEY, ALBUM_FILTER_KEY) as {
    key: string;
    track_count: number;
    numeric: number;
  }[];
  return rows.map((r) => ({ key: r.key, label: tagLabel(r.key), trackCount: r.track_count, numeric: !!r.numeric }));
}

/** The filters a profile shows on the search page (its own setting). */
export function getFilterKeys(db: DB, profileId = defaultProfile(db)): string[] {
  return getProfileSetting(db, profileId, 'filterKeys', DEFAULT_FILTER_KEYS);
}

export type ValueSort = 'count' | 'name';
export type SortDir = 'asc' | 'desc';

/**
 * The songs of a search scope as a condition on `tags g`, for counting a filter's values within the search. The
 * filter's own selection is left out, so its other values keep their counts and can still be added. Null when the
 * scope selects every song.
 */
function scopeClause(db: DB, scope: SearchScope | undefined, key: string): { sql: string; params: SQLInputValue[] } | null {
  const songs = songsInScope(db, scope, key);
  if (!songs) return null;
  // Only songs left out (library folders the profile doesn't see, exclusions; no text or other filter): read the tag's
  // values in index order and check each song against the set of songs kept (`+` stops SQLite from starting from those
  // songs and looking up each one's tags).
  // At 1M songs with a quarter of them left out: 0.3 s instead of 5.5 s; with half: 0.2 s instead of 3.5 s.
  const mostSongs = !scope?.q?.trim() && (scope?.filters ?? []).every((f) => f.key === key || onlyLeavesOut(f));
  const track = mostSongs ? '+g.track_id' : 'g.track_id';
  return { sql: `${track} IN (SELECT t.id FROM tracks t WHERE ${songs.sql})`, params: songs.params };
}

/** A condition on songs (tracks alias t). */
export interface SongCondition {
  sql: string;
  params: SQLInputValue[];
}

/**
 * The songs of a search scope, leaving out the selection of the filter `key` (see scopeClause), as a condition on
 * tracks alias t. Null when the scope selects every song.
 */
export function songsInScope(db: DB, scope: SearchScope | undefined, key: string): SongCondition | null {
  const filters = (scope?.filters ?? []).filter((f) => f.key !== key);
  const { sql, params } = matchClause(db, { q: scope?.q, filters, profile: scope?.profile });
  return sql === '1' ? null : { sql, params };
}

/**
 * Distinct values of a tag with their track counts. Sorted by count or by name; for numeric tags (year, BPM…)
 * "name" means by numeric value. Ties fall back to the name, A to Z. With a `scope`, only the songs of that search
 * are counted (other filters and text), and values none of them has are left out.
 */
export function tagValues(
  db: DB,
  key: string,
  prefix = '',
  limit = 100,
  sort: ValueSort = 'count',
  dir: SortDir = sort === 'count' ? 'desc' : 'asc',
  scope?: SearchScope,
): { value: string; count: number }[] {
  if (key === ALBUM_FILTER_KEY) return inAlbumCounts(db, scope);
  const lim = Math.min(Math.max(limit, 1), 1000);
  const d = dir === 'asc' ? 'ASC' : 'DESC';
  const numeric = !!(db.prepare('SELECT numeric FROM tag_keys WHERE key = ?').get(key) as { numeric: number } | undefined)?.numeric;
  const order =
    sort === 'count'
      ? `count ${d}, value COLLATE NOCASE`
      : numeric
        ? `min(num) IS NULL, min(num) ${d}, value COLLATE NOCASE ${d}`
        : `value COLLATE NOCASE ${d}`;
  const conditions = ['g.key = ?'];
  const params: SQLInputValue[] = [key];
  if (prefix) {
    conditions.push(`g.value LIKE ? ESCAPE '\\'`);
    params.push(`%${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  }
  const inScope = scopeClause(db, scope, key);
  if (inScope) {
    conditions.push(inScope.sql);
    params.push(...inScope.params);
  }
  return db
    .prepare(`SELECT value, count(*) AS count FROM tags g WHERE ${conditions.join(' AND ')} GROUP BY value ORDER BY ${order} LIMIT ?`)
    .all(...params, lim) as { value: string; count: number }[];
}

/** Songs in an album and songs that aren't, for the "In an album" filter; with a `scope`, among the songs of that search. */
function inAlbumCounts(db: DB, scope?: SearchScope): { value: string; count: number }[] {
  const songs = songsInScope(db, scope, ALBUM_FILTER_KEY);
  const n = db
    .prepare(`SELECT count(*) AS songs, count(t.album_id) AS inAlbum FROM tracks t ${songs ? `WHERE ${songs.sql}` : ''}`)
    .get(...(songs?.params ?? [])) as { songs: number; inAlbum: number };
  return [
    { value: IN_ALBUM, count: n.inAlbum },
    { value: NOT_IN_ALBUM, count: n.songs - n.inAlbum },
  ];
}

/** Number of songs that don't have this tag; with a `scope`, among the songs of that search (as in tagValues). */
export function blankCount(db: DB, key: string, scope?: SearchScope): number {
  const filters = (scope?.filters ?? []).filter((f) => f.key !== key);
  const { sql, params } = matchClause(db, { q: scope?.q, filters, profile: scope?.profile });
  return (
    db
      .prepare(`SELECT count(*) AS n FROM tracks t WHERE ${sql} AND t.id NOT IN (SELECT track_id FROM tags WHERE key = ?)`)
      .get(...params, key) as { n: number }
  ).n;
}

export function numericRange(db: DB, key: string): { min: number | null; max: number | null } {
  return db.prepare('SELECT min(num) AS min, max(num) AS max FROM tags WHERE key = ? AND num IS NOT NULL').get(key) as {
    min: number | null;
    max: number | null;
  };
}

export function getTrack(db: DB, id: number): (TrackRow & { tags: { key: string; label: string; value: string }[] }) | null {
  const track = db.prepare(`SELECT ${TRACK_COLUMNS} FROM tracks t WHERE t.id = ?`).get(id) as TrackRow | undefined;
  if (!track) return null;
  const tags = (db.prepare('SELECT key, value FROM tags WHERE track_id = ? ORDER BY key').all(id) as { key: string; value: string }[]).map(
    (t) => ({ ...t, label: tagLabel(t.key) }),
  );
  return { ...track, tags };
}

export function getAlbum(db: DB, id: number, profileId?: number): (AlbumRow & { tracks: TrackRow[] }) | null {
  const visible = visibleSongsClause(db, profileId);
  const album = db
    .prepare(`SELECT a.id, a.name, a.artist, a.year, ${albumSongCount(visible)} AS track_count, a.cover_track_id FROM albums a WHERE a.id = ?`)
    .get(id) as AlbumRow | undefined;
  if (!album) return null;
  const tracks = db
    .prepare(
      `SELECT ${TRACK_COLUMNS} FROM tracks t WHERE t.album_id = ? ${visible ? `AND ${visible}` : ''}
       ORDER BY t.disc_no, t.track_no, t.filename`,
    )
    .all(id) as unknown as TrackRow[];
  return { ...album, tracks };
}

/** Values of the given tags for the given songs, for tag columns in the song list: values[trackId][key]. */
export function trackTagValues(db: DB, ids: number[], keys: string[]): Record<number, Record<string, string[]>> {
  const out: Record<number, Record<string, string[]>> = {};
  if (!ids.length || !keys.length) return out;
  const rows = db
    .prepare(
      `SELECT track_id, key, value FROM tags WHERE track_id IN (${ids.map(() => '?').join(',')})
       AND key IN (${keys.map(() => '?').join(',')}) ORDER BY track_id, rowid`,
    )
    .all(...ids, ...keys) as { track_id: number; key: string; value: string }[];
  for (const r of rows) ((out[r.track_id] ??= {})[r.key] ??= []).push(r.value);
  return out;
}
