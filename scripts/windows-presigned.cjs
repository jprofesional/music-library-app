// electron-builder "sign" hook for Windows (win.signtoolOptions.sign in electron-builder.yml).
//
// Signing happens in SignPath, outside this build, so this hook does not sign anything itself.
// The release workflow (.github/workflows/release.yml) works in two rounds:
//   1. Build the unpacked app, send "Music Library.exe" to SignPath, download the signed copies.
//   2. Build again with MLA_PRESIGNED_DIR pointing at those copies. This hook puts the signed exe into
//      the app folder before the installer is made, so the installer carries the signed app.
// The installer itself is signed afterwards (round 2 in the workflow), and the update metadata is
// recomputed by scripts/update-windows-metadata.mjs.
//
// Without MLA_PRESIGNED_DIR (local builds, unsigned releases) the hook does nothing.
'use strict';

const { copyFileSync, existsSync } = require('node:fs');
const path = require('node:path');

const EXE = 'Music Library.exe';

module.exports = async function sign(configuration) {
  const file = configuration.path;
  const presignedDir = process.env.MLA_PRESIGNED_DIR;
  if (!presignedDir) return;

  // electron-builder's unpacked folders: win-unpacked (x64), win-arm64-unpacked, win-ia32-unpacked.
  const parent = path.basename(path.dirname(file));
  const match = /^win-(?:(arm64|ia32)-)?unpacked$/.exec(parent);
  if (!match || path.basename(file) !== EXE) {
    console.log(`  • not pre-signed (signed later or left unsigned): ${path.basename(file)}`);
    return;
  }

  const arch = match[1] ?? 'x64';
  const signed = path.join(presignedDir, arch, EXE);
  if (!existsSync(signed)) {
    throw new Error(`Signed executable for ${arch} not found at ${signed}`);
  }
  copyFileSync(signed, file);
  console.log(`  • using SignPath-signed ${EXE} for ${arch}`);
};
