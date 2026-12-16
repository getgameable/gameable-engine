import type { WasmSandboxOptions } from '../sandbox';
import type { GuestWorkerPort, GuestWorkerReply } from './GuestWorkerWatchdog';
import type { WorkerLoad } from './protocol';

/**
 * Route only simulation completions to the watchdog; asset loads never renew its deadline.
 *
 * @returns The supervised browser-shaped message port.
 * @param source Wasm configuration whose loaders remain on the page.
 */
export function workerPort(source: WasmSandboxOptions): GuestWorkerPort {
  const worker = new Worker(new URL('./guestWorker.js', import.meta.url), { type: 'module' });
  let stopped = false;
  const port: GuestWorkerPort = {
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    postMessage: (request) => {
      worker.postMessage(request);
    },
    terminate() {
      stopped = true;
      worker.terminate();
    },
  };
  const isActive = () => !stopped;
  worker.onmessage = (event: MessageEvent<GuestWorkerReply | WorkerLoad>) => {
    if (stopped) return;
    if ('load' in event.data) {
      const request = event.data;
      void (async () => {
        try {
          const loader = source.getCoreBytes;
          if (request.bytes && !loader) throw new Error('Guest core byte loader is missing');
          const value =
            request.bytes && loader
              ? await loader(request.path)
              : await source.getCoreModule(request.path);
          // Termination may happen while a trusted loader is awaiting I/O.
          if (isActive()) worker.postMessage({ load: request.load, value });
        } catch (error) {
          if (isActive()) worker.postMessage({ load: request.load, error: String(error) });
        }
      })();
    } else port.onmessage?.(event as MessageEvent<GuestWorkerReply>);
  };
  worker.onerror = (event) => port.onerror?.(event);
  worker.onmessageerror = () => port.onmessageerror?.();
  return port;
}
