// Starts the core server. Used three ways:
//  - Electron: forked as a utility process; reports its port to the parent via parentPort.
//  - Docker / headless testing: `node dist/core/server.js`.
//  - Development: `tsx watch src/core/server-entry.ts` (see scripts/dev.mjs).
//
// Environment variables:
//   MLA_DB          SQLite database file (default: data/library.db)
//   MLA_HOST        listen address (default: 127.0.0.1)
//   MLA_PORT        listen port (default: 4610; 0 = random)
//   MLA_UI_DIR      built UI directory (default: dist/ui next to this file)
//   MLA_TOKEN       if set, required on every /api request
//   MLA_LOCAL_ONLY  if "1", reject requests whose Host header is not 127.0.0.1, localhost or [::1] (any port)
//   MLA_MUSIC_DIRS  comma-separated folders added to the library at startup
//   MLA_SCAN_ON_START  if "1", run an incremental scan at startup
//   MLA_READ_ONLY   if "1", metadata editing is turned off (music files are never changed)
//   MLA_READ_WORKERS  worker threads for searches (default 2; 0 = searches run on the main thread)
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { openDatabase } from './db.js';
import { ADMIN_PASSWORD_FILE } from './passwords.js';
import { firstWorkingProfile } from './profiles.js';
import { addFolder } from './library.js';
import { createApp } from './server.js';

const here = dirname(fileURLToPath(import.meta.url));
const env = process.env;

const dbPath = resolve(env.MLA_DB ?? 'data/library.db');
const db = openDatabase(dbPath);
// MLA_MUSIC_DIRS and MLA_SCAN_ON_START (development, Docker) act for the first working profile (BL-18).
const profile = firstWorkingProfile(db);
for (const dir of (env.MLA_MUSIC_DIRS ?? '').split(',').map((d) => d.trim()).filter(Boolean)) {
  if (profile === null) console.warn(`MLA_MUSIC_DIRS: there is no working profile to add folders to; skipped: ${dir}`);
  else if (existsSync(dir)) addFolder(db, dir, profile);
  else console.warn(`MLA_MUSIC_DIRS: folder not found, skipped: ${dir}`);
}

const host = env.MLA_HOST ?? '127.0.0.1';
const port = Number(env.MLA_PORT ?? 4610);
const uiDir = env.MLA_UI_DIR ?? [join(here, '../ui'), resolve('dist/ui')].find((d) => existsSync(d));

const { app, scanner } = createApp({
  db,
  dbPath,
  readWorkers: env.MLA_READ_WORKERS ? Number(env.MLA_READ_WORKERS) : undefined,
  uiDir,
  token: env.MLA_TOKEN || undefined,
  allowedHosts: env.MLA_LOCAL_ONLY === '1' ? ['127.0.0.1', 'localhost', '[::1]'] : undefined,
  logger: env.MLA_LOG === '1',
  readOnly: env.MLA_READ_ONLY === '1',
  version: env.MLA_APP_VERSION ?? 'dev',
  // Next to the library database; deleting it resets the admin password (FR-81).
  adminPasswordFile: dbPath === ':memory:' ? undefined : join(dirname(dbPath), ADMIN_PASSWORD_FILE),
});

await app.listen({ host, port });
const address = app.server.address();
const actualPort = typeof address === 'object' && address ? address.port : port;

/** How long requests still being answered get when the core is asked to stop. */
const STOP_GRACE_MS = 2000;

const shutdown = async () => {
  // Browsers open connections ahead of time without sending a request; Node keeps those until they time out (up to a
  // minute), which held up stopping, e.g. `docker stop` with the app open in a browser. After a short grace for
  // requests still being answered, every connection is closed.
  setTimeout(() => app.server.closeAllConnections(), STOP_GRACE_MS).unref();
  await app.close();
  db.close();
  process.exit(0);
};
// Installed before saying the core is listening: whoever waits for that may ask it to stop right away.
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

console.log(`Music Library core listening on http://${host}:${actualPort}`);
if (env.MLA_SCAN_ON_START === '1' && profile !== null) void scanner.start(false, profile);

// When running inside Electron's utility process, tell the main process which port we got.
const parentPort = (process as unknown as { parentPort?: { postMessage(msg: unknown): void } }).parentPort;
parentPort?.postMessage({ type: 'listening', port: actualPort });
