// Runs the slow database reads (reads.ts) in a few worker threads, each with its own read-only connection. node:sqlite
// is synchronous, so a search running on the core's main thread would hold up every other request; in a worker it
// doesn't, and SQLite's WAL mode lets the workers read while the main thread writes (scans, edits).
//
// A read that is no longer wanted (the UI moved on to another search) is dropped: taken out of the queue, or, if it
// is already running, its worker is stopped and replaced, so the next search doesn't wait for it.
//
// Without a database file (an in-memory database, as in most tests) the reads run directly on the given connection, and
// so they do if the workers keep failing to start (e.g. a damaged installation): slower, but searches still work.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { DB } from './db.js';
import { READS, type ReadArgs, type ReadName, type ReadReply, type ReadResult } from './reads.js';

const MAX_FAILURES = 3;

export class ReadAbortedError extends Error {
  constructor() {
    super('The read is no longer needed');
    this.name = 'AbortError';
  }
}

interface Job {
  id: number;
  name: ReadName;
  args: unknown[];
  resolve(value: unknown): void;
  reject(err: Error): void;
  signal?: AbortSignal;
}

interface Slot {
  worker: Worker;
  job: Job | null;
}

/** The worker script: next to this module once built (dist/core), or the TypeScript source when run with tsx/vitest. */
function workerScript(): { file: string; execArgv: string[] } {
  const fromSource = import.meta.url.endsWith('.ts');
  let file = fileURLToPath(new URL(fromSource ? './read-worker.ts' : './read-worker.js', import.meta.url));
  // In the packaged desktop app the script is unpacked next to the asar archive (electron-builder.yml, asarUnpack).
  const unpacked = file.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
  if (unpacked !== file && existsSync(unpacked)) file = unpacked;
  return { file, execArgv: fromSource ? ['--import', 'tsx'] : [] };
}

export class ReadPool {
  private readonly slots: Slot[] = [];
  private readonly queue: Job[] = [];
  private nextId = 1;
  private closed = false;
  /** Workers that failed in a row without answering anything; at MAX_FAILURES the pool stops using workers. */
  private failures = 0;

  /**
   * @param db the main connection, used when there are no workers
   * @param dbPath the database file the workers open; none (or ':memory:') means no workers
   * @param size how many workers (reads at the same time)
   */
  constructor(
    private readonly db: DB,
    private readonly dbPath?: string,
    size = 2,
  ) {
    if (dbPath && dbPath !== ':memory:') for (let i = 0; i < size; i++) this.slots.push(this.startWorker());
  }

  /** Whether reads run in worker threads. */
  get threaded(): boolean {
    return this.slots.length > 0;
  }

  run<N extends ReadName>(name: N, args: ReadArgs<N>, signal?: AbortSignal): Promise<ReadResult<N>> {
    if (signal?.aborted) return Promise.reject(new ReadAbortedError());
    if (!this.threaded) return this.runHere(name, args as unknown[]) as Promise<ReadResult<N>>;
    return new Promise((resolve, reject) => {
      const job: Job = { id: this.nextId++, name, args: args as unknown[], resolve: resolve as (v: unknown) => void, reject, signal };
      signal?.addEventListener('abort', () => this.abort(job), { once: true });
      this.queue.push(job);
      this.dispatch();
    });
  }

  /** Runs a read on the main connection. */
  private runHere(name: ReadName, args: unknown[]): Promise<unknown> {
    try {
      const read = READS[name] as (db: DB, ...args: unknown[]) => unknown;
      return Promise.resolve(read(this.db, ...args));
    } catch (err) {
      return Promise.reject(err);
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const job of this.queue.splice(0)) job.reject(new ReadAbortedError());
    await Promise.all(this.slots.map((s) => s.worker.terminate()));
    this.slots.length = 0;
  }

  private startWorker(): Slot {
    const { file, execArgv } = workerScript();
    const slot: Slot = { worker: new Worker(file, { workerData: { dbPath: this.dbPath }, execArgv }), job: null };
    slot.worker.on('message', (reply: ReadReply) => {
      const job = slot.job;
      if (!job || job.id !== reply.id) return;
      slot.job = null;
      this.failures = 0;
      if ('error' in reply) job.reject(new Error(reply.error));
      else job.resolve(reply.result);
      this.dispatch();
    });
    // A worker that fails or stops (not by us) is replaced, and its read tried again.
    const replace = (err: Error) => {
      const index = this.slots.indexOf(slot);
      if (index === -1 || this.closed) return;
      if (slot.job) this.queue.unshift(slot.job);
      slot.job = null;
      if (++this.failures >= MAX_FAILURES) return this.stopUsingWorkers(err);
      this.slots[index] = this.startWorker();
      this.dispatch();
    };
    slot.worker.on('error', replace);
    slot.worker.on('exit', (code) => replace(new Error(`Read worker stopped (${code})`)));
    return slot;
  }

  /** After repeated failures: reads run on the main connection from now on, the waiting ones included. */
  private stopUsingWorkers(err: Error): void {
    console.warn(`Search workers failed to run (${err.message}); searching on the main thread instead.`);
    const jobs = [...this.slots.map((s) => s.job).filter((j): j is Job => !!j), ...this.queue.splice(0)];
    for (const s of this.slots.splice(0)) void s.worker.terminate();
    for (const job of jobs) this.runHere(job.name, job.args).then(job.resolve, job.reject);
  }

  private dispatch(): void {
    for (const slot of this.slots) {
      if (slot.job) continue;
      const job = this.queue.shift();
      if (!job) return;
      slot.job = job;
      slot.worker.postMessage({ id: job.id, name: job.name, args: job.args });
    }
  }

  private abort(job: Job): void {
    const queued = this.queue.indexOf(job);
    if (queued !== -1) {
      this.queue.splice(queued, 1);
      job.reject(new ReadAbortedError());
      return;
    }
    const index = this.slots.findIndex((s) => s.job === job);
    if (index === -1) return; // already answered
    const slot = this.slots[index];
    slot.job = null;
    this.slots[index] = this.startWorker();
    void slot.worker.terminate();
    job.reject(new ReadAbortedError());
    this.dispatch();
  }
}
