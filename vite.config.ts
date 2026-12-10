import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The UI is served by the core server in production (Electron and Docker).
// In development, Vite serves it and proxies /api to the core server.
export default defineConfig({
  root: 'src/ui',
  base: './',
  plugins: [react()],
  build: { outDir: '../../dist/ui', emptyOutDir: true },
  server: {
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:4610' },
  },
});
