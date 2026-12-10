// Bundles the core server and the Electron main/preload scripts with esbuild.
// The UI is built separately by Vite (see "build" in package.json).
import { build } from 'esbuild';
import { rmSync } from 'node:fs';

rmSync('dist/core', { recursive: true, force: true });
rmSync('dist/electron', { recursive: true, force: true });

const common = { bundle: true, platform: 'node', target: 'node22', sourcemap: true, logLevel: 'info' };

await build({
  ...common,
  entryPoints: ['src/core/server-entry.ts'],
  outfile: 'dist/core/server.js',
  format: 'esm',
  packages: 'external',
});

await build({
  ...common,
  entryPoints: ['src/electron/main.ts'],
  outfile: 'dist/electron/main.js',
  format: 'esm',
  packages: 'external',
  external: ['electron'],
});

// Sandboxed preload scripts must be CommonJS.
await build({
  ...common,
  entryPoints: ['src/electron/preload.ts'],
  outfile: 'dist/electron/preload.cjs',
  format: 'cjs',
  external: ['electron'],
});
