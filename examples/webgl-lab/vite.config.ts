import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vite';

/** Bare `three` resolves to the WebGPU build, as in the splat viewer (three's own addons import it bare). */
const webgpuBuild = fileURLToPath(
  new URL('../../node_modules/three/build/three.webgpu.js', import.meta.url),
);

export default defineConfig({
  resolve: {
    alias: [{ find: /^three$/, replacement: webgpuBuild }],
    conditions: ['gameable-source'],
  },
  server: { port: 5581, strictPort: true, host: '127.0.0.1' },
  preview: { port: 4581 },
  build: { target: 'esnext', chunkSizeWarningLimit: 2000 },
});
