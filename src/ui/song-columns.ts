// Columns of the song list (BL-5): which ones exist, their text, client-side sorting and reordering. No React here,
// so it can be unit-tested. The search page sorts on the server (same keys); album pages and playlists sort here.
import type { SongColumn, SongSort, Track } from './api';

/** Built-in columns, in the order the column menu lists them. Any tag can be added as "tag:<key>". */
export const BUILT_IN_COLUMNS = [
  'title', 'artist', 'album', 'albumartist', 'track', 'disc', 'year', 'genre', 'time', 'filename', 'folder', 'format',
  'bitrate', 'added',
] as const;
export type BuiltInColumn = (typeof BUILT_IN_COLUMNS)[number];

export const TAG_COLUMN_PREFIX = 'tag:';
export const isTagColumn = (id: string) => id.startsWith(TAG_COLUMN_PREFIX);
export const tagKeyOf = (id: string) => id.slice(TAG_COLUMN_PREFIX.length);
export const tagColumn = (key: string) => `${TAG_COLUMN_PREFIX}${key}`;
export const MAX_COLUMNS = 40;
export const MIN_WIDTH = 50;

/** Columns that hold numbers or dates: right-aligned, and a first click sorts them biggest/newest first. */
export const NUMERIC_COLUMNS = new Set(['track', 'disc', 'year', 'time', 'bitrate', 'added']);
export const firstDir = (id: string): SongSort['dir'] => (id === 'added' ? 'desc' : 'asc');

/** Tag values per song for tag columns: values[trackId][key]. */
export type TagValues = Record<number, Record<string, string[]>>;

/** The folder part of a path below the library folder ("" for a song directly in it). */
const folderOf = (relPath: string) => {
  const i = Math.max(relPath.lastIndexOf('/'), relPath.lastIndexOf('\\'));
  return i < 0 ? '' : relPath.slice(0, i);
};

/** The raw value a column shows for a song (number, text or null), used for sorting. */
export function columnValue(id: string, t: Track, tags: TagValues = {}): string | number | null {
  if (isTagColumn(id)) {
    const values = tags[t.id]?.[tagKeyOf(id)];
    if (!values?.length) return null;
    const n = Number(values[0]);
    return values[0].trim() !== '' && Number.isFinite(n) ? n : values.join('; ');
  }
  switch (id as BuiltInColumn) {
    case 'title': return t.title ?? t.filename;
    case 'artist': return t.artist;
    case 'album': return t.album;
    case 'albumartist': return t.album_artist ?? t.artist;
    case 'track': return t.track_no;
    case 'disc': return t.disc_no;
    case 'year': return t.year;
    case 'genre': return t.genre;
    case 'time': return t.duration;
    case 'filename': return t.filename;
    case 'folder': return folderOf(t.rel_path) || null;
    case 'format': return t.format?.toUpperCase() ?? null;
    case 'bitrate': return t.bitrate;
    case 'added': return t.added_at ?? null;
    default: return null;
  }
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/**
 * Songs sorted by a column, for lists sorted in the page (album pages, playlists). Blanks go last in both
 * directions; equal values keep the list's own order.
 */
export function sortTracks<T extends Track>(tracks: T[], sort: SongSort | null, tags: TagValues = {}): T[] {
  if (!sort) return tracks;
  const sign = sort.dir === 'desc' ? -1 : 1;
  return tracks
    .map((t, i) => ({ t, i, v: columnValue(sort.key, t, tags) }))
    .sort((a, b) => {
      if (a.v === null || a.v === '') return b.v === null || b.v === '' ? a.i - b.i : 1;
      if (b.v === null || b.v === '') return -1;
      const d = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : collator.compare(String(a.v), String(b.v));
      return d ? d * sign : a.i - b.i;
    })
    .map(({ t }) => t);
}

/** Next sort after clicking a header. Lists with their own order (album, playlist) go back to it on a third click. */
export function nextSort(current: SongSort | null, id: string, canClear: boolean): SongSort | null {
  if (current?.key !== id) return { key: id, dir: firstDir(id) };
  if (current.dir === firstDir(id)) return { key: id, dir: current.dir === 'asc' ? 'desc' : 'asc' };
  return canClear ? null : { key: id, dir: firstDir(id) };
}

/** Moves a column to another place (before the column now at `to`; `to` = length puts it last). */
export function moveColumn(columns: SongColumn[], from: number, to: number): SongColumn[] {
  if (from === to || from + 1 === to || from < 0 || from >= columns.length) return columns;
  const next = columns.slice();
  const [col] = next.splice(from, 1);
  next.splice(to > from ? to - 1 : to, 0, col);
  return next;
}

/** Shows or hides a column; a new column goes last. The last column can't be hidden. */
export function toggleColumn(columns: SongColumn[], id: string): SongColumn[] {
  if (columns.some((c) => c.id === id)) return columns.length > 1 ? columns.filter((c) => c.id !== id) : columns;
  return columns.length >= MAX_COLUMNS ? columns : [...columns, { id, width: null }];
}

export function setWidth(columns: SongColumn[], id: string, width: number | null): SongColumn[] {
  return columns.map((c) => (c.id === id ? { ...c, width: width === null ? null : Math.max(MIN_WIDTH, Math.round(width)) } : c));
}
