import { transaction, type DB } from './db.js';
import type { TrackRow } from './search.js';

/** Songs of library folders being removed are hidden from playlists until they are deleted (BL-31). */
const VISIBLE = 't.folder_id IN (SELECT id FROM folders WHERE removed_at IS NULL)';

export interface Playlist {
  id: number;
  name: string;
  created_at: string;
  updated_at: string;
  track_count: number;
}

export function listPlaylists(db: DB): Playlist[] {
  return db
    .prepare(
      `SELECT p.id, p.name, p.created_at, p.updated_at,
         (SELECT count(*) FROM playlist_items i JOIN tracks t ON t.id = i.track_id
          WHERE i.playlist_id = p.id AND ${VISIBLE}) AS track_count
       FROM playlists p ORDER BY p.name COLLATE NOCASE`,
    )
    .all() as unknown as Playlist[];
}

export function createPlaylist(db: DB, name: string): Playlist {
  const { id } = db.prepare('INSERT INTO playlists(name) VALUES (?) RETURNING id').get(name.trim()) as { id: number };
  return listPlaylists(db).find((p) => p.id === id)!;
}

export function renamePlaylist(db: DB, id: number, name: string): boolean {
  return db.prepare("UPDATE playlists SET name = ?, updated_at = datetime('now') WHERE id = ?").run(name.trim(), id).changes > 0;
}

export function deletePlaylist(db: DB, id: number): boolean {
  return db.prepare('DELETE FROM playlists WHERE id = ?').run(id).changes > 0;
}

export function getPlaylist(db: DB, id: number): (Playlist & { items: (TrackRow & { item_id: number })[] }) | null {
  const playlist = listPlaylists(db).find((p) => p.id === id);
  if (!playlist) return null;
  const items = db
    .prepare(
      `SELECT i.id AS item_id, t.id, t.path, t.rel_path, t.filename, t.title, t.artist, t.album, t.album_artist,
         t.album_id, t.track_no, t.disc_no, t.year, t.genre, t.duration, t.format, t.bitrate
       FROM playlist_items i JOIN tracks t ON t.id = i.track_id
       WHERE i.playlist_id = ? AND ${VISIBLE} ORDER BY i.position`,
    )
    .all(id) as unknown as (TrackRow & { item_id: number })[];
  return { ...playlist, items };
}

/** Appends tracks to the end of a playlist. Unknown track ids are ignored. */
export function addToPlaylist(db: DB, id: number, trackIds: number[]): number {
  return transaction(db, () => {
    const { pos } = db.prepare('SELECT coalesce(max(position), 0) AS pos FROM playlist_items WHERE playlist_id = ?').get(id) as {
      pos: number;
    };
    const insert = db.prepare(
      'INSERT INTO playlist_items(playlist_id, track_id, position) SELECT ?, id, ? FROM tracks WHERE id = ?',
    );
    let added = 0;
    trackIds.forEach((trackId, i) => {
      added += Number(insert.run(id, pos + i + 1, trackId).changes);
    });
    db.prepare("UPDATE playlists SET updated_at = datetime('now') WHERE id = ?").run(id);
    return added;
  });
}

export function removeFromPlaylist(db: DB, id: number, itemId: number): boolean {
  return db.prepare('DELETE FROM playlist_items WHERE playlist_id = ? AND id = ?').run(id, itemId).changes > 0;
}

/** Reorders a playlist: itemIds is the complete list of item ids in the new order. */
export function reorderPlaylist(db: DB, id: number, itemIds: number[]): void {
  transaction(db, () => {
    const update = db.prepare('UPDATE playlist_items SET position = ? WHERE playlist_id = ? AND id = ?');
    itemIds.forEach((itemId, i) => update.run(i + 1, id, itemId));
  });
}
