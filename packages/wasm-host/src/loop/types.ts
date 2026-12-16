/**
 * The engine, adapter and option shapes a `GuestLoop` works over.
 */
import type { EngineEventMap, Events, ModuleRegistry } from '@gameable/core';
import type { FrameOutput, GameEvent } from '@gameable/sdk';

import type { EngineAdapter } from '../adapter/EngineAdapter';
import type { InputSnapshot } from '../encode-input';

/**
 * The two parts of an engine a loop uses: the module registry and the event bus.
 *
 * Both the page's `Engine` and a `HeadlessEngine` have them.
 *
 * @example
 * ```ts
 * const engine: LoopEngine = await createHeadlessEngine({ manifest, modules });
 * ```
 */
export interface LoopEngine {
  /** Where the `physics` service is looked up. */
  readonly modules: ModuleRegistry;
  /** Where `physics:stepped` is announced. */
  readonly events: Events<EngineEventMap>;
}

/**
 * What a loop needs of its adapter beyond the `EngineAdapter` commands.
 *
 * @example
 * ```ts
 * const adapter: LoopAdapter = createServerAdapter(engine.modules.get('physics'));
 * ```
 */
export interface LoopAdapter extends EngineAdapter {
  /** The host event queue; drained into each tick's `frame-input.events`. */
  readonly events: GameEvent[];
  /** Write the post-step body rows onto the entities they drive. */
  applyBodyRows(rows: Float32Array, count: number): void;
  /** Release the adapter. */
  dispose(): void;
}

/**
 * Options every loop takes.
 *
 * @example
 * ```ts
 * const options: GuestLoopOptions = { maxBodies: 2048, order: -50 };
 * ```
 */
export interface GuestLoopOptions {
  /** Body rows the input encoder reserves before it grows. Defaults to 1024. */
  maxBodies?: number;
  /** Module order. Defaults to `-50`: after input, before physics. */
  order?: number;
}

/**
 * Something that sees every step a loop takes: the page's playtest (record a
 * person, let an agent play). Both calls run inside the fixed step and must
 * not allocate.
 *
 * @example
 * ```ts
 * const tap: StepTap = {
 *   input(input) { input.mouse.dx = 0; },
 *   stepped(bodies, count, out) { if (out.hud !== undefined) console.log(out.hud); },
 * };
 * ```
 */
export interface StepTap {
  /**
   * After the step's input is read, before it is encoded: it may rewrite it.
   *
   * @param input The input the guest is about to receive.
   */
  input(input: InputSnapshot): void;
  /**
   * After the guest stepped, before its output is applied.
   *
   * @param bodies The body rows the guest received, stride 15.
   * @param bodyCount Rows.
   * @param out What the guest sent back. Pooled: read it, never keep it.
   * @param dt The step, seconds.
   */
  stepped(bodies: Float32Array, bodyCount: number, out: FrameOutput, dt: number): void;
}
