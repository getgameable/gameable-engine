import {
  installDiagnostics,
  type Engine,
  type EngineModule,
  type PauseOwners,
} from '@gameable/core';
import { HostLoop, type HostLoopOptions } from '../adapter/HostLoop';
import type { EngineAdapterHandle } from '../engineAdapter';
import { createSandbox, type Sandbox, type WasmSandboxOptions } from '../sandbox';

/**
 * Select the simulation owner before any guest lifecycle export runs.
 *
 * @returns The selected loop module.
 * @param engine The booted page engine.
 * @param source An existing sandbox or deferred wasm configuration.
 * @param adapter Page presentation and host services.
 * @param options Simulation ownership and loop settings.
 */
export function hostLoopModule(
  engine: Engine,
  source: Sandbox | WasmSandboxOptions,
  adapter: EngineAdapterHandle,
  options: HostLoopOptions,
): EngineModule & { readonly pause: PauseOwners } {
  const unsupported = options.guestWorker && adapter.usesCharacterPhysics;
  if (unsupported)
    installDiagnostics().report({
      code: 'GAMEABLE_GUEST_WORKER_UNSUPPORTED',
      severity: 'warning',
      phase: 'guest',
      source: '@gameable/wasm-host',
      message:
        'This game uses character physics that cannot run in the guest worker yet, so it runs on the page as before.',
    });
  if ('tick' in source) {
    if (options.guestWorker && !unsupported)
      throw new Error(
        'guestWorker needs wasm sandbox options so the guest can be instantiated in the worker.',
      );
    return new HostLoop(engine, source, adapter, options);
  }
  const worker = options.guestWorker && !unsupported;
  let loop: HostLoop | undefined;
  return {
    id: 'game',
    order: options.order ?? -50,
    get pause() {
      if (!loop) throw new Error('Game loop has not initialized');
      return loop.pause;
    },
    async init(ctx) {
      loop = worker
        ? new (await import('./WorkerHostLoop')).WorkerHostLoop(engine, source, adapter, options)
        : new HostLoop(engine, await createSandbox(source), adapter, options);
      loop.init(ctx);
    },
    fixedUpdate(dt) {
      loop?.fixedUpdate(dt);
    },
    update(dt, alpha) {
      loop?.update(dt, alpha);
    },
    dispose() {
      loop?.dispose();
    },
  };
}
