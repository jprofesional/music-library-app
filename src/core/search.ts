import type { SQLInputValue } from 'node:sqlite';
import type { DB } from './db.js';
import { DEFAULT_FILTER_KEYS, tagLabel } from './labels.js';
import { FOLDER_FILTER_KEY, getSetting } from './db.js';
import { folderClause } from './folders.js';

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
}

export interface SearchRequest {
  q?: string;
  filters?: TagFilter[];
  types?: ResultType[];
  sort?: 'artist' | 'title' | 'album' | 'year' | 'recent';
  limit?: number;
  offset?: number;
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
  songs?: { total: number; items: TrackRow[] };
  albums?: { total: number; items: AlbumRow[] };
}

const TRACK_COLUMNS = `t.id, t.path, t.rel_path, t.filename, t.title, t.artist, t.album, t.album_artist, t.album_id,
  t.track_no, t.disc_no, t.year, t.genre, t.duration, t.format, t.bitrate`;

/**
 * Turns user text into an FTS5 query: every word must match, as a prefix, anywhere in the file name,
 * path or any tag value. Diacritics and case are ignored ("rio" finds "Río").
 */
export function toFtsQuery(q: string): string | null {
  const words = q.match(/[\p{L}\p{N}]+/gu);
  if (!words?.length) return null;
  return words.map((w) => `"${w}"*`).join(' ');
}

