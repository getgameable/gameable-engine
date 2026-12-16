import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vite';

/** Bare `three` resolves to the WebGPU build, as in the splat viewer (three's own addons import it bare). */
const webgpuBuild = fileURLToPath(
  new URL('../../node_modules/three/build/three.webgpu.js', import.meta.url),
);

/**
 * `CREATURE_LAB_FILES`: a folder of creature packages outside the repository the dev server may read
 * (`?package=/@fs/<folder>/<name>/character.json`); a package is never committed here.
 */
const files = process.env.CREATURE_LAB_FILES;

export default defineConfig({
  resolve: {
    alias: [{ find: /^three$/, replacement: webgpuBuild }],
    conditions: ['gameable-source'],
  },
  server: {
    port: Number(process.env.CREATURE_LAB_PORT ?? 5584),
    strictPort: true,
    host: '127.0.0.1',
    ...(files ? { fs: { allow: ['../..', files] } } : {}),
  },
  preview: { port: 4584 },
  build: { target: 'esnext', chunkSizeWarningLimit: 2000 },
});
