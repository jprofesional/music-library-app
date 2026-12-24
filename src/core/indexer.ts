// Writes one file's metadata into the database (tracks, tags, full-text index, album link).
// Used by the scanner, and by the editor to refresh files right after they were changed.
import { stat } from 'node:fs/promises';
import { basename, relative } from 'node:path';
import type { StatementSync } from 'node:sqlite';
import { transaction, type DB } from './db.js';
import { AggregateChanges, albumKey, applyAggregateChanges } from './library.js';
import { readMetadata, searchText, type ExtractedMetadata, type TagValue } from './metadata.js';

export interface ParsedFile {
  path: string;
  relPath: string;
  folderId: number;
  size: number;
  mtime: number;
  existingId: number | null;
  meta: ExtractedMetadata | null;
  error: string | null;
}

export class TrackIndexer {
  private readonly insertTrack: StatementSync;
  private readonly updateTrack: StatementSync;
  private readonly deleteTags: StatementSync;
  private readonly insertTag: StatementSync;
  private readonly deleteFts: StatementSync;
  private readonly insertFts: StatementSync;
  private readonly findAlbum: StatementSync;
  private readonly insertAlbum: StatementSync;
  private readonly storedTrack: StatementSync;
  private readonly storedTags: StatementSync;
  private readonly touchTrack: StatementSync;
  private readonly albumCache = new Map<string, number>();

  /**
   * @param changes when given, collects the albums and tag names that each write changes, so their totals can be
   *   updated afterwards with applyAggregateChanges (used for edits; a scan recalculates everything at the end).
   */
  constructor(db: DB, private readonly changes?: AggregateChanges) {
    this.insertTrack = db.prepare(`
      INSERT INTO tracks(folder_id, path, rel_path, filename, size, mtime, format, duration, bitrate, title, artist,
        album, album_artist, album_id, track_no, disc_no, year, genre, locked, scan_id, error, added_at)
      VALUES ($folder_id, $path, $rel_path, $filename, $size, $mtime, $format, $duration, $bitrate, $title, $artist,
        $album, $album_artist, $album_id, $track_no, $disc_no, $year, $genre, $locked, $scan_id, $error, unixepoch())
      RETURNING id`);
    this.updateTrack = db.prepare(`
      UPDATE tracks SET folder_id=$folder_id, path=$path, rel_path=$rel_path, filename=$filename, size=$size,
        mtime=$mtime, format=$format, duration=$duration, bitrate=$bitrate, title=$title, artist=$artist, album=$album,
        album_artist=$album_artist, album_id=$album_id, track_no=$track_no, disc_no=$disc_no, year=$year,
        genre=$genre, locked=$locked, scan_id=$scan_id, error=$error
      WHERE id = $id`);
    this.deleteTags = db.prepare('DELETE FROM tags WHERE track_id = ?');
    this.insertTag = db.prepare('INSERT INTO tags(track_id, key, value, num) VALUES (?, ?, ?, ?)');
    this.deleteFts = db.prepare('DELETE FROM track_fts WHERE rowid = ?');
    this.insertFts = db.prepare('INSERT INTO track_fts(rowid, text) VALUES (?, ?)');
    this.findAlbum = db.prepare('SELECT id FROM albums WHERE album_key = ?');
    this.insertAlbum = db.prepare('INSERT INTO albums(album_key, name, artist) VALUES (?, ?, ?) RETURNING id');
    this.storedTrack = db.prepare('SELECT * FROM tracks WHERE id = ?');
    this.storedTags = db.prepare('SELECT key, value, num FROM tags WHERE track_id = ? ORDER BY rowid');
    this.touchTrack = db.prepare('UPDATE tracks SET size=$size, mtime=$mtime, scan_id=$scan_id WHERE id = $id');
  }

  /** The stored track and its tags, or null if there is no such track. */
  private stored(id: number): { row: Record<string, unknown>; tags: TagValue[] } | null {
    const row = this.storedTrack.get(id) as Record<string, unknown> | undefined;
    return row ? { row, tags: this.storedTags.all(id) as unknown as TagValue[] } : null;
  }

  /** Whether the stored track already has these values and tags (size, date and scan id aside). */
  private static isSame(stored: { row: Record<string, unknown>; tags: TagValue[] }, params: Record<string, unknown>, tags: TagValue[]): boolean {
    for (const [k, v] of Object.entries(params)) {
      if (k === 'scan_id' || k === 'size' || k === 'mtime') continue;
      if ((stored.row[k] ?? null) !== (v ?? null)) return false;
    }
    return (
      stored.tags.length === tags.length &&
      stored.tags.every((s, i) => s.key === tags[i].key && s.value === tags[i].value && s.num === (tags[i].num ?? null))
    );
  }

