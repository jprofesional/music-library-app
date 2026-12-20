import { resolve } from 'node:path';
import { transaction, type DB } from './db.js';
import type { TagValue } from './metadata.js';

export interface Folder {
  id: number;
  path: string;
  added_at: string;
  track_count: number;
}

export function listFolders(db: DB): Folder[] {
  return db
    .prepare(
      `SELECT f.id, f.path, f.added_at, (SELECT count(*) FROM tracks t WHERE t.folder_id = f.id) AS track_count
       FROM folders f ORDER BY f.path`,
    )
    .all() as unknown as Folder[];
}

export function addFolder(db: DB, path: string): Folder {
  const abs = resolve(path);
  db.prepare('INSERT INTO folders(path) VALUES (?) ON CONFLICT(path) DO NOTHING').run(abs);
  return listFolders(db).find((f) => f.path === abs)!;
}

export function removeFolder(db: DB, id: number): void {
  transaction(db, () => {
    db.prepare('DELETE FROM track_fts WHERE rowid IN (SELECT id FROM tracks WHERE folder_id = ?)').run(id);
    db.prepare('DELETE FROM folders WHERE id = ?').run(id); // tracks + tags cascade
  });
  rebuildAggregates(db);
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
      DELETE FROM tag_keys;
      INSERT INTO tag_keys(key, track_count, numeric)
        SELECT key, count(DISTINCT track_id), sum(num IS NULL) = 0 FROM tags GROUP BY key;
    `);
  });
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
 * Updates the album and tag-name totals for what `changes` recorded: the same results as rebuildAggregates, for the
 * touched albums and tag names only. Must run inside a transaction.
 */
export function applyAggregateChanges(db: DB, changes: AggregateChanges): void {
  if (changes.albums.size) {
    const ids = JSON.stringify([...changes.albums]);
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

  const addSongs = db.prepare(
    `INSERT INTO tag_keys(key, track_count, numeric) VALUES (?, ?, 1)
     ON CONFLICT(key) DO UPDATE SET track_count = track_count + excluded.track_count`,
  );
  for (const [key, delta] of changes.songDelta) if (delta !== 0) addSongs.run(key, delta);
  const removeEmpty = db.prepare('DELETE FROM tag_keys WHERE key = ? AND track_count <= 0');
  for (const key of changes.songDelta.keys()) removeEmpty.run(key);

  // A tag name is numeric while all its values are numbers. A new text value makes it text at once; when text values
  // were only removed, count again (two index-only counts, and rare: e.g. fixing a year written as text).
  const setText = db.prepare('UPDATE tag_keys SET numeric = 0 WHERE key = ?');
  for (const key of changes.textAdded) setText.run(key);
  const recheck = db.prepare(
    `UPDATE tag_keys SET numeric = (SELECT count(*) FROM tags WHERE key = ?1)
                                 = (SELECT count(*) FROM tags WHERE key = ?1 AND num IS NOT NULL)
     WHERE key = ?1 AND numeric = 0`,
  );
  for (const key of changes.textRemoved) if (!changes.textAdded.has(key)) recheck.run(key);
}
