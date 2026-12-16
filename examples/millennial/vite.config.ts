import { gameable } from 'gameable/vite';
import { defineConfig } from 'vite';

/**
 * Everything gameable needs from Vite lives in the `gameable()` plugin: the
 * `gameable-source` resolve condition, the single-`three` alias, the wasm runtimes
 * kept out of the pre-bundle, `application/wasm` in dev, and
 * `import.meta.env.GAMEABLE_MODE`.
 *
 * `npm run dev` builds the direct sandbox (your TypeScript, run as-is).
 * `npm run build` builds the wasm sandbox from `build/guest`.
 * `npm run build:direct` builds the direct sandbox, which is what the
 * end-to-end suite serves.
 *
 * The ports are its own, so the end-to-end suite can serve this template, the
 * FPS template and the examples side by side.
 */
/** A still server for long recorded runs (): its own port, no reload when a file changes mid-run. */
const still = process.env.M2_STILL === '1';

export default defineConfig({
  plugins: [gameable()],
  server: still
    ? { port: 5192, strictPort: true, host: '127.0.0.1', hmr: false, watch: { ignored: ['**/*'] } }
    : { port: 5191, strictPort: true, host: '127.0.0.1' },
  preview: { port: 4191 },
  // This game's own cache, never another page's.
  cacheDir: 'node_modules/.vite-millennial-2',
});
