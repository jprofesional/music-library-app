import { resolve } from 'node:path';
import { transaction, type DB } from './db.js';
import type { TagValue } from './metadata.js';

export interface Folder {
  id: number;
  path: string;
  added_at: string;
  track_count: number;
}

/** The library folders (FR-1), without those being removed. */
export function listFolders(db: DB): Folder[] {
  return db
    .prepare(
      `SELECT f.id, f.path, f.added_at, (SELECT count(*) FROM tracks t WHERE t.folder_id = f.id) AS track_count
       FROM folders f WHERE f.removed_at IS NULL ORDER BY f.path`,
    )
    .all() as unknown as Folder[];
}

/**
 * Adds a library folder. A folder being removed is simply kept: the songs not deleted yet are back at once, and the
 * next scan reads the others again.
 */
export function addFolder(db: DB, path: string): Folder {
  const abs = resolve(path);
  db.prepare('INSERT INTO folders(path) VALUES (?) ON CONFLICT(path) DO UPDATE SET removed_at = NULL').run(abs);
  return listFolders(db).find((f) => f.path === abs)!;
}

/**
 * Removes a library folder (BL-31). It is only marked here, which hides its songs everywhere at once; the songs are
 * deleted afterwards in the background, a chunk at a time (FolderRemoval), because deleting them all in one go held up
 * the app for 44 s at 250,000 songs. Returns false for an unknown folder.
 */
export function removeFolder(db: DB, id: number): boolean {
  return db.prepare("UPDATE folders SET removed_at = datetime('now') WHERE id = ? AND removed_at IS NULL").run(id).changes > 0;
}

/** Folders that were removed and still have songs to delete (or their own row). */
export function removedFolders(db: DB): { id: number; path: string }[] {
  return db.prepare('SELECT id, path FROM folders WHERE removed_at IS NOT NULL ORDER BY removed_at, id').all() as {
    id: number;
    path: string;
  }[];
}

/**
 * Deletes up to `limit` songs of a removed folder in one transaction, with the totals they leave. When none is left,
 * deletes the folder itself. Returns how many songs were deleted, or null when the folder is not being removed (any
 * more): it was added back meanwhile.
 */
export function deleteRemovedFolderSongs(db: DB, id: number, limit: number): number | null {
  return transaction(db, () => {
    if (!db.prepare('SELECT 1 FROM folders WHERE id = ? AND removed_at IS NOT NULL').get(id)) return null;
    const ids = (db.prepare('SELECT id FROM tracks WHERE folder_id = ? ORDER BY id LIMIT ?').all(id, limit) as { id: number }[]).map(
      (r) => r.id,
    );
    if (!ids.length) {
      db.prepare('DELETE FROM folders WHERE id = ?').run(id);
      return 0;
    }
    const json = JSON.stringify(ids);
    const changes = new AggregateChanges();
    recordRemovedTracks(db, changes, 'id IN (SELECT value FROM json_each(?))', [json]);
    db.prepare('DELETE FROM track_fts WHERE rowid IN (SELECT value FROM json_each(?))').run(json);
    db.prepare('DELETE FROM tracks WHERE id IN (SELECT value FROM json_each(?))').run(json); // tags and playlist entries cascade
    applyAggregateChanges(db, changes);
    return ids.length;
  });
}

/**
 * The condition (on tracks alias t) that leaves out the songs of removed folders, or null when no folder is being
 * removed, so that searches keep their usual plans then. Written as a set of song ids (built from the folder index)
 * rather than a test of each song's folder, so queries can still be answered from indexes alone: at 1M songs with a
 * quarter left out, counting albums takes 0.2 s instead of 4 s (reading every song's row).
 */
export function visibleSongsClause(db: DB): string | null {
  const hidden = (db.prepare('SELECT id FROM folders WHERE removed_at IS NOT NULL').all() as { id: number }[]).map((r) => r.id);
  return hidden.length ? `t.id NOT IN (SELECT id FROM tracks WHERE folder_id IN (${hidden.join(',')}))` : null;
}