/** Builds the WHERE clause selecting matching tracks (alias t). */
function matchClause(req: SearchRequest): { sql: string; params: SQLInputValue[] } {
  const parts: string[] = [];
  const params: SQLInputValue[] = [];
  const fts = req.q ? toFtsQuery(req.q) : null;
  if (fts) {
    parts.push('t.id IN (SELECT rowid FROM track_fts WHERE track_fts MATCH ?)');
    params.push(fts);
  }
  for (const f of req.filters ?? []) {
    if (f.key === FOLDER_FILTER_KEY) {
      if (f.values?.length) {
        const folder = folderClause(f.values, f.subfolders !== false);
        parts.push(folder.sql);
        params.push(...folder.params);
      }
      continue;
    }
    const any: string[] = [];
    if (f.values?.length) {
      any.push(`t.id IN (SELECT track_id FROM tags WHERE key = ? AND value IN (${f.values.map(() => '?').join(',')}))`);
      params.push(f.key, ...f.values);
    }
    if (f.blank) {
      any.push('t.id NOT IN (SELECT track_id FROM tags WHERE key = ?)');
      params.push(f.key);
    }
    if (any.length) parts.push(any.length > 1 ? `(${any.join(' OR ')})` : any[0]);
    if (f.min != null || f.max != null) {
      parts.push('t.id IN (SELECT track_id FROM tags WHERE key = ? AND num BETWEEN ? AND ?)');
      params.push(f.key, f.min ?? Number.MIN_SAFE_INTEGER, f.max ?? Number.MAX_SAFE_INTEGER);
    }
  }
  return { sql: parts.length ? parts.join(' AND ') : '1', params };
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

export function search(db: DB, req: SearchRequest): SearchResponse {
  const types = req.types?.length ? req.types : (['song', 'album'] as ResultType[]);
  const limit = Math.min(Math.max(req.limit ?? 50, 1), 500);
  const offset = Math.max(req.offset ?? 0, 0);
  const sort = req.sort ?? 'artist';
  const { sql: where, params } = matchClause(req);
  const res: SearchResponse = {};

  if (types.includes('song')) {
    const total = (db.prepare(`SELECT count(*) AS n FROM tracks t WHERE ${where}`).get(...params) as { n: number }).n;
    const items = db
      .prepare(`SELECT ${TRACK_COLUMNS} FROM tracks t WHERE ${where} ORDER BY ${SONG_ORDER[sort]} LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as unknown as TrackRow[];
    res.songs = { total, items };
  }

  if (types.includes('album')) {
    const matched = `SELECT t.album_id, count(*) AS matched FROM tracks t WHERE t.album_id IS NOT NULL AND ${where} GROUP BY t.album_id`;
    const total = (db.prepare(`SELECT count(*) AS n FROM (${matched})`).get(...params) as { n: number }).n;
    const items = db
      .prepare(
        `SELECT a.id, a.name, a.artist, a.year, a.track_count, a.cover_track_id, m.matched AS matched_tracks
         FROM (${matched}) m JOIN albums a ON a.id = m.album_id
         ORDER BY ${ALBUM_ORDER[sort]} LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset) as unknown as AlbumRow[];
    res.albums = { total, items };
  }
  return res;
}

/** Ids of all matching songs, in the search's order, up to `max` (e.g. to open them in the table editor). */
export function searchTrackIds(db: DB, req: SearchRequest, max: number): { ids: number[]; total: number } {
  const { sql: where, params } = matchClause(req);
  const total = (db.prepare(`SELECT count(*) AS n FROM tracks t WHERE ${where}`).get(...params) as { n: number }).n;
  const ids = (
    db.prepare(`SELECT t.id FROM tracks t WHERE ${where} ORDER BY ${SONG_ORDER[req.sort ?? 'artist']} LIMIT ?`).all(...params, max) as {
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
  const rows = db.prepare('SELECT key, track_count, numeric FROM tag_keys WHERE key <> ? ORDER BY track_count DESC, key').all(FOLDER_FILTER_KEY) as {
    key: string;
    track_count: number;
    numeric: number;
  }[];
  return rows.map((r) => ({ key: r.key, label: tagLabel(r.key), trackCount: r.track_count, numeric: !!r.numeric }));
}

export function getFilterKeys(db: DB): string[] {
  return getSetting(db, 'filterKeys', DEFAULT_FILTER_KEYS);
}

export type ValueSort = 'count' | 'name';
export type SortDir = 'asc' | 'desc';

/**
 * Distinct values of a tag with their track counts. Sorted by count or by name; for numeric tags (year, BPM…)
 * "name" means by numeric value. Ties fall back to the name, A to Z.
 */
export function tagValues(
  db: DB,
  key: string,
  prefix = '',
  limit = 100,
  sort: ValueSort = 'count',
  dir: SortDir = sort === 'count' ? 'desc' : 'asc',
): { value: string; count: number }[] {
  const lim = Math.min(Math.max(limit, 1), 1000);
  const d = dir === 'asc' ? 'ASC' : 'DESC';
  const numeric = !!(db.prepare('SELECT numeric FROM tag_keys WHERE key = ?').get(key) as { numeric: number } | undefined)?.numeric;
  const order =
    sort === 'count'
      ? `count ${d}, value COLLATE NOCASE`
      : numeric
        ? `min(num) IS NULL, min(num) ${d}, value COLLATE NOCASE ${d}`
        : `value COLLATE NOCASE ${d}`;
  const where = prefix ? `key = ? AND value LIKE ? ESCAPE '\\'` : 'key = ?';
  const params: SQLInputValue[] = prefix ? [key, `%${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}%`] : [key];
  return db
    .prepare(`SELECT value, count(*) AS count FROM tags WHERE ${where} GROUP BY value ORDER BY ${order} LIMIT ?`)
    .all(...params, lim) as { value: string; count: number }[];
}

/** Number of songs that don't have this tag. */
export function blankCount(db: DB, key: string): number {
  return (
    db.prepare('SELECT count(*) AS n FROM tracks WHERE id NOT IN (SELECT track_id FROM tags WHERE key = ?)').get(key) as { n: number }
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

export function getAlbum(db: DB, id: number): (AlbumRow & { tracks: TrackRow[] }) | null {
  const album = db.prepare('SELECT id, name, artist, year, track_count, cover_track_id FROM albums WHERE id = ?').get(id) as
    | AlbumRow
    | undefined;
  if (!album) return null;
  const tracks = db
    .prepare(`SELECT ${TRACK_COLUMNS} FROM tracks t WHERE t.album_id = ? ORDER BY t.disc_no, t.track_no, t.filename`)
    .all(id) as unknown as TrackRow[];
  return { ...album, tracks };
}
