import type { Engine, EngineModule, PauseOwners } from '@gameable/core';
import type { Sandbox, WasmSandboxOptions } from '../sandbox';
import type { EngineAdapterHandle } from '../engineAdapter';
import type { HostLoopOptions } from './HostLoopOptions';
import { hostLoopModule } from '../worker/hostLoopModule';

/**
 * The `game` module: one fixed step is one guest tick.
 *
 * **Order `-50`: after input, before physics.** The guest therefore ticks on
 * the freshest input there is, and the `move-character`, `apply-impulse` and
 * `set-body-velocity` commands it emits are simulated by the physics step in
 * the *same* fixed step rather than the next one. That is one whole step of
 * input latency gone — the difference between a jump landing on the frame the
 * key went down and a frame later.
 *
 * The bodies the guest reads are still post-step rows, one step old: exactly
 * the state it reacted to when it emitted those commands. They arrive on the
 * `physics:stepped` event, which this module subscribes to in `init` — the
 * same handler writes each row onto the entity it drives through
 * {@link EngineAdapterHandle.applyBodyRows}, so a physics-driven object gets
 * to the screen without its transform ever crossing the wasm boundary.
 *
 * Its `update` hands the interpolation factor to the adapter, which is what
 * makes a 60 Hz simulation look smooth on a 144 Hz display.
 *
 * The first failure latches: a dead sandbox is not retried, because a trapped
 * component instance stays poisoned. The overlay says so.
 *
 * With `guestWorker: true`, pass wasm sandbox options instead of an already
 * instantiated sandbox. The guest and Jolt then boot in a supervised worker;
 * the page keeps input and presentation. A character bridge retains the page
 * loop and reports `GAMEABLE_GUEST_WORKER_UNSUPPORTED` once.
 *
 * @param engine The booted engine.
 * @param sandbox The guest from `createSandbox`, or deferred wasm options for worker boot.
 * @param adapter The adapter from {@link createEngineAdapter}.
 * @param options Seed, capacity and the death handler.
 * @returns A module to register with `createEngine`.
 *
 * @example
 * ```ts
 * import { createHostLoop } from 'gameable/host';
 *
 * const game = createHostLoop(engine, sandbox, adapter, { seed: 1n });
 * engine.modules.register(game); // or pass it in createEngine({ modules })
 * ```
 */
export function createHostLoop(
  engine: Engine,
  sandbox: Sandbox | WasmSandboxOptions,
  adapter: EngineAdapterHandle,
  options: HostLoopOptions = {},
): EngineModule & { readonly pause: PauseOwners } {
  return hostLoopModule(engine, sandbox, adapter, options);
}
