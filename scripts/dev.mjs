// Development: core server (auto-restart on change) + Vite dev server for the UI.
// Open http://localhost:5173. Library folders come from MLA_MUSIC_DIRS or the Settings screen.
import { spawn } from 'node:child_process';

const env = {
  ...process.env,
  MLA_DB: process.env.MLA_DB ?? 'data/dev.db',
  MLA_PORT: '4610',
  MLA_LOCAL_ONLY: '1',
  MLA_MUSIC_DIRS: process.env.MLA_MUSIC_DIRS ?? 'sample-music',
};
const run = (cmd, args) => spawn(cmd, args, { stdio: 'inherit', env, shell: process.platform === 'win32' });
const procs = [run('npx', ['tsx', 'watch', 'src/core/server-entry.ts']), run('npx', ['vite'])];
const stop = () => procs.forEach((p) => p.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
