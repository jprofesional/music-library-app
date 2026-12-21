// Folder filter (FR-18, ADR-6): the folder tree with song counts, finding folders by name, and the SQL that matches
// songs inside chosen folders. Folders are identified by their full path without a trailing separator ("key").
import { basename, sep } from 'node:path';
import type { SQLInputValue } from 'node:sqlite';
import type { DB } from './db.js';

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

interface DirRow {
  path: string;
  tracks: number;
}

function libraryKeys(db: DB): string[] {
  return (db.prepare('SELECT path FROM folders WHERE removed_at IS NULL ORDER BY path').all() as { path: string }[]).map((f) => folderKey(f.path));
}

/** The library folder a path is in (the longest one, if library folders are nested). */
function libraryOf(roots: string[], key: string): string | undefined {
  let best: string | undefined;
  for (const r of roots) if ((key === r || key.startsWith(r + sep)) && (best === undefined || r.length > best.length)) best = r;
  return best;
}

const byName = (a: FolderNode, b: FolderNode) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });

/** Counts for one folder, from the dirs rows below it. */
function nodeFor(db: DB, key: string, name: string, rel: string): FolderNode {
  const own = (db.prepare('SELECT tracks FROM dirs WHERE path = ?').get(key) as { tracks: number } | undefined)?.tracks ?? 0;
  const below = db.prepare('SELECT count(*) AS n, coalesce(sum(tracks), 0) AS songs FROM dirs WHERE path >= ? AND path < ?').get(
    ...inside(key),
  ) as { n: number; songs: number };
  return { path: key, name, rel, songs: own + below.songs, own, hasChildren: below.n > 0 };
}

/**
 * The folders inside `parent`, with their counts, sorted by name. Without a parent, the library folders.
 * Folders that only hold other folders (an artist folder with album folders) are included.
 */
export function listFolderChildren(db: DB, parent?: string): FolderNode[] {
  const roots = libraryKeys(db);
  if (parent === undefined) {
    return roots.map((r) => nodeFor(db, r, basename(r) || r || sep, ''));
  }
  const key = folderKey(parent);
  const root = libraryOf(roots, key);
  if (root === undefined) return [];
  const prefix = key + sep;
  const rows = db.prepare('SELECT path, tracks FROM dirs WHERE path >= ? AND path < ?').all(...inside(key)) as unknown as DirRow[];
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
  return [...children.values()].sort(byName);
}

/** Lowercase, without accents, so "rio" finds "Río". */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Folders whose own name contains the text (any depth, accents and case ignored), sorted by their path below the
 * library folder. At most `limit` results.
 */
export function findFolders(db: DB, text: string, limit = 100): FolderNode[] {
  const needle = fold(text.trim());
  if (!needle) return [];
  const roots = libraryKeys(db);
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
  return [...found]
    .slice(0, limit)
    .map(([key, { root }]) => {
      const rel = key.slice(root.length + sep.length);
      return nodeFor(db, key, rel.slice(rel.lastIndexOf(sep) + 1), rel);
    })
    .sort((a, b) => a.rel.localeCompare(b.rel, undefined, { numeric: true, sensitivity: 'base' }));
}
