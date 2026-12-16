import { FeatureError, isRenderEngine } from '@gameable/core';
import type { Engine, FeatureLoader, HeadlessEngine, LoadedFeature } from '@gameable/core';
import type { CharacterBridgeOptions } from './characters';

/**
 * Page-owned character options.
 *
 * @example
 * ```ts
 * import type { CharacterFeatureOptions } from 'gameable/character/features';
 * const options: CharacterFeatureOptions = { motion: false };
 * console.log(options.motion);
 * ```
 */
export type CharacterFeatureOptions = Omit<CharacterBridgeOptions, 'engine' | 'renderer' | 'scene'>;

/**
 * Load characters only when the game declares them, binding to the engine's own renderer.
 *
 * @param options Page-owned bridge options.
 * @returns A feature loader for the application's table.
 *
 * @example
 * ```ts
 * import { characterFeature } from 'gameable/character/features';
 * const table = { characters: characterFeature() };
 * console.log(Object.keys(table));
 * ```
 */
export function characterFeature(options: CharacterFeatureOptions = {}): FeatureLoader {
  const overrides = { characters: options };
  return async (declared): Promise<LoadedFeature> => {
    const { createCharacterBridge } = await import('./characters');
    // What the game itself says of the movement system (`features: { characters: { motion } }`):
    // `false` turns it off for the game; an object sets its dials over the page's own.
    const said = (declared as { motion?: unknown } | undefined)?.motion;
    const page = overrides.characters.motion;
    const motion =
      said === false || page === false
        ? false
        : said !== null && typeof said === 'object'
          ? { ...page, ...(said as Exclude<CharacterBridgeOptions['motion'], false | undefined>) }
          : page;
    return {
      name: 'characters',
      modules: [],
      bind: (engine: Engine | HeadlessEngine) => {
        if (!isRenderEngine(engine)) {
          return Promise.reject(
            new FeatureError('characters needs a renderer; it cannot run headless'),
          );
        }
        return Promise.resolve(
          createCharacterBridge({
            ...overrides.characters,
            ...(motion !== undefined ? { motion } : {}),
            engine,
            renderer: engine.renderer,
            scene: engine.scene,
          }),
        );
      },
    };
  };
}
