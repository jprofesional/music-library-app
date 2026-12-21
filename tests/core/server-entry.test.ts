// The core's program (server-entry.ts) stops promptly when asked, also with a connection open that has no request
// yet, as browsers open ahead of time (it used to wait up to a minute for those).
import { afterEach, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let dir: string;
let core: ChildProcess | undefined;
let idle: Socket | undefined;

afterEach(() => {
  idle?.destroy();
  core?.kill('SIGKILL');
  rmSync(dir, { recursive: true, force: true });
});

describe('stopping the core', () => {
  it.skipIf(process.platform === 'win32')('closes connections with no request instead of waiting for them', async () => {
    dir = mkdtempSync(join(tmpdir(), 'mla-entry-'));
    core = spawn(process.execPath, ['--import', 'tsx', 'src/core/server-entry.ts'], {
      env: { ...process.env, MLA_DB: join(dir, 'library.db'), MLA_PORT: '0', MLA_MUSIC_DIRS: '' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const exited = new Promise<number | null>((done) => core!.once('exit', done));
    const port = await new Promise<number>((done) => {
      let out = '';
      core!.stdout!.on('data', (chunk: Buffer) => {
        out += chunk.toString();
        const match = /listening on http:\/\/127\.0\.0\.1:(\d+)/.exec(out);
        if (match) done(Number(match[1]));
      });
    });
    idle = connect(port, '127.0.0.1');
    await new Promise((done) => idle!.once('connect', done));
    core.kill('SIGTERM');
    const result = await Promise.race([exited, new Promise((done) => setTimeout(() => done('still running after 5 s'), 5000))]);
    expect(result).toBe(0);
  });
});
