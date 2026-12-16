import { gameable } from 'gameable/vite';
import { defineConfig } from 'vite';

/**
 * The hero selector for a headset and a phone's room. The four heroes' packages are read from
 * `public/characters/<slug>/` (the studio's exports, never committed: copy or link them there;
 * `<slug>_phone/` for the lighter copies). A headset needs HTTPS: run with a certificate of your
 * own (`server.https`) in a config that spreads this one.
 */
export default defineConfig({
  plugins: [gameable({ mode: 'direct' })],
  server: { port: 5583, strictPort: true },
  preview: { port: 4583 },
  build: { target: 'esnext', chunkSizeWarningLimit: 2000 },
});