export function albumKey(albumArtist: string | null, artist: string | null, album: string | null): string | null {
  if (!album?.trim()) return null;
  const who = (albumArtist ?? artist ?? '').trim().toLowerCase();
  return `${who}\u0000${album.trim().toLowerCase()}`;
}

/** Recomputes album stats and the list of known tag keys. Run after scans and deletions. */
export function rebuildAggregates(db: DB): void {
  transaction(db, () => {
    db.exec(`
      UPDATE albums SET
        track_count = (SELECT count(*) FROM tracks t WHERE t.album_id = albums.id),
        year = (SELECT min(t.year) FROM tracks t WHERE t.album_id = albums.id),
        cover_track_id = (SELECT t.id FROM tracks t WHERE t.album_id = albums.id
                          ORDER BY t.disc_no, t.track_no, t.filename LIMIT 1);
      DELETE FROM albums WHERE track_count = 0;
    `);
    storeTagKeyTotals(db, tagKeyTotals(db));
  });
}

export interface TagKeyTotal {
  key: string;
  track_count: number;
  numeric: number;
}

/**
 * Every tag name with its number of songs and whether all its values are numbers. Only reads, so it can run in a
 * worker (it is the slow part of a full recount: about 9 s for 13M tags).
 */
export function tagKeyTotals(db: DB): TagKeyTotal[] {
  // NOT INDEXED: reading the table in order is much faster than through an index here (9 s instead of 60 s for 13M
  // tags), because the index lacks num and would need a lookup per row.
  return db
    .prepare('SELECT key, count(DISTINCT track_id) AS track_count, sum(num IS NULL) = 0 AS numeric FROM tags NOT INDEXED GROUP BY key')
    .all() as unknown as TagKeyTotal[];
}

function storeTagKeyTotals(db: DB, totals: TagKeyTotal[]): void {
  db.exec('DELETE FROM tag_keys');
  const insert = db.prepare('INSERT INTO tag_keys(key, track_count, numeric) VALUES (?, ?, ?)');
  for (const t of totals) insert.run(t.key, t.track_count, t.numeric);
}

/**
 * rebuildAggregates without holding up other requests (full rescans): albums are recounted in chunks, and the tag
 * names are counted by `countTagKeys` (in a worker when there is one) before the result is stored in one short
 * transaction. Changes made meanwhile are not counted, so the caller runs it when no edit can run (after a scan).
 */
export async function rebuildAggregatesInChunks(db: DB, countTagKeys: () => Promise<TagKeyTotal[]>): Promise<void> {
  const changes = new AggregateChanges();
  for (const { id } of db.prepare('SELECT id FROM albums').all() as { id: number }[]) changes.albums.add(id);
  await applyAggregateChangesInChunks(db, changes);
  const totals = await countTagKeys();
  transaction(db, () => storeTagKeyTotals(db, totals));
}

/**
 * What a set of track writes changed in the totals kept by rebuildAggregates: the albums to recount, and per tag name
 * how many songs gained (+) or lost (-) it and whether text (non-numeric) values were added or removed.
 */
export class AggregateChanges {
  readonly albums = new Set<number>();
  readonly songDelta = new Map<string, number>();
  readonly textAdded = new Set<string>();
  readonly textRemoved = new Set<string>();

  /** Records one track write. `before` is null for a new track. */
  record(before: { albumId: number | null; tags: TagValue[] } | null, after: { albumId: number | null; tags: TagValue[] }): void {
    for (const albumId of [before?.albumId, after.albumId]) if (albumId != null) this.albums.add(albumId);
    const oldKeys = new Set(before?.tags.map((t) => t.key));
    const newKeys = new Set(after.tags.map((t) => t.key));
    for (const key of newKeys) if (!oldKeys.has(key)) this.songDelta.set(key, (this.songDelta.get(key) ?? 0) + 1);
    for (const key of oldKeys) if (!newKeys.has(key)) this.songDelta.set(key, (this.songDelta.get(key) ?? 0) - 1);
    for (const t of after.tags) if (t.num === null) this.textAdded.add(t.key);
    for (const t of before?.tags ?? []) if (t.num === null) this.textRemoved.add(t.key);
  }
}

/**
 * Records in `changes` the songs matching `where` (a condition on `tracks`), which are about to be removed: their
 * albums and tags. Call it in the same transaction, before deleting them.
 */
