// Playlists belong to a working profile (BL-18). Songs the profile doesn't see (another profile's library folders, a
// folder being removed: BL-31) are left out of its playlists.
import { transaction, type DB } from './db.js';
import { visibleSongsClause } from './library.js';
import { defaultProfile } from './profiles.js';
import type { TrackRow } from './search.js';

const visible = (db: DB, profileId: number) => {
  const clause = visibleSongsClause(db, profileId);
  return clause ? `AND ${clause}` : '';
};

/** Whether the playlist exists and belongs to the profile. */
const owns = (db: DB, profileId: number, id: number) =>
  !!db.prepare('SELECT 1 FROM playlists WHERE id = ? AND profile_id = ?').get(id, profileId);

export interface Playlist {
  id: number;
  name: string;
  created_at: string;
  updated_at: string;
  track_count: number;
}

export function listPlaylists(db: DB, profileId = defaultProfile(db)): Playlist[] {
  return db
    .prepare(
      `SELECT p.id, p.name, p.created_at, p.updated_at,
         (SELECT count(*) FROM playlist_items i JOIN tracks t ON t.id = i.track_id
          WHERE i.playlist_id = p.id ${visible(db, profileId)}) AS track_count
       FROM playlists p WHERE p.profile_id = ? ORDER BY p.name COLLATE NOCASE`,
    )
    .all(profileId) as unknown as Playlist[];
}

export function createPlaylist(db: DB, name: string, profileId = defaultProfile(db)): Playlist {
  const { id } = db.prepare('INSERT INTO playlists(name, profile_id) VALUES (?, ?) RETURNING id').get(name.trim(), profileId) as {
    id: number;
  };
  return listPlaylists(db, profileId).find((p) => p.id === id)!;
}

export function renamePlaylist(db: DB, id: number, name: string, profileId = defaultProfile(db)): boolean {
  return (
    db.prepare("UPDATE playlists SET name = ?, updated_at = datetime('now') WHERE id = ? AND profile_id = ?").run(name.trim(), id, profileId)
      .changes > 0
  );
}

export function deletePlaylist(db: DB, id: number, profileId = defaultProfile(db)): boolean {
  return db.prepare('DELETE FROM playlists WHERE id = ? AND profile_id = ?').run(id, profileId).changes > 0;
}

export function getPlaylist(
  db: DB,
  id: number,
  profileId = defaultProfile(db),
): (Playlist & { items: (TrackRow & { item_id: number })[] }) | null {
  const playlist = listPlaylists(db, profileId).find((p) => p.id === id);
  if (!playlist) return null;
  const items = db
    .prepare(
      `SELECT i.id AS item_id, t.id, t.path, t.rel_path, t.filename, t.title, t.artist, t.album, t.album_artist,
         t.album_id, t.track_no, t.disc_no, t.year, t.genre, t.duration, t.format, t.bitrate,
         t.locked
       FROM playlist_items i JOIN tracks t ON t.id = i.track_id
       WHERE i.playlist_id = ? ${visible(db, profileId)} ORDER BY i.position`,
    )
    .all(id) as unknown as (TrackRow & { item_id: number })[];
  return { ...playlist, items };
}

/** Appends tracks to the end of a playlist. Unknown track ids are ignored; nothing is added to another profile's. */
export function addToPlaylist(db: DB, id: number, trackIds: number[], profileId = defaultProfile(db)): number {
  return transaction(db, () => {
    if (!owns(db, profileId, id)) return 0;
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

export function removeFromPlaylist(db: DB, id: number, itemId: number, profileId = defaultProfile(db)): boolean {
  return owns(db, profileId, id) && db.prepare('DELETE FROM playlist_items WHERE playlist_id = ? AND id = ?').run(id, itemId).changes > 0;
}

/** Reorders a playlist: itemIds is the complete list of item ids in the new order. */
export function reorderPlaylist(db: DB, id: number, itemIds: number[], profileId = defaultProfile(db)): void {
  transaction(db, () => {
    if (!owns(db, profileId, id)) return;
    const update = db.prepare('UPDATE playlist_items SET position = ? WHERE playlist_id = ? AND id = ?');
    itemIds.forEach((itemId, i) => update.run(i + 1, id, itemId));
  });
}
