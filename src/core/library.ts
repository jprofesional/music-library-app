import { relative, resolve } from 'node:path';
import { transaction, type DB } from './db.js';
import { searchText, type TagValue } from './metadata.js';
import { defaultProfile, enclosingFolder, hiddenFolderIds, isInside } from './profiles.js';

export interface Folder {
  id: number;
  path: string;
  added_at: string;
  track_count: number;
}

/**
 * A profile's library folders (FR-1), without those being removed. The song count includes the library folders inside
 * it (other profiles' nested folders), whose songs the profile also sees.
 */
export function listFolders(db: DB, profileId = defaultProfile(db)): Folder[] {
  const folders = db
    .prepare(
      `SELECT f.id, f.path, pf.added_at FROM profile_folders pf JOIN folders f ON f.id = pf.folder_id
       WHERE pf.profile_id = ? AND f.removed_at IS NULL ORDER BY f.path`,
    )
    .all(profileId) as unknown as Omit<Folder, 'track_count'>[];
  const all = db.prepare('SELECT f.id, f.path, (SELECT count(*) FROM tracks t WHERE t.folder_id = f.id) AS n FROM folders f').all() as {
    id: number;
    path: string;
    n: number;
  }[];
  return folders.map((f) => ({ ...f, track_count: all.filter((o) => isInside(o.path, f.path)).reduce((sum, o) => sum + o.n, 0) }));
}

/**
 * Adds a library folder to a profile. A folder another profile already has, or one being removed, is simply kept:
 * the songs not deleted yet are back at once, and the next scan reads the others again.
 */
export function addFolder(db: DB, path: string, profileId = defaultProfile(db)): Folder {
  const abs = resolve(path);
  transaction(db, () => {
    const { id } = db
      .prepare('INSERT INTO folders(path) VALUES (?) ON CONFLICT(path) DO UPDATE SET removed_at = NULL RETURNING id')
      .get(abs) as { id: number };
    db.prepare('INSERT INTO profile_folders(profile_id, folder_id) VALUES (?, ?) ON CONFLICT DO NOTHING').run(profileId, id);
  });
  return listFolders(db, profileId).find((f) => f.path === abs)!;
}

/**
 * Removes a library folder from a profile. While another profile has it, nothing else changes. Otherwise it is marked
 * as removed (BL-31), which hides its songs at once; afterwards, in the background (FolderRemoval), its songs move to
 * the library folder that contains it, if there is one, or are deleted, a chunk at a time, because deleting 250,000
 * songs in one go held up the app for 44 s. Returns false when the profile doesn't have the folder.
 */
export function removeFolder(db: DB, id: number, profileId = defaultProfile(db)): boolean {
  return transaction(db, () => {
    if (!db.prepare('DELETE FROM profile_folders WHERE profile_id = ? AND folder_id = ?').run(profileId, id).changes) return false;
    if (!db.prepare('SELECT 1 FROM profile_folders WHERE folder_id = ? LIMIT 1').get(id)) {
      db.prepare("UPDATE folders SET removed_at = datetime('now') WHERE id = ? AND removed_at IS NULL").run(id);
    }
    return true;
  });
}

/** Folders that were removed and still have songs to delete (or their own row). */
export function removedFolders(db: DB): { id: number; path: string }[] {
  return db.prepare('SELECT id, path FROM folders WHERE removed_at IS NOT NULL ORDER BY removed_at, id').all() as {
    id: number;
    path: string;
  }[];
}

/**
 * Takes up to `limit` songs out of a removed folder in one transaction: they move to the library folder that contains
 * it, if there is one (songs belong to the deepest library folder, so another profile's outer folder now has them, with
 * their playlist entries), or they are deleted, with the totals they leave. When none is left, deletes the folder
 * itself. Returns how many songs were taken out, or null when the folder is not being removed (any more): it was added
 * back meanwhile.
 */
export function deleteRemovedFolderSongs(db: DB, id: number, limit: number): number | null {
  return transaction(db, () => {
    const folder = db.prepare('SELECT path FROM folders WHERE id = ? AND removed_at IS NOT NULL').get(id) as { path: string } | undefined;
    if (!folder) return null;
    const ids = (db.prepare('SELECT id FROM tracks WHERE folder_id = ? ORDER BY id LIMIT ?').all(id, limit) as { id: number }[]).map(
      (r) => r.id,
    );
    if (!ids.length) {
      db.prepare('DELETE FROM folders WHERE id = ?').run(id);
      return 0;
    }
    const outer = enclosingFolder(db, folder.path);
    if (outer) {
      moveTracksToFolder(db, ids, outer);
      return ids.length;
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
 * Moves songs to another library folder (the deepest one that contains them, see profiles.ts): their folder, their path
 * relative to it and their search text, which includes that path. The files are not read again. Must run inside a
 * transaction.
 */
export function moveTracksToFolder(db: DB, ids: number[], folder: { id: number; path: string }): void {
  const row = db.prepare('SELECT path FROM tracks WHERE id = ?');
  const tags = db.prepare('SELECT key, value, num FROM tags WHERE track_id = ? ORDER BY rowid');
  const update = db.prepare('UPDATE tracks SET folder_id = ?, rel_path = ? WHERE id = ?');
  const deleteFts = db.prepare('DELETE FROM track_fts WHERE rowid = ?');
  const insertFts = db.prepare('INSERT INTO track_fts(rowid, text) VALUES (?, ?)');
  for (const id of ids) {
    const { path } = row.get(id) as { path: string };
    const relPath = relative(folder.path, path);
    update.run(folder.id, relPath, id);
    deleteFts.run(id);
    insertFts.run(id, searchText(relPath, tags.all(id) as unknown as TagValue[]));
  }
}

/**
 * The condition (on tracks alias t) that leaves out the songs a profile doesn't see (other profiles' library folders,
 * folders being removed), or null when it sees every song, so that searches keep their usual plans then. Written as a
 * set of song ids (built from the folder index) rather than a test of each song's folder, so queries can still be
 * answered from indexes alone: at 1M songs with a quarter left out, counting albums takes 0.2 s instead of 4 s (reading
 * every song's row). `song` is the song id's column in the query.
 */
export function visibleSongsClause(db: DB, profileId = defaultProfile(db), song = 't.id'): string | null {
  const hidden = hiddenFolderIds(db, profileId);
  return hidden.length ? `${song} NOT IN (SELECT id FROM tracks WHERE folder_id IN (${hidden.join(',')}))` : null;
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
