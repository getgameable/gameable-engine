/** Resolve a built worker; source-mode hosts bundle one lazily with the workspace toolchain. */
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

declare const __GAMEABLE_ROOMS_BUILT__: boolean;

let sourceWorker: Promise<URL> | undefined;
/** @returns One worker entry shared by source-mode rooms in this process. */
export function authorityWorkerUrl(): Promise<URL> {
  // tsdown removes the source compiler from published builds. Standalone server
  // bundles use .mjs and carry their own worker beside the server entry.
  if (
    (typeof __GAMEABLE_ROOMS_BUILT__ !== 'undefined' && __GAMEABLE_ROOMS_BUILT__) ||
    !import.meta.url.endsWith('.ts')
  )
    return Promise.resolve(
      new URL(
        import.meta.url.endsWith('.mjs') ? './authorityWorker.mjs' : './authorityWorker.js',
        import.meta.url,
      ),
    );
  const shared = process.env.GAMEABLE_AUTHORITY_WORKER_URL;
  if (shared) return Promise.resolve(new URL(shared));
  sourceWorker ??= buildSourceWorker();
  return sourceWorker;
}
/** @returns A standalone worker, so Node never has to resolve TypeScript guest-host modules. */
export async function buildSourceWorker(): Promise<URL> {
  const name = 'rolldown'; // development only; standalone servers do not load this dependency
  const { rolldown } = (await import(/* @vite-ignore */ name)) as typeof import('rolldown');
  const directory = await mkdtemp(join(tmpdir(), 'gameable-authority-'));
  const bundle = await rolldown({
    input: fileURLToPath(new URL('./authorityWorker.ts', import.meta.url)),
    platform: 'node',
    resolve: { conditionNames: ['gameable-source', 'node', 'import', 'default'] },
    external: (id) => id.startsWith('node:') || id === 'three' || id.startsWith('three/'),
  });
  try {
    await bundle.write({
      dir: directory,
      format: 'esm',
      entryFileNames: 'authorityWorker.mjs',
      chunkFileNames: '[name]-[hash].mjs',
      banner:
        "import { createRequire as __workerRequire } from 'node:module';const require=__workerRequire(import.meta.url);",
    });
  } finally {
    await bundle.close();
  }
  return pathToFileURL(join(directory, 'authorityWorker.mjs'));
}
