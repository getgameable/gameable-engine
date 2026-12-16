/**
 * The lessons page's own dev server: the showcase's config on another port with a cache
 * folder of its own, so a recording run never shares a port or a Vite cache with the
 * showcase itself or with anyone else's dev server.
 *
 *   npx vite --config vite.lessons.config.ts        (http://localhost:5186/lessons.html)
 */
import { defineConfig, mergeConfig } from 'vite';

import base from './vite.config';

export default mergeConfig(
  base,
  defineConfig({
    cacheDir: 'node_modules/.vite-lessons',
    server: { port: 5186, strictPort: true },
    preview: { port: 4186 },
  }),
);