export function recordRemovedTracks(db: DB, changes: AggregateChanges, where: string, params: (number | string)[]): void {
  const rows = db
    .prepare(
      `SELECT t.id, t.album_id, g.key, g.value, g.num FROM tracks t LEFT JOIN tags g ON g.track_id = t.id
       WHERE t.${where} ORDER BY t.id`,
    )
    .all(...params) as { id: number; album_id: number | null; key: string | null; value: string; num: number | null }[];
  for (let i = 0; i < rows.length; ) {
    const { id, album_id } = rows[i];
    const tags: TagValue[] = [];
    for (; i < rows.length && rows[i].id === id; i++) if (rows[i].key !== null) tags.push(rows[i] as TagValue);
    changes.record({ albumId: album_id, tags }, { albumId: null, tags: [] });
  }
}

/** How many albums are recounted per transaction by applyAggregateChangesInChunks. */
const ALBUM_CHUNK = 2000;

/**
 * applyAggregateChanges for large sets (e.g. after a first scan): albums are recounted a few thousand at a time, each
 * chunk in its own transaction, and other requests get their turn in between.
 */
export async function applyAggregateChangesInChunks(db: DB, changes: AggregateChanges): Promise<void> {
  const albums = [...changes.albums];
  for (let i = 0; i < albums.length; i += ALBUM_CHUNK) {
    transaction(db, () => updateAlbums(db, albums.slice(i, i + ALBUM_CHUNK)));
    await new Promise((resolve) => setImmediate(resolve));
  }
  transaction(db, () => updateTagKeys(db, changes));
}

/**
 * Updates the album and tag-name totals for what `changes` recorded: the same results as rebuildAggregates, for the
 * touched albums and tag names only. Must run inside a transaction.
 */
export function applyAggregateChanges(db: DB, changes: AggregateChanges): void {
  updateAlbums(db, [...changes.albums]);
  updateTagKeys(db, changes);
}

function updateAlbums(db: DB, albumIds: number[]): void {
  if (albumIds.length) {
    const ids = JSON.stringify(albumIds);
    db.prepare(
      `UPDATE albums SET
         track_count = (SELECT count(*) FROM tracks t WHERE t.album_id = albums.id),
         year = (SELECT min(t.year) FROM tracks t WHERE t.album_id = albums.id),
         cover_track_id = (SELECT t.id FROM tracks t WHERE t.album_id = albums.id
                           ORDER BY t.disc_no, t.track_no, t.filename LIMIT 1)
       WHERE id IN (SELECT value FROM json_each(?))`,
    ).run(ids);
    db.prepare('DELETE FROM albums WHERE track_count = 0 AND id IN (SELECT value FROM json_each(?))').run(ids);
  }
}

function updateTagKeys(db: DB, changes: AggregateChanges): void {
  const addSongs = db.prepare(
    `INSERT INTO tag_keys(key, track_count, numeric) VALUES (?, ?, 1)
     ON CONFLICT(key) DO UPDATE SET track_count = track_count + excluded.track_count`,
  );
  for (const [key, delta] of changes.songDelta) if (delta !== 0) addSongs.run(key, delta);
  const removeEmpty = db.prepare('DELETE FROM tag_keys WHERE key = ? AND track_count <= 0');
  for (const key of changes.songDelta.keys()) removeEmpty.run(key);

  // A tag name is numeric while all its values are numbers. A new text value makes it text at once. When text values
  // were only removed, look for one that is left: found at once for text tags such as titles; reading every value
  // happens only when none is left, i.e. when the tag name really becomes numeric (e.g. a year written as text fixed).
  const setText = db.prepare('UPDATE tag_keys SET numeric = 0 WHERE key = ?');
  for (const key of changes.textAdded) setText.run(key);
  const recheck = db.prepare(
    `UPDATE tag_keys SET numeric = NOT EXISTS (SELECT 1 FROM tags WHERE key = ?1 AND num IS NULL)
     WHERE key = ?1 AND numeric = 0`,
  );
  for (const key of changes.textRemoved) if (!changes.textAdded.has(key)) recheck.run(key);
}
