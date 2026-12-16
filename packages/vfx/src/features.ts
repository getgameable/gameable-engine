/**
 * The `vfx` feature (ADR 0017): `defineGame({ features: { vfx: true } })` loads the particles and the post stack, and
 * only then.
 */
import { FeatureError, isRenderEngine } from '@gameable/core';
import type {
  Engine,
  EngineModule,
  FeatureLoader,
  HeadlessEngine,
  LoadedFeature,
} from '@gameable/core';

import type { Vfx, VfxOptions } from './vfx.js';

export type { Vfx } from './vfx.js';

/**
 * Page-owned vfx options: what the game does not declare itself.
 *
 * @example
 * ```ts
 * import type { VfxFeatureOptions } from 'gameable/vfx/features';
 * const options: VfxFeatureOptions = { capacity: 2048 };
 * console.log(options.capacity);
 * ```
 */
export type VfxFeatureOptions = Omit<VfxOptions, 'post'>;

/**
 * Load the effects only when the game declares them. The bound value is the {@link Vfx} sink: hand it to
 * `createEngineAdapter(engine, { vfx })`. The feature's module steps the particles once per rendered frame.
 *
 * @param options Page-owned options (pool capacity, RNG seed).
 * @returns A feature loader for the application's table.
 *
 * @example
 * ```ts
 * import { vfxFeature } from 'gameable/vfx/features';
 * const table = { vfx: vfxFeature() };
 * console.log(Object.keys(table));
 * ```
 */
export function vfxFeature(options: VfxFeatureOptions = {}): FeatureLoader {
  return async (declared): Promise<LoadedFeature> => {
    const { createVfx } = await import('./vfx.js');
    // The base look the game declares (`features: { vfx: { post } }`), applied before its first frame.
    const post = (declared as { post?: VfxOptions['post'] } | undefined)?.post;
    let bound: Vfx | null = null;
    const step: EngineModule = {
      id: 'vfx',
      // After the game's own modules have moved what an effect follows.
      order: 900,
      init: () => undefined,
      update: (dt) => {
        bound?.update(dt);
      },
      dispose: () => {
        bound?.dispose();
        bound = null;
      },
    };
    return {
      name: 'vfx',
      modules: [step],
      bind: (engine: Engine | HeadlessEngine) => {
        if (!isRenderEngine(engine)) {
          return Promise.reject(new FeatureError('vfx needs a renderer; it cannot run headless'));
        }
        bound = createVfx(engine, { ...options, ...(post !== undefined ? { post } : {}) });
        return Promise.resolve(bound);
      },
    };
  };
}
