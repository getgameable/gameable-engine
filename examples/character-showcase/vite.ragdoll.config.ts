/**
 * The physics page's own dev server (`ragdoll.html`): the showcase's config on another
 * port with a cache folder of its own, so a recording run never shares a port or a Vite
 * cache with the showcase itself, the lessons page or anyone else's dev server.
 *
 *   npx vite --config vite.ragdoll.config.ts        (http://localhost:5187/ragdoll.html)
 */
import { defineConfig, mergeConfig } from 'vite';

import base from './vite.config';

export default mergeConfig(
  base,
  defineConfig({
    cacheDir: 'node_modules/.vite-ragdoll',
    server: { port: 5187, strictPort: true },
    preview: { port: 4187 },
  }),
);
