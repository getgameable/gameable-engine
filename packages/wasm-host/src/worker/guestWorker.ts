import type { HostFrameInput } from '@gameable/sdk';
import type { GuestWorkerRequest } from './GuestWorkerWatchdog';
import type { WorkerBoot } from './protocol';
import { createWorkerSimulation } from './simulation';

const port = globalThis as unknown as {
  onmessage: (event: MessageEvent) => void;
  postMessage(value: unknown): void;
};
let simulation: Awaited<ReturnType<typeof createWorkerSimulation>> | undefined;
let nextLoad = 0;
const pending = new Map<
  number,
  { resolve: (value: never) => void; reject: (error: Error) => void }
>();
/**
 * Load trusted core bytes/modules without giving the guest page services.
 *
 * @param path Core module path requested by jco.
 * @param bytes Whether the loader should return raw bytes.
 */
function load(path: string, bytes: boolean): Promise<never> {
  return new Promise((resolve, reject) => {
    const id = nextLoad++;
    pending.set(id, { resolve, reject });
    port.postMessage({ load: id, path, bytes });
  });
}
port.onmessage = (event) => {
  const request = event.data as GuestWorkerRequest & {
    load?: number;
    value: never;
    error?: string;
  };
  if (request.load !== undefined) {
    const loader = pending.get(request.load);
    pending.delete(request.load);
    if (request.error) loader?.reject(new Error(request.error));
    else loader?.resolve(request.value);
    return;
  }
  void respond(request).catch((error: unknown) => {
    // Worker errors are handled by the supervisor and latch once on the page.
    setTimeout(() => {
      throw error;
    });
  });
};
/**
 * Only completed boot or simulation steps acknowledge the watchdog.
 *
 * @param request The ordered boot or tick request.
 */
async function respond(request: GuestWorkerRequest): Promise<void> {
  if (request.sequence === 0) {
    const boot = request.payload as WorkerBoot;
    simulation = await createWorkerSimulation(boot, {
      getCoreModule: (path) => load(path, false),
      ...(boot.rawBytes ? { getCoreBytes: (path: string) => load(path, true) } : {}),
    });
    port.postMessage({ ...request, payload: null });
  } else {
    if (!simulation) throw new Error('Game worker has not booted');
    port.postMessage({ ...request, payload: simulation.tick(request.payload as HostFrameInput) });
  }
}