  private albumIdFor(m: ExtractedMetadata): number | null {
    const key = albumKey(m.albumArtist, m.artist, m.album);
    if (!key) return null;
    let id = this.albumCache.get(key);
    if (id === undefined) {
      const row = this.findAlbum.get(key) as { id: number } | undefined;
      id = row ? row.id : (this.insertAlbum.get(key, m.album!.trim(), m.albumArtist ?? m.artist ?? null) as { id: number }).id;
      this.albumCache.set(key, id);
    }
    return id;
  }

  /**
   * Inserts or updates one track. Must run inside a transaction. Returns whether it was added, updated, or read again
   * with nothing different (a full rescan of an unchanged file).
   */
  write(p: ParsedFile, scanId: number): 'added' | 'updated' | 'unchanged' {
    const m = p.meta;
    const params = {
      folder_id: p.folderId, path: p.path, rel_path: p.relPath, filename: basename(p.path), size: p.size,
      mtime: p.mtime, format: m?.format ?? null, duration: m?.duration ?? null, bitrate: m?.bitrate ?? null,
      title: m?.title ?? null, artist: m?.artist ?? null, album: m?.album ?? null,
      album_artist: m?.albumArtist ?? null, album_id: m ? this.albumIdFor(m) : null, track_no: m?.trackNo ?? null,
      disc_no: m?.discNo ?? null, year: m?.year ?? null, genre: m?.genre ?? null, locked: m?.locked ? 1 : 0,
      scan_id: scanId,
      error: p.error,
    };
    const tags = m?.tags ?? [];
    let id: number;
    let result: 'added' | 'updated';
    let before: { albumId: number | null; tags: TagValue[] } | null = null;
    if (p.existingId !== null) {
      id = p.existingId;
      const stored = this.stored(id);
      if (stored && TrackIndexer.isSame(stored, params, tags)) {
        this.touchTrack.run({ id, size: p.size, mtime: p.mtime, scan_id: scanId });
        return 'unchanged';
      }
      if (stored) before = { albumId: (stored.row.album_id as number | null) ?? null, tags: stored.tags };
      this.updateTrack.run({ ...params, id });
      this.deleteTags.run(id);
      this.deleteFts.run(id);
      result = 'updated';
    } else {
      id = (this.insertTrack.get(params) as { id: number }).id;
      result = 'added';
    }
    for (const t of tags) this.insertTag.run(id, t.key, t.value, t.num);
    this.insertFts.run(id, searchText(p.relPath, tags));
    this.changes?.record(before, { albumId: params.album_id, tags });
    return result;
  }
}

/**
 * Re-reads tracks from disk and updates the database (e.g. after an edit or a rename), then refreshes albums and
 * tag lists. The tracks keep their ID, so playlists are unaffected. Returns the IDs that could not be re-read.
 */
export async function reindexTracks(db: DB, trackIds: number[]): Promise<number[]> {
  const rows = db
    .prepare(
      `SELECT t.id, t.path, t.folder_id, t.scan_id, f.path AS root FROM tracks t JOIN folders f ON f.id = t.folder_id
       WHERE t.id IN (SELECT value FROM json_each(?))`,
    )
    .all(JSON.stringify(trackIds)) as { id: number; path: string; folder_id: number; scan_id: number; root: string }[];
  const parsed: (ParsedFile & { scanId: number })[] = [];
  const failed: number[] = [];
  for (const row of rows) {
    try {
      const st = await stat(row.path);
      let meta: ExtractedMetadata | null = null;
      let error: string | null = null;
      try {
        meta = await readMetadata(row.path);
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      }
      // Can't be read now (e.g. cloud storage not answering): keep what the library has instead of emptying it.
      if (!meta) {
        failed.push(row.id);
        continue;
      }
      parsed.push({
        path: row.path, relPath: relative(row.root, row.path), folderId: row.folder_id, size: st.size,
        mtime: Math.floor(st.mtimeMs), existingId: row.id, meta, error, scanId: row.scan_id,
      });
    } catch {
      failed.push(row.id);
    }
  }
  storeRereadTracks(db, parsed);
  return failed;
}

/**
 * Stores tracks that were read again (by reindexTracks, or by the benchmark) and updates the totals of the albums and
 * tag names they touch, in the same transaction. Only those are recalculated, not the whole library (NFR-12).
 */
export function storeRereadTracks(db: DB, parsed: (ParsedFile & { scanId: number })[]): void {
  const changes = new AggregateChanges();
  const indexer = new TrackIndexer(db, changes);
  transaction(db, () => {
    for (const p of parsed) indexer.write(p, p.scanId);
    applyAggregateChanges(db, changes);
  });
}
