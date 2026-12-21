// A worker thread that runs database reads (reads.ts) on its own read-only connection, so a slow search never holds up
// the core's main thread. Started by ReadPool; it gets the database file in workerData.
import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';
import { statisticsVersion } from './db.js';
import { READS, type ReadReply, type ReadRequest } from './reads.js';

function open(): DatabaseSync {
  const conn = new DatabaseSync((workerData as { dbPath: string }).dbPath, { readOnly: true });
  conn.exec('PRAGMA busy_timeout = 5000');
  return conn;
}

let db = open();
let loaded = statisticsVersion(db);

parentPort!.on('message', ({ id, name, args }: ReadRequest) => {
  let reply: ReadReply;
  try {
    // New query statistics (after a scan, or estimated ones): a connection loads them only when it opens.
    const version = statisticsVersion(db);
    if (version !== loaded) {
      db.close();
      db = open();
      loaded = version;
    }
    const read = READS[name] as (db: DatabaseSync, ...args: unknown[]) => unknown;
    reply = { id, result: read(db, ...args) };
  } catch (err) {
    reply = { id, error: err instanceof Error ? err.message : String(err) };
  }
  parentPort!.postMessage(reply);
});
