// Removing library folders in the background (BL-31, ADR-12). removeFolder() only marks a folder, which hides its
// songs at once; this deletes them a chunk at a time, so other requests get their turn between chunks, and deletes the
// folder's row at the end. It picks up where it stopped when the app starts again.
import { refreshStatistics, type DB } from './db.js';
import { deleteRemovedFolderSongs, removedFolders } from './library.js';

export interface RemovalStatus {
  state: 'idle' | 'running';
  /** The folder whose songs are being deleted (while running). */
  folder: string | null;
  /** Songs of that folder deleted so far, and how many it had when its removal started. */
  removed: number;
  total: number;
}

/**
 * Songs deleted per transaction. At 1M songs a chunk of 250 takes about 80 ms (rarely over 300 ms) and 250,000 songs
 * take 80-100 s in all; 1,000 per chunk is faster in all (65 s) but holds other requests up for 250-400 ms each time.
 */
export const REMOVAL_CHUNK = 250;

/** How long to wait before looking again whether a scan has finished. */
const SCAN_WAIT_MS = 500;

export class FolderRemoval {
  private status: RemovalStatus = { state: 'idle', folder: null, removed: 0, total: 0 };
  private running: Promise<void> | null = null;
  private stopped = false;

  /**
   * @param busy whether a scan is running: the removal pauses meanwhile, so a full scan's recount and the deletions
   *   don't overlap
   */
  constructor(
    private readonly db: DB,
    private readonly busy: () => boolean = () => false,
    private readonly chunk = REMOVAL_CHUNK,
  ) {}

  getStatus(): RemovalStatus {
    return { ...this.status };
  }

  /** Deletes the songs of every removed folder, in the background. Returns the running job if there is one. */
  start(): Promise<void> {
    if (!this.running) {
      this.running = this.run().finally(() => {
        this.running = null;
        this.status = { state: 'idle', folder: null, removed: 0, total: 0 };
      });
    }
    return this.running;
  }

  /** Stops after the current chunk (the app is closing); the rest is deleted at the next start. */
  async stop(): Promise<void> {
    this.stopped = true;
    await this.running;
  }

  private async run(): Promise<void> {
    const db = this.db;
    let deletedInAll = 0;
    // Folders removed while this runs are picked up by the next round.
    for (let folders = removedFolders(db); folders.length && !this.stopped; folders = removedFolders(db)) {
      for (const folder of folders) {
        const { n } = db.prepare('SELECT count(*) AS n FROM tracks WHERE folder_id = ?').get(folder.id) as { n: number };
        this.status = { state: 'running', folder: folder.path, removed: 0, total: n };
        for (;;) {
          while (this.busy() && !this.stopped) await new Promise((resolve) => setTimeout(resolve, SCAN_WAIT_MS));
          if (this.stopped) return;
          const deleted = deleteRemovedFolderSongs(db, folder.id, this.chunk);
          if (!deleted) break; // done (folder row deleted), or the folder was added back
          this.status.removed += deleted;
          deletedInAll += deleted;
          await new Promise((resolve) => setImmediate(resolve));
        }
      }
    }
    // Statistics for query plans, as after a scan: when a tenth of the songs or more went (ADR-13).
    const { n } = db.prepare('SELECT count(*) AS n FROM tracks').get() as { n: number };
    if (deletedInAll && deletedInAll * 10 >= n + deletedInAll) refreshStatistics(db);
  }
}
