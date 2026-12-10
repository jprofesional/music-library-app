import { opendir, stat } from 'node:fs/promises';
import { join, relative, basename } from 'node:path';
import { transaction, type DB } from './db.js';
import { albumKey, listFolders, rebuildAggregates } from './library.js';
import { isAudioFile, readMetadata, searchText, type ExtractedMetadata } from './metadata.js';

/** Machine-readable scan phase; the UI translates it. */
export type ScanPhase = '' | 'scanning' | 'cleaning' | 'aggregating' | 'done' | 'failed';

/** Error codes the UI translates. READ_FAILED / SCAN_FAILED carry the original (technical) message as detail. */
export type ScanErrorCode = 'FOLDER_MISSING' | 'FOLDER_UNREADABLE' | 'READ_FAILED' | 'SCAN_FAILED';

export interface ScanError {
  path: string;
  code: ScanErrorCode;
  message: string;
}

export interface ScanStatus {
  state: 'idle' | 'running';
  full: boolean;
  phase: ScanPhase;
  /** Library folder being processed (while running). */
  folder: string | null;
  filesFound: number;
  processed: number;
  added: number;
  updated: number;
  unchanged: number;
  removed: number;
  errors: ScanError[];
  startedAt: string | null;
  finishedAt: string | null;
}

const MAX_ERRORS_KEPT = 200;
const CONCURRENCY = 8;
const BATCH_SIZE = 200;

interface Parsed {
  path: string;
  relPath: string;
  folderId: number;
  size: number;
  mtime: number;
  existingId: number | null;
  meta: ExtractedMetadata | null;
  error: string | null;
}

function idleStatus(): ScanStatus {
  return {
    state: 'idle', full: false, phase: '', folder: null, filesFound: 0, processed: 0, added: 0, updated: 0, unchanged: 0,
    removed: 0, errors: [], startedAt: null, finishedAt: null,
  };
}

/**
 * Walks every library folder, reads metadata of new/changed files and removes deleted ones.
 * Incremental by default: files whose size and mtime did not change are not re-read.
 * A folder that is missing (e.g. unplugged drive) is skipped entirely, so its tracks and playlist
 * entries are kept instead of being deleted.
 */
export class Scanner {
  private status: ScanStatus = idleStatus();
  private running: Promise<ScanStatus> | null = null;

  constructor(private readonly db: DB) {}

  getStatus(): ScanStatus {
    return { ...this.status, errors: [...this.status.errors] };
  }

