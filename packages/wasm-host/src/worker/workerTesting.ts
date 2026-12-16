import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { rolldown } from 'rolldown';
import type { WasmSandboxOptions } from '../sandbox';

/**
 * Run the actual browser entry in a Node thread with only the message port adapted.
 *
 * @returns The actual thread and a request/cleanup harness.
 * @param source Wasm core loaders for the test fixture.
 */
export async function testWorker(source: WasmSandboxOptions) {
  const directory = await mkdtemp(join(tmpdir(), 'gameable-guest-worker-'));
  const bundle = await rolldown({
    input: fileURLToPath(new URL('./guestWorker.ts', import.meta.url)),
    platform: 'node',
    resolve: { conditionNames: ['gameable-source', 'node', 'import', 'default'] },
    external: (id) => id.startsWith('node:'),
  });
  try {
    await bundle.write({
      dir: directory,
      format: 'esm',
      entryFileNames: 'worker.mjs',
      banner: `import { parentPort } from 'node:worker_threads';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
globalThis.postMessage = value => parentPort.postMessage(value);
parentPort.on('message', data => globalThis.onmessage({ data }));`,
    });
  } finally {
    await bundle.close();
  }
  const worker = new Worker(join(directory, 'worker.mjs'));
  let sequence = 0;
  return {
    request(payload: unknown): Promise<unknown> {
      return new Promise((resolve, reject) => {
        const message = async (reply: {
          load?: number;
          bytes: boolean;
          path: string;
          payload: unknown;
        }) => {
          if (reply.load !== undefined) {
            try {
              const loader = source.getCoreBytes;
              if (reply.bytes && !loader) throw new Error('Missing test byte loader');
              const value =
                reply.bytes && loader
                  ? await loader(reply.path)
                  : await source.getCoreModule(reply.path);
              worker.postMessage({ load: reply.load, value });
            } catch (error) {
              worker.postMessage({ load: reply.load, error: String(error) });
            }
          } else {
            worker.off('message', onMessage);
            worker.off('error', reject);
            resolve(reply.payload);
          }
        };
        const onMessage = (reply: Parameters<typeof message>[0]): void => {
          void message(reply).catch(reject);
        };
        worker.on('message', onMessage);
        worker.once('error', reject);
        worker.postMessage({ generation: 1, sequence: sequence++, payload });
      });
    },
    async dispose() {
      await worker.terminate();
      await rm(directory, { recursive: true, force: true });
    },
  };
}
