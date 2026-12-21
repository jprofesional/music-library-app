// The desktop app itself: it starts its core, opens the library, and runs only once per data folder (FR-1, ADR-1).
// It uses a scratch data folder (--user-data-dir) and the sample albums, never the user's own app data or library.
import { spawn } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { _electron as electron, type ElectronApplication } from '@playwright/test';
import { expect, ROOT, scratchLibrary, test } from '../library';
import { songsHeading } from '../ui';

const electronPath = (await import('electron')).default as unknown as string;

let lib: ReturnType<typeof scratchLibrary>;
let app: ElectronApplication;
const args = () => [
  ROOT,
  `--user-data-dir=${join(lib.dir, 'data')}`,
  // GitHub's Linux runners don't allow Chromium's sandbox.
  ...(process.platform === 'linux' && process.env.CI ? ['--no-sandbox'] : []),
];
const env = () => ({ ...process.env, MLA_MUSIC_DIRS: lib.music, MLA_SCAN_ON_START: '1' });

test.beforeEach(async () => {
  lib = scratchLibrary();
  app = await electron.launch({ args: args(), env: env() });
});

test.afterEach(async () => {
  await app?.close();
  lib.remove();
});

test('starts its core and shows the library', async () => {
  const window = await app.firstWindow();
  await expect(window).toHaveTitle('Music Library');
  await expect(songsHeading(window, 6)).toBeVisible({ timeout: 20_000 });
  // The UI talks to its own core on this computer only.
  expect(new URL(window.url()).hostname).toBe('127.0.0.1');
  // The database is in the scratch data folder.
  const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'));
  expect(realpathSync(userData)).toBe(realpathSync(join(lib.dir, 'data')));
  expect(existsSync(join(userData, 'library.db'))).toBe(true);
});

test('runs only once: a second start with the same data folder quits', async () => {
  const window = await app.firstWindow();
  await expect(songsHeading(window, 6)).toBeVisible({ timeout: 20_000 });
  const second = spawn(electronPath, args(), { env: env(), stdio: 'ignore' });
  const code = await new Promise<number | null>((done) => second.once('exit', done));
  expect(code).toBe(0);
  // The first one keeps working.
  await expect(songsHeading(window, 6)).toBeVisible();
});
