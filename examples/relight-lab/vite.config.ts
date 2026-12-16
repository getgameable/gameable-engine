import { gameable } from 'gameable/vite';
import { defineConfig } from 'vite';

/**
 * The relight lab's own dev server. Its characters and places are never committed: they are
 * read from the folder `RELIGHT_LAB_ASSETS` names (`characters/<name>/character.json`,
 * `places/<name>/...`), served as the public folder.
 */
export default defineConfig({
  plugins: [gameable({ mode: 'direct' })],
  publicDir: process.env.RELIGHT_LAB_ASSETS ?? 'public',
  cacheDir: 'node_modules/.vite-relight-lab',
  server: { port: 5420, strictPort: true, host: '127.0.0.1' },
  preview: { port: 4420 },
  build: { target: 'esnext', chunkSizeWarningLimit: 2000 },
});
