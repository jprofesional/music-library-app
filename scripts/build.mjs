// Bundles the core server and the Electron main/preload scripts with esbuild.
// The UI is built separately by Vite (see "build" in package.json).
import { build } from 'esbuild';
import { readFileSync, rmSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));

rmSync('dist/core', { recursive: true, force: true });
rmSync('dist/electron', { recursive: true, force: true });

const common = { bundle: true, platform: 'node', target: 'node22', sourcemap: true, logLevel: 'info' };

await build({
  ...common,
  entryPoints: ['src/core/server-entry.ts'],
  outfile: 'dist/core/server.js',
  format: 'esm',
  packages: 'external',
  // The core names its version when it talks to online tag sources (User-Agent).
  define: { 'process.env.MLA_APP_VERSION': JSON.stringify(version) },
});

// Worker thread for the core's searches (src/core/read-pool.ts), loaded from next to server.js.
await build({
  ...common,
  entryPoints: ['src/core/read-worker.ts'],
  outfile: 'dist/core/read-worker.js',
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

// The Windows uninstaller's clean-up (BL-18), loaded by main.js only when it runs with --uninstall-cleanup.
await build({
  ...common,
  entryPoints: ['src/electron/uninstall-cleanup.ts'],
  outfile: 'dist/electron/uninstall-cleanup.js',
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
