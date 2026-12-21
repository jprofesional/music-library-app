import { opendir, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { analyze, hasStatistics, statisticsEstimated, transaction, type DB } from './db.js';
import { TrackIndexer, type ParsedFile } from './indexer.js';
import {
  AggregateChanges, applyAggregateChangesInChunks, moveTracksToFolder, rebuildAggregatesInChunks, recordRemovedTracks,
  tagKeyTotals,
} from './library.js';
import { defaultProfile, foldersToScan, libraryFoldersInside } from './profiles.js';
import type { ReadPool } from './read-pool.js';
import { isAudioFile, readMetadata, type ExtractedMetadata } from './metadata.js';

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

  /** @param reads where the slow read of a full recount runs (a worker thread, when there are any) */
  constructor(
    private readonly db: DB,
    private readonly reads?: ReadPool,
  ) {}

  getStatus(): ScanStatus {
    return { ...this.status, errors: [...this.status.errors] };
  }

  isRunning(): boolean {
    return this.running !== null;
  }

  /**
   * Starts a scan of a profile's library folders (and those inside them) in the background; returns the running scan
   * if one is already in progress. Other profiles' folders wait until they sign in (BL-18; keeping them up to date in
   * the background is BL-19).
   */
  start(full = false, profileId = defaultProfile(this.db)): Promise<ScanStatus> {
    if (!this.running) {
      this.running = this.run(full, profileId).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async run(full: boolean, profileId: number): Promise<ScanStatus> {
    const s: ScanStatus = (this.status = { ...idleStatus(), state: 'running', full, startedAt: new Date().toISOString() });
    const scanId = Date.now();
    const db = this.db;

    const findTrack = db.prepare('SELECT id, size, mtime, folder_id FROM tracks WHERE path = ?');
    const touch = db.prepare('UPDATE tracks SET scan_id = ? WHERE id = ?');
    // What this scan changes in the album and tag totals. A full scan recalculates them all at the end instead, which
    // also corrects anything that drifted.
    const changes = new AggregateChanges();
    const indexer = new TrackIndexer(db, full ? undefined : changes);

    let pendingWrites: ParsedFile[] = [];
    let pendingTouches: number[] = [];
    // Unchanged songs found in another library folder than the one stored: a library folder was added inside the one
    // they were in (songs belong to the deepest one, profiles.ts). They move without reading the file again.
    let pendingMoves: number[] = [];
    let movesTo: { id: number; path: string } | null = null;

    const flush = () => {
      if (!pendingWrites.length && !pendingTouches.length && !pendingMoves.length) return;
      const writes = pendingWrites;
      const touches = pendingTouches;
      const moves = pendingMoves;
      pendingWrites = [];
      pendingTouches = [];
      pendingMoves = [];
      transaction(db, () => {
        for (const id of touches) touch.run(scanId, id);
        if (moves.length) moveTracksToFolder(db, moves, movesTo!);
        for (const p of writes) s[indexer.write(p, scanId)]++;
      });
    };

    try {
      for (const folder of foldersToScan(db, profileId)) {
        s.phase = 'scanning';
        s.folder = folder.path;
        movesTo = folder;
        // Library folders inside this one are scanned on their own: their songs belong to them.
        const skip = new Set(libraryFoldersInside(db, folder.path));
        const rootOk = await stat(folder.path).then((st) => st.isDirectory()).catch(() => false);
        if (!rootOk) {
          this.addError(folder.path, 'FOLDER_MISSING', 'Folder not found or not readable; skipped (existing tracks kept)');
          continue;
        }

        const active = new Set<Promise<void>>();
        const handleFile = async (path: string) => {
          const st = await stat(path);
          const existing = findTrack.get(path) as { id: number; size: number; mtime: number; folder_id: number } | undefined;
          const mtime = Math.floor(st.mtimeMs);
          if (!full && existing && existing.size === st.size && existing.mtime === mtime) {
            pendingTouches.push(existing.id);
            if (existing.folder_id !== folder.id) pendingMoves.push(existing.id);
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
            if (!meta && existing) {
              // Can't be read now (cloud storage not answering, no permission...): keep the song as the library has it
              // instead of emptying its tags. Its size and date stay as stored, so the next scan tries it again.
              pendingTouches.push(existing.id);
            } else {
              pendingWrites.push({
                path, relPath: relative(folder.path, path), folderId: folder.id, size: st.size, mtime,
                existingId: existing?.id ?? null, meta, error,
              });
            }
          }
          s.processed++;
          if (pendingWrites.length >= BATCH_SIZE || pendingTouches.length >= BATCH_SIZE * 10 || pendingMoves.length >= BATCH_SIZE) flush();
        };

        for await (const file of walk(folder.path, (p, e) => this.addError(p, 'FOLDER_UNREADABLE', e), skip)) {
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
          if (!full) recordRemovedTracks(db, changes, 'folder_id = ? AND scan_id <> ?', [folder.id, scanId]);
          db.prepare('DELETE FROM track_fts WHERE rowid IN (SELECT id FROM tracks WHERE folder_id = ? AND scan_id <> ?)').run(folder.id, scanId);
          const res = db.prepare('DELETE FROM tracks WHERE folder_id = ? AND scan_id <> ?').run(folder.id, scanId);
          s.removed += Number(res.changes);
        });
      }
      s.phase = 'aggregating';
      s.folder = null;
      if (full) {
        const reads = this.reads;
        await rebuildAggregatesInChunks(db, async () => (reads ? reads.run('tagKeyTotals', []) : tagKeyTotals(db)));
      }
      else await applyAggregateChangesInChunks(db, changes);
      // Statistics for query plans: when there are none yet or only estimates, or a tenth of the songs or more changed.
      const { n: total } = db.prepare('SELECT count(*) AS n FROM tracks').get() as { n: number };
      if (!hasStatistics(db) || statisticsEstimated(db) || (s.added + s.updated + s.removed) * 10 >= total) analyze(db);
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

/**
 * Recursively yields audio files. Hidden entries are skipped; symlinked folders are not followed; folders in `skip`
 * (other library folders) are left out.
 */
async function* walk(dir: string, onError: (path: string, message: string) => void, skip: Set<string>): AsyncGenerator<string> {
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
    if (entry.isDirectory()) {
      if (!skip.has(full)) yield* walk(full, onError, skip);
    }
    else if (entry.isFile() && isAudioFile(entry.name)) yield full;
  }
}
