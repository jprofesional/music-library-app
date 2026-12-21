// A worker thread that runs database reads (reads.ts) on its own read-only connection, so a slow search never holds up
// the core's main thread. Started by ReadPool; it gets the database file in workerData.
import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';
import { READS, type ReadReply, type ReadRequest } from './reads.js';

const db = new DatabaseSync((workerData as { dbPath: string }).dbPath, { readOnly: true });
db.exec('PRAGMA busy_timeout = 5000');

parentPort!.on('message', ({ id, name, args }: ReadRequest) => {
  let reply: ReadReply;
  try {
    const read = READS[name] as (db: DatabaseSync, ...args: unknown[]) => unknown;
    reply = { id, result: read(db, ...args) };
  } catch (err) {
    reply = { id, error: err instanceof Error ? err.message : String(err) };
  }
  parentPort!.postMessage(reply);
});
