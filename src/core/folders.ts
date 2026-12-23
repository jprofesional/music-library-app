// Folder filter (FR-18, ADR-6): the folder tree with song counts, finding folders by name, and the SQL that matches
// songs inside chosen folders. Folders are identified by their full path without a trailing separator ("key").
import { basename, sep } from 'node:path';
import type { SQLInputValue } from 'node:sqlite';
import type { DB } from './db.js';
import { defaultProfile } from './profiles.js';
import type { SongCondition } from './search.js';

export interface FolderNode {
  /** Full path, without a trailing separator. This is the value stored in the filter. */
  path: string;
  /** Last part of the path (the full path is shown as a tooltip). */
  name: string;
  /** Path below its library folder ('' for the library folder itself), shown in search results. */
  rel: string;
  /** Songs in this folder and all its subfolders. */
  songs: number;
  /** Songs directly in this folder. */
  own: number;
  hasChildren: boolean;
}

const NEXT_SEP = String.fromCharCode(sep.charCodeAt(0) + 1);

/** A folder path as stored in the dirs table and in filters: no trailing separator ("/" becomes ""). */
export function folderKey(path: string): string {
  return path.endsWith(sep) ? path.slice(0, -1) : path;
}

/** Bounds of every path inside a folder: [key + separator, key + next character). Uses the unique path index. */
function inside(key: string): [string, string] {
  return [key + sep, key + NEXT_SEP];
}

/** SQL (for tracks alias t) matching songs in any of these folders, with or without their subfolders. */
export function folderClause(paths: string[], subfolders: boolean): { sql: string; params: SQLInputValue[] } {
  const parts: string[] = [];
  const params: SQLInputValue[] = [];
  for (const p of paths) {
    const key = folderKey(p);
    if (subfolders) {
      parts.push('(t.path >= ? AND t.path < ?)');
      params.push(...inside(key));
    } else {
      parts.push('t.dir = ?');
      params.push(key);
    }
  }
  if (!parts.length) return { sql: '0', params };
  return { sql: parts.length > 1 ? `(${parts.join(' OR ')})` : parts[0], params };
}

/**
 * SQL (on the song id column `song`) leaving out the songs in these folders, with or without their subfolders. A set of song ids
 * from the path or folder index, not a test of each song's row, so other indexes can still answer a query alone.
 */
export function excludedFoldersClause(paths: string[], subfolders: boolean, song = 't.id'): { sql: string; params: SQLInputValue[] } {
  const inFolders = folderClause(paths, subfolders);
  return { sql: `${song} NOT IN (SELECT t.id FROM tracks t WHERE ${inFolders.sql})`, params: inFolders.params };
}

interface DirRow {
  path: string;
  tracks: number;
}

/**
 * A profile's library folders, the roots of its folder tree (a folder inside another of its own is shown inside it).
 * Every song below them is one the profile sees (profiles.ts), so the counts from the dirs table are its own.
 */
function libraryKeys(db: DB, profileId: number): string[] {
  const keys = (
    db
      .prepare(
        `SELECT f.path FROM profile_folders pf JOIN folders f ON f.id = pf.folder_id
         WHERE pf.profile_id = ? AND f.removed_at IS NULL ORDER BY f.path`,
      )
      .all(profileId) as { path: string }[]
  ).map((f) => folderKey(f.path));
  return keys.filter((k) => !keys.some((other) => other !== k && (other === '' ? k.startsWith(sep) : k.startsWith(other + sep))));
}

/** The library folder a path is in (the longest one, if library folders are nested). */
function libraryOf(roots: string[], key: string): string | undefined {
  let best: string | undefined;
  for (const r of roots) if ((key === r || key.startsWith(r + sep)) && (best === undefined || r.length > best.length)) best = r;
  return best;
}

const byName = (a: FolderNode, b: FolderNode) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });

/** Songs in a folder: directly in it (own), and in it and all its subfolders (songs). */
type Count = (key: string) => { own: number; songs: number };

/** Counts of every song in the library, from the dirs table. */
function libraryCount(db: DB): Count {
  const own = db.prepare('SELECT tracks FROM dirs WHERE path = ?');
  const below = db.prepare('SELECT coalesce(sum(tracks), 0) AS songs FROM dirs WHERE path >= ? AND path < ?');
  return (key) => {
    const n = (own.get(key) as { tracks: number } | undefined)?.tracks ?? 0;
    return { own: n, songs: n + (below.get(...inside(key)) as { songs: number }).songs };
  };
}

/**
 * Songs per folder that meet `songs` (e.g. a search), like the dirs rows; only the folders below `parent` when given.
 * Reads the folder index in order and checks each song against the condition: at 1M songs 0.1-0.4 s whatever the
 * search, where SQLite's own plan read every matching song's row and took 4.7 s for a text found in 77,000 folders.
 */
function dirsIn(db: DB, songs: SongCondition, parent?: string): DirRow[] {
  const range = parent === undefined ? '' : 't.dir >= ? AND t.dir < ? AND';
  return db
    .prepare(`SELECT t.dir AS path, count(*) AS tracks FROM tracks t INDEXED BY tracks_dir WHERE ${range} ${songs.sql} GROUP BY t.dir`)
    .all(...(parent === undefined ? [] : inside(parent)), ...songs.params) as unknown as DirRow[];
}

