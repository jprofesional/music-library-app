// The Windows uninstaller's clean-up (BL-18, FR-87), run here as the uninstaller runs it: the desktop app with
// --uninstall-cleanup (and --silent, since its dialogs can't be answered here), on a scratch data folder.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase } from '../../src/core/db.js';
import { addFolder } from '../../src/core/library.js';
import { setUninstallChoice } from '../../src/core/profile-data.js';
import { createProfile, defaultProfile, listProfiles } from '../../src/core/profiles.js';
import { expect, ROOT, scratchLibrary, test } from '../library';

const electronPath = (await import('electron')).default as unknown as string;

let lib: ReturnType<typeof scratchLibrary>;
let data: string;

test.beforeEach(() => {
  lib = scratchLibrary();
  data = join(lib.dir, 'data');
  mkdirSync(data);
});
test.afterEach(() => lib.remove());

/** A data folder with two profiles, each with a library folder, and their choices. */
function prepare(choices: { admin?: 'ask' | 'keep' | 'delete'; first?: 'ask' | 'keep' | 'delete'; second?: 'ask' | 'keep' | 'delete' }) {
  const db = openDatabase(join(data, 'library.db'));
  const first = defaultProfile(db);
  const second = createProfile(db, 'Second').id;
  addFolder(db, join(lib.music, 'Aurora Lane'), first);
  addFolder(db, join(lib.music, 'Compilations'), second);
  if (choices.admin) setUninstallChoice(db, choices.admin);
  if (choices.first) setUninstallChoice(db, choices.first, first);
  if (choices.second) setUninstallChoice(db, choices.second, second);
  db.close();
}

async function cleanUp(): Promise<number | null> {
  const args = [ROOT, `--user-data-dir=${data}`, '--uninstall-cleanup', '--silent', `--uninstall-temp=${lib.dir}`];
  if (process.platform === 'linux' && process.env.CI) args.push('--no-sandbox');
  const run = spawn(electronPath, args, { stdio: 'ignore' });
  return new Promise((done) => run.once('exit', done));
}

const workingProfiles = () => {
  const db = openDatabase(join(data, 'library.db'));
  try {
    return listProfiles(db).filter((p) => p.kind === 'working').map((p) => p.name);
  } finally {
    db.close();
  }
};

test("deletes only the data of the profiles set to delete, and asks nobody when silent", async () => {
  prepare({ first: 'ask', second: 'delete' });
  expect(await cleanUp()).toBe(0);
  expect(workingProfiles()).toEqual([null]);
});

test('deletes the whole data folder when the admin chose to', async () => {
  prepare({ admin: 'delete', first: 'keep' });
  expect(await cleanUp()).toBe(0);
  expect(existsSync(data)).toBe(false);
  expect(existsSync(lib.music)).toBe(true); // music files are never touched
});

test('keeps everything when the admin chose to', async () => {
  prepare({ admin: 'keep', first: 'delete', second: 'delete' });
  expect(await cleanUp()).toBe(0);
  expect(workingProfiles()).toEqual([null, 'Second']);
});

test('deletes the whole data folder when every profile set its data to be deleted', async () => {
  prepare({ first: 'delete', second: 'delete' });
  expect(await cleanUp()).toBe(0);
  expect(existsSync(data)).toBe(false);
});
