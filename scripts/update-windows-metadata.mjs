// Recomputes the Windows auto-update metadata after the installer was signed.
//
// Signing changes the installer's bytes, so the sha512/size in latest.yml and the .blockmap that
// electron-builder wrote before signing no longer match. The auto-updater rejects a download whose
// hash differs from latest.yml, so this must run after the signed installer is copied back.
//
//   node scripts/update-windows-metadata.mjs [releaseDir]
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'release';
const ymlPath = join(dir, 'latest.yml');
const require = createRequire(import.meta.url);
// electron-builder's own block map builder, so the format matches what the updater expects.
const { buildBlockMap } = require('app-builder-lib/out/targets/blockmap/blockmap.js');

function sha512(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha512');
    createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('base64')))
      .on('error', reject);
  });
}

const info = new Map();
async function fileInfo(name) {
  if (!info.has(name)) {
    const file = join(dir, name);
    if (!existsSync(file)) throw new Error(`${file} is listed in latest.yml but does not exist`);
    const blockmap = `${file}.blockmap`;
    if (existsSync(blockmap)) {
      await buildBlockMap(file, 'gzip', blockmap);
      console.log(`rebuilt ${blockmap}`);
    }
    info.set(name, { sha512: await sha512(file), size: statSync(file).size });
  }
  return info.get(name);
}

// latest.yml is small and its layout is fixed (written by electron-builder), so edit it line by line
// instead of pulling in a YAML library: replace sha512/size under each "- url:" entry and the
// top-level sha512 that belongs to "path:".
const lines = readFileSync(ymlPath, 'utf8').split('\n');
const topPath = lines.map((l) => /^path: (.+)$/.exec(l)?.[1]).find(Boolean);
let current = null;
let replaced = 0;
for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  const url = /^\s+- url: (.+)$/.exec(line);
  if (url) {
    current = url[1].trim();
    continue;
  }
  if (!/^\s/.test(line)) current = null; // left the files list
  const nested = /^(\s+)(sha512|size): /.exec(line);
  if (nested && current) {
    const value = (await fileInfo(current))[nested[2]];
    lines[i] = `${nested[1]}${nested[2]}: ${value}`;
    replaced++;
  } else if (/^sha512: /.test(line) && topPath) {
    lines[i] = `sha512: ${(await fileInfo(topPath.trim())).sha512}`;
    replaced++;
  }
}
if (replaced === 0) throw new Error(`No sha512/size entries found in ${ymlPath}`);
writeFileSync(ymlPath, lines.join('\n'));
console.log(`updated ${replaced} entries in ${ymlPath}`);
