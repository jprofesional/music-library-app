// Shared by the UI acceptance tests (BL-30): each test gets its own copy of the synthetic sample albums and its own
// core, so tests can edit files and change settings without affecting each other. Never the user's own library.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test as base } from '@playwright/test';
import { writeSampleLibrary } from '../tests/helpers/fixtures';

export const ROOT = resolve(import.meta.dirname, '..');

/** A scratch folder with the sample albums in `music`. */
export function scratchLibrary(): { dir: string; music: string; remove(): void } {
  const dir = mkdtempSync(join(tmpdir(), 'mla-e2e-'));
  const music = join(dir, 'music');
  writeSampleLibrary(music);
  return { dir, music, remove: () => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) };
}

export interface Library {
  /** Where the core serves the UI. */
  url: string;
  /** The scratch folder (the database is in it). */
  dir: string;
  /** The library folder with the sample albums. */
  music: string;
}

/** Starts the built core (dist/core/server.js) on a scratch library and waits for its first scan to finish. */
async function startCore(): Promise<Library & { stop(): Promise<void> }> {
  const lib = scratchLibrary();
  const core = spawn(process.execPath, [join(ROOT, 'dist/core/server.js')], {
    env: {
      ...process.env,
      MLA_DB: join(lib.dir, 'library.db'),
      MLA_PORT: '0',
      MLA_MUSIC_DIRS: lib.music,
      MLA_SCAN_ON_START: '1',
      MLA_LOCAL_ONLY: '1',
      MLA_LOG: '1', // its requests, to tell which ones are still open if it is slow to stop
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let exitedNow = false;
  const exited = new Promise<void>((done) =>
    core.once('exit', () => {
      exitedNow = true;
      done();
    }),
  );
  let out = '';
  const url = await new Promise<string>((done, fail) => {
    core.stdout!.on('data', (chunk: Buffer) => {
      out += chunk.toString();
      const match = /listening on (http:\/\/\S+)/.exec(out);
      if (match) done(match[1]);
    });
    core.once('exit', (code) => fail(new Error(`The core stopped (${code}) before listening:\n${out}`)));
  });
  for (let i = 0; i < 100; i++) {
    const status = (await (await fetch(`${url}/api/scan/status`)).json()) as { state: string; finishedAt: string | null };
    if (status.state === 'idle' && status.finishedAt) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  return {
    url,
    dir: lib.dir,
    music: lib.music,
    async stop() {
      // The core waits for requests still being answered before it stops. The page is still open at this point, so
      // give it a few seconds; if it takes longer, say which requests were open (as a GitHub warning in CI) and stop it.
      core.kill();
      await Promise.race([exited, new Promise((r) => setTimeout(r, STOP_WAIT_MS))]);
      if (!exitedNow) {
        const message = `The core took over ${STOP_WAIT_MS / 1000} s to stop; requests not finished: ${openRequests(out).join(', ') || 'none'}`;
        console.log(process.env.GITHUB_ACTIONS ? `::warning title=Core slow to stop::${message}` : message);
        core.kill('SIGKILL');
        await exited;
      }
      lib.remove();
    },
  };
}

const STOP_WAIT_MS = 5000;

/** Requests the core's log shows as received but not answered (Fastify's JSON log lines). */
function openRequests(log: string): string[] {
  const open = new Map<string, string>();
  for (const line of log.split('\n')) {
    if (!line.startsWith('{')) continue;
    try {
      const entry = JSON.parse(line) as { msg?: string; reqId?: string; req?: { method: string; url: string } };
      if (entry.msg === 'incoming request' && entry.reqId && entry.req) open.set(entry.reqId, `${entry.req.method} ${entry.req.url}`);
      else if (entry.msg === 'request completed' && entry.reqId) open.delete(entry.reqId);
    } catch {
      // not a log line
    }
  }
  return [...open.values()];
}

export const test = base.extend<{ library: Library }>({
  // eslint-disable-next-line no-empty-pattern
  library: async ({}, use) => {
    const core = await startCore();
    await use(core);
    await core.stop();
  },
});

export { expect } from '@playwright/test';
