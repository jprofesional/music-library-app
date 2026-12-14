// Checks that taglib-wasm reads and writes tags under Electron's own Node, the one the packaged app runs on.
// Tests and CI use the runner's Node, so they would not notice an Electron or taglib-wasm upgrade that breaks the
// pair (taglib-wasm needs a recent Node for WASI).
//
//   npm run check:electron-taglib
//
// Started with plain Node, this script runs itself again with the Electron binary in Node mode
// (ELECTRON_RUN_AS_NODE=1), which works the same on Linux, macOS and Windows. Exits non-zero on failure.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const CHILD = 'MLA_TAGLIB_CHECK_CHILD';

if (!process.env[CHILD]) {
  const electron = require('electron'); // path of the Electron binary
  const res = spawnSync(electron, [fileURLToPath(import.meta.url)], {
    stdio: 'inherit',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', [CHILD]: '1' },
  });
  if (res.error) console.error(`Could not start Electron (${electron}): ${res.error.message}`);
  process.exit(res.status ?? 1);
}

const versions = () => {
  let taglib = 'unknown';
  try {
    // package.json is not in the package's exports: find it next to the resolved entry point.
    let d = dirname(require.resolve('taglib-wasm'));
    while (!existsSync(join(d, 'package.json')) && dirname(d) !== d) d = dirname(d);
    taglib = JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')).version;
  } catch {
    // the version is only informative
  }
  return `Node ${process.versions.node}, Electron ${process.versions.electron ?? 'not running in Electron'}, taglib-wasm ${taglib}`;
};

/** ~2.6 s of silence: MPEG-1 Layer III, 128 kbps, 44.1 kHz, mono (same as the test fixtures). */
function silentMp3(frames = 100) {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0xc4]);
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}

const dir = mkdtempSync(join(tmpdir(), 'mla-taglib-check-'));
try {
  if (!process.versions.electron) throw new Error('not running inside Electron');
  const { TagLib } = await import('taglib-wasm');
  const path = join(dir, 'check.mp3');
  writeFileSync(path, silentMp3());

  const taglib = await TagLib.initialize();
  // Same calls as src/core/tag-editor.ts: open by path, setProperties, save, properties.
  const file = await taglib.open(path);
  if (!file.isValid()) throw new Error('TagLib does not see the MP3 as valid');
  file.setProperties({ TITLE: ['Electron check'], ARTIST: ['Music Library'] });
  if (!file.save()) throw new Error('TagLib could not save the file');
  file.dispose();

  const again = await taglib.open(path);
  // Field names come back in TagLib's own case (the app normalises them), so compare them case-insensitively.
  const props = Object.fromEntries(Object.entries(again.properties()).map(([k, v]) => [k.toUpperCase(), v]));
  again.dispose();
  if (props.TITLE?.[0] !== 'Electron check' || props.ARTIST?.[0] !== 'Music Library') {
    throw new Error(`tags read back do not match: ${JSON.stringify(props)}`);
  }
  console.log(`taglib-wasm works in Electron: ${versions()}`);
} catch (err) {
  console.error(`taglib-wasm check FAILED under ${versions()}`);
  console.error(err instanceof Error ? err.stack : err);
  process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
