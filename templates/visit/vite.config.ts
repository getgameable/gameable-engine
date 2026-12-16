import { fileURLToPath } from 'node:url';
import { gameable } from 'gameable/vite';
import { build, defineConfig, type Plugin } from 'vite';

/**
 * `npm run dev` runs the game as TypeScript (the direct sandbox); `npm run
 * build` compiles it to a WebAssembly component. The ports are this
 * template's own.
 *
 * `/services/visit/` is the conversation relay. Locally it is the hello
 * world's relay (`npm run relay -w examples/wasm-hello`, port 8788); a
 * published page passes its own with `?talk=`.
 */
const proxy = {
  '/services/visit': {
    target: 'http://127.0.0.1:8788',
    ws: true,
    rewrite: (path: string) => path.replace(/^\/services\/visit/, ''),
  },
};

/** Where index.html takes the wait's first script. */
const WAIT_MARK = '<!-- wait:first -->';

/**
 * The wait's first script (src/wait/first.ts: the particles where the character will stand, and the ring), built by
 * itself and written into index.html. The page's own code is 3.8 MB in 12 files before a line of it runs; the wait is
 * on screen from the html alone. It imports nothing but its own folder, so it stays a few tens of kilobytes
 * (tests/wait.test.ts holds that).
 *
 * @returns The plugin.
 */
function waitFirst(): Plugin {
  let made: Promise<string> | null = null;
  const make = async (): Promise<string> => {
    const out = await build({
      configFile: false,
      logLevel: 'silent',
      root: fileURLToPath(new URL('.', import.meta.url)),
      build: {
        write: false,
        minify: true,
        lib: { entry: 'src/wait/first.ts', formats: ['iife'], name: 'visitWaitFirst' },
      },
    });
    for (const one of Array.isArray(out) ? out : [out]) {
      if (!('output' in one)) continue;
      for (const part of one.output) if (part.type === 'chunk') return part.code;
    }
    throw new Error("the wait's first script was not built");
  };
  return {
    name: 'visit-wait-first',
    transformIndexHtml: {
      order: 'pre',
      async handler(html) {
        if (!html.includes(WAIT_MARK)) return html;
        made ??= make();
        const code = (await made).replace(/<\/script/gi, '<\\/script');
        // (a function: a `$` in the built code is not a replacement pattern)
        return html.replace(WAIT_MARK, () => `<script>${code}</script>`);
      },
    },
  };
}

export default defineConfig({
  plugins: [gameable(), waitFirst()],
  server: { port: 5188, strictPort: true, proxy },
  preview: { port: 4188, strictPort: true, proxy },
});
