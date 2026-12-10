import { resolve } from 'node:path';
import { transaction, type DB } from './db.js';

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
