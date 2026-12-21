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
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = new Promise<void>((done) => core.once('exit', () => done()));
  const url = await new Promise<string>((done, fail) => {
    let out = '';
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
      core.kill();
      await exited;
      lib.remove();
    },
  };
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
