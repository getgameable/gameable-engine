import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vite';

/** Bare `three` resolves to the WebGPU build, as in the splat viewer (three's own addons import it bare). */
const webgpuBuild = fileURLToPath(
  new URL('../../node_modules/three/build/three.webgpu.js', import.meta.url),
);

/**
 * `READING_MONSTER_FILES`: a folder outside the repository with his package and his line, served at the page's root
 * (`?package=/reading_monster/character.json&line=/line1.json`); a package is never committed here.
 */
const files = process.env.READING_MONSTER_FILES;

export default defineConfig({
  ...(files ? { publicDir: files } : {}),
  resolve: {
    alias: [{ find: /^three$/, replacement: webgpuBuild }],
    conditions: ['gameable-source'],
  },
  server: {
    port: Number(process.env.READING_MONSTER_PORT ?? 5586),
    strictPort: true,
    host: '127.0.0.1',
  },
  preview: { port: 4586 },
  build: { target: 'esnext', chunkSizeWarningLimit: 2000 },
});
