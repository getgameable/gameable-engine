/** One source authority bundle per Vitest run, shared by all test processes. */
import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { buildSourceWorker } from '../../packages/rooms/src/server/host/authorityWorkerUrl.js';

/** @returns Cleanup after every test process has stopped using the worker. */
export default async function setup(): Promise<() => Promise<void>> {
  const worker = await buildSourceWorker();
  const previous = process.env.GAMEABLE_AUTHORITY_WORKER_URL;
  process.env.GAMEABLE_AUTHORITY_WORKER_URL = worker.href;
  return async () => {
    if (previous === undefined) delete process.env.GAMEABLE_AUTHORITY_WORKER_URL;
    else process.env.GAMEABLE_AUTHORITY_WORKER_URL = previous;
    await rm(fileURLToPath(new URL('.', worker)), { recursive: true, force: true });
  };
}