  /** Starts a scan in the background; returns the running scan if one is already in progress. */
  start(full = false): Promise<ScanStatus> {
    if (!this.running) {
      this.running = this.run(full).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async run(full: boolean): Promise<ScanStatus> {
    const s: ScanStatus = (this.status = { ...idleStatus(), state: 'running', full, startedAt: new Date().toISOString() });
    const scanId = Date.now();
    const db = this.db;

    const findTrack = db.prepare('SELECT id, size, mtime FROM tracks WHERE path = ?');
    const touch = db.prepare('UPDATE tracks SET scan_id = ? WHERE id = ?');
    const insertTrack = db.prepare(`
      INSERT INTO tracks(folder_id, path, rel_path, filename, size, mtime, format, duration, bitrate, title, artist,
        album, album_artist, album_id, track_no, disc_no, year, genre, scan_id, error)
      VALUES ($folder_id, $path, $rel_path, $filename, $size, $mtime, $format, $duration, $bitrate, $title, $artist,
        $album, $album_artist, $album_id, $track_no, $disc_no, $year, $genre, $scan_id, $error)
      RETURNING id`);
    const updateTrack = db.prepare(`
      UPDATE tracks SET folder_id=$folder_id, rel_path=$rel_path, filename=$filename, size=$size, mtime=$mtime,
        format=$format, duration=$duration, bitrate=$bitrate, title=$title, artist=$artist, album=$album,
        album_artist=$album_artist, album_id=$album_id, track_no=$track_no, disc_no=$disc_no, year=$year,
        genre=$genre, scan_id=$scan_id, error=$error
      WHERE id = $id`);
    const deleteTags = db.prepare('DELETE FROM tags WHERE track_id = ?');
    const insertTag = db.prepare('INSERT INTO tags(track_id, key, value, num) VALUES (?, ?, ?, ?)');
    const deleteFts = db.prepare('DELETE FROM track_fts WHERE rowid = ?');
    const insertFts = db.prepare('INSERT INTO track_fts(rowid, text) VALUES (?, ?)');
    const findAlbum = db.prepare('SELECT id FROM albums WHERE album_key = ?');
    const insertAlbum = db.prepare('INSERT INTO albums(album_key, name, artist) VALUES (?, ?, ?) RETURNING id');

    const albumCache = new Map<string, number>();
    const albumIdFor = (m: ExtractedMetadata): number | null => {
      const key = albumKey(m.albumArtist, m.artist, m.album);
      if (!key) return null;
      let id = albumCache.get(key);
      if (id === undefined) {
        const row = findAlbum.get(key) as { id: number } | undefined;
        id = row ? row.id : (insertAlbum.get(key, m.album!.trim(), m.albumArtist ?? m.artist ?? null) as { id: number }).id;
        albumCache.set(key, id);
      }
      return id;
    };

    let pendingWrites: Parsed[] = [];
    let pendingTouches: number[] = [];

    const flush = () => {
      if (!pendingWrites.length && !pendingTouches.length) return;
      const writes = pendingWrites;
      const touches = pendingTouches;
      pendingWrites = [];
      pendingTouches = [];
      transaction(db, () => {
        for (const id of touches) touch.run(scanId, id);
        for (const p of writes) {
          const m = p.meta;
          const params = {
            folder_id: p.folderId, path: p.path, rel_path: p.relPath, filename: basename(p.path), size: p.size,
            mtime: p.mtime, format: m?.format ?? null, duration: m?.duration ?? null, bitrate: m?.bitrate ?? null,
            title: m?.title ?? null, artist: m?.artist ?? null, album: m?.album ?? null,
            album_artist: m?.albumArtist ?? null, album_id: m ? albumIdFor(m) : null, track_no: m?.trackNo ?? null,
            disc_no: m?.discNo ?? null, year: m?.year ?? null, genre: m?.genre ?? null, scan_id: scanId,
            error: p.error,
          };
          let id: number;
          if (p.existingId !== null) {
            id = p.existingId;
            const { path: _unusedPath, ...updateParams } = params; // node:sqlite rejects unknown named params
            updateTrack.run({ ...updateParams, id });
            deleteTags.run(id);
            deleteFts.run(id);
            s.updated++;
          } else {
            id = (insertTrack.get(params) as { id: number }).id;
            s.added++;
          }
          const tags = m?.tags ?? [];
          for (const t of tags) insertTag.run(id, t.key, t.value, t.num);
          insertFts.run(id, searchText(p.relPath, tags));
        }
      });
    };

    try {
      for (const folder of listFolders(db)) {
        s.phase = 'scanning';
        s.folder = folder.path;
        const rootOk = await stat(folder.path).then((st) => st.isDirectory()).catch(() => false);
        if (!rootOk) {
          this.addError(folder.path, 'FOLDER_MISSING', 'Folder not found or not readable; skipped (existing tracks kept)');
          continue;
        }

        const active = new Set<Promise<void>>();
        const handleFile = async (path: string) => {
          const st = await stat(path);
          const existing = findTrack.get(path) as { id: number; size: number; mtime: number } | undefined;
          const mtime = Math.floor(st.mtimeMs);
          if (!full && existing && existing.size === st.size && existing.mtime === mtime) {
            pendingTouches.push(existing.id);
            s.unchanged++;
          } else {
            let meta: ExtractedMetadata | null = null;
            let error: string | null = null;
            try {
              meta = await readMetadata(path);
            } catch (err) {
              error = err instanceof Error ? err.message : String(err);
              this.addError(path, 'READ_FAILED', error);
            }
            pendingWrites.push({
              path, relPath: relative(folder.path, path), folderId: folder.id, size: st.size, mtime,
              existingId: existing?.id ?? null, meta, error,
            });
          }
          s.processed++;
          if (pendingWrites.length >= BATCH_SIZE || pendingTouches.length >= BATCH_SIZE * 10) flush();
        };

        for await (const file of walk(folder.path, (p, e) => this.addError(p, 'FOLDER_UNREADABLE', e))) {
          s.filesFound++;
          const p = handleFile(file).catch((err) => {
            s.processed++;
            this.addError(file, 'READ_FAILED', err instanceof Error ? err.message : String(err));
          });
          active.add(p);
          p.finally(() => active.delete(p));
          if (active.size >= CONCURRENCY) await Promise.race(active);
        }
        await Promise.all(active);
        flush();

        // Remove tracks of this folder that were not seen in this scan.
        s.phase = 'cleaning';
        transaction(db, () => {
          db.prepare('DELETE FROM track_fts WHERE rowid IN (SELECT id FROM tracks WHERE folder_id = ? AND scan_id <> ?)').run(folder.id, scanId);
          const res = db.prepare('DELETE FROM tracks WHERE folder_id = ? AND scan_id <> ?').run(folder.id, scanId);
          s.removed += Number(res.changes);
        });
      }
      s.phase = 'aggregating';
      s.folder = null;
      rebuildAggregates(db);
      s.phase = 'done';
    } catch (err) {
      s.phase = 'failed';
      this.addError('', 'SCAN_FAILED', err instanceof Error ? err.message : String(err));
    } finally {
      s.state = 'idle';
      s.finishedAt = new Date().toISOString();
    }
    return this.getStatus();
  }

  private addError(path: string, code: ScanErrorCode, message: string) {
    if (this.status.errors.length < MAX_ERRORS_KEPT) this.status.errors.push({ path, code, message });
  }
}

/** Recursively yields audio files. Hidden entries are skipped; symlinked folders are not followed. */
async function* walk(dir: string, onError: (path: string, message: string) => void): AsyncGenerator<string> {
  let handle;
  try {
    handle = await opendir(dir);
  } catch (err) {
    onError(dir, err instanceof Error ? err.message : String(err));
    return;
  }
  for await (const entry of handle) {
    if (entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full, onError);
    else if (entry.isFile() && isAudioFile(entry.name)) yield full;
  }
}