/** Counts of the songs that meet `songs`, for any folder: one query, then looked up in memory. */
function countWithin(db: DB, songs: SongCondition): Count {
  const rows = dirsIn(db, songs).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const sums = [0];
  for (const r of rows) sums.push(sums[sums.length - 1] + r.tracks);
  // Index of the first row whose path is not below `bound` (rows and bounds compared the same way, in JavaScript).
  const firstFrom = (bound: string) => {
    let lo = 0;
    let hi = rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (rows[mid].path < bound) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return (key) => {
    const at = firstFrom(key);
    const own = rows[at]?.path === key ? rows[at].tracks : 0;
    const [from, to] = inside(key).map(firstFrom);
    return { own, songs: own + sums[to] - sums[from] };
  };
}

/** A folder with its counts; whether it has subfolders comes from the whole library, so the tree is the same. */
function nodeFor(db: DB, count: Count, key: string, name: string, rel: string): FolderNode {
  const sub = db.prepare('SELECT 1 FROM dirs WHERE path >= ? AND path < ? LIMIT 1').get(...inside(key));
  return { path: key, name, rel, ...count(key), hasChildren: !!sub };
}

/** The folders directly inside `key` and their counts, from dirs rows below it. */
function childrenOf(rows: DirRow[], key: string, root: string): Map<string, FolderNode> {
  const prefix = key + sep;
  const children = new Map<string, FolderNode>();
  for (const row of rows) {
    const rest = row.path.slice(prefix.length);
    const cut = rest.indexOf(sep);
    const name = cut === -1 ? rest : rest.slice(0, cut);
    const childKey = prefix + name;
    let node = children.get(childKey);
    if (!node) {
      node = { path: childKey, name, rel: childKey.slice(root.length + sep.length), songs: 0, own: 0, hasChildren: false };
      children.set(childKey, node);
    }
    node.songs += row.tracks;
    if (cut === -1) node.own += row.tracks;
    else node.hasChildren = true;
  }
  return children;
}

/**
 * The folders inside `parent`, with their counts, sorted by name. Without a parent, the library folders.
 * Folders that only hold other folders (an artist folder with album folders) are included.
 * With `songs` (the songs of a search, FR-19), only those songs are counted; the folders listed stay the same.
 */
export function listFolderChildren(
  db: DB,
  parent?: string,
  songs?: SongCondition | null,
  profileId = defaultProfile(db),
): FolderNode[] {
  const roots = libraryKeys(db, profileId);
  if (parent === undefined) {
    const count = songs ? countWithin(db, songs) : libraryCount(db);
    return roots.map((r) => nodeFor(db, count, r, basename(r) || r || sep, ''));
  }
  const key = folderKey(parent);
  const root = libraryOf(roots, key);
  if (root === undefined) return [];
  const rows = db.prepare('SELECT path, tracks FROM dirs WHERE path >= ? AND path < ?').all(...inside(key)) as unknown as DirRow[];
  const children = childrenOf(rows, key, root);
  if (songs) {
    const counted = childrenOf(dirsIn(db, songs, key), key, root);
    for (const node of children.values()) {
      node.songs = counted.get(node.path)?.songs ?? 0;
      node.own = counted.get(node.path)?.own ?? 0;
    }
  }
  return [...children.values()].sort(byName);
}

/** Lowercase, without accents, so "rio" finds "Río". */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Folders whose own name contains the text (any depth, accents and case ignored), sorted by their path below the
 * library folder. At most `limit` results. With `songs`, only those songs are counted (as in listFolderChildren).
 */
export function findFolders(
  db: DB,
  text: string,
  limit = 100,
  songs?: SongCondition | null,
  profileId = defaultProfile(db),
): FolderNode[] {
  const needle = fold(text.trim());
  if (!needle) return [];
  const roots = libraryKeys(db, profileId);
  const found = new Map<string, { root: string }>();
  const rows = db.prepare('SELECT path FROM dirs ORDER BY path').all() as { path: string }[];
  for (const { path } of rows) {
    const root = libraryOf(roots, path);
    if (root === undefined || path === root) continue;
    // Every folder between the library folder and this one is a candidate (it may hold no songs directly).
    const parts = path.slice(root.length + sep.length).split(sep);
    let key = root;
    for (const part of parts) {
      key = key + sep + part;
      if (!found.has(key) && fold(part).includes(needle)) found.set(key, { root });
    }
    if (found.size >= limit) break;
  }
  if (!found.size) return [];
  const count = songs ? countWithin(db, songs) : libraryCount(db);
  return [...found]
    .slice(0, limit)
    .map(([key, { root }]) => {
      const rel = key.slice(root.length + sep.length);
      return nodeFor(db, count, key, rel.slice(rel.lastIndexOf(sep) + 1), rel);
    })
    .sort((a, b) => a.rel.localeCompare(b.rel, undefined, { numeric: true, sensitivity: 'base' }));
}
