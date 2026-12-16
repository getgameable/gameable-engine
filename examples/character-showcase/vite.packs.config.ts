/**
 * The lessons page's dev server for the locomotion work: the showcase's config on a port
 * and a Vite cache of its own, so a recording run never shares either with the showcase,
 * the lessons server or anyone else's dev server.
 *
 *   npx vite --config vite.packs.config.ts        (http://localhost:5193/lessons.html)
 */
import { defineConfig, mergeConfig } from 'vite';

import base from './vite.config';

export default mergeConfig(
  base,
  defineConfig({
    cacheDir: 'node_modules/.vite-packs',
    server: { port: 5193, strictPort: true },
    preview: { port: 4193 },
  }),
);
