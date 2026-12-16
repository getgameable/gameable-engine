/**
 * All values are linear light, metres and seconds. Negative gravity rises.
 *
 * @example
 * ```ts
 * import { PRESETS } from 'gameable/vfx';
 * import type { VfxPreset } from './presets';
 * const preset: VfxPreset = PRESETS.smoke;
 * console.log(preset.gravity < 0); // true
 * ```
 */
export interface VfxPreset {
  pool: 'additive' | 'alpha';
  burst: number;
  rate: number;
  duration: number;
  life: readonly [number, number];
  speed: readonly [number, number];
  spread: number;
  up: readonly [number, number, number];
  gravity: number;
  drag: number;
  size: readonly [number, number];
  colourStart: readonly [number, number, number];
  colourEnd: readonly [number, number, number];
  alpha: readonly [number, number];
  spin: readonly [number, number];
  inherit: number;
}

/**
 * Built-in particle presets in linear light, metres and seconds.
 *
 * @example
 * ```ts
 * import { PRESETS } from 'gameable/vfx';
 * console.log(PRESETS.trail.rate); // 120
 * ```
 */
export const PRESETS = {
  'hit-sparks': {
    pool: 'additive',
    burst: 26,
    rate: 0,
    duration: 0,
    life: [0.15, 0.4],
    speed: [3, 9],
    spread: 1.1,
    up: [0, 1, 0],
    gravity: 9.8,
    drag: 2,
    size: [0.055, 0.005],
    colourStart: [7, 4, 1.5],
    colourEnd: [2, 0.2, 0.01],
    alpha: [1, 0],
    spin: [-9, 9],
    inherit: 0,
  },
  explosion: {
    pool: 'additive',
    burst: 100,
    rate: 24,
    duration: 0.3,
    life: [0.3, 1.2],
    speed: [0.5, 8],
    spread: Math.PI,
    up: [0, 1, 0],
    gravity: 3,
    drag: 3,
    size: [0.55, 0.06],
    colourStart: [9, 5, 1.5],
    colourEnd: [1.5, 0.08, 0.01],
    alpha: [1, 0],
    spin: [-4, 4],
    inherit: 0,
  },
  smoke: {
    pool: 'alpha',
    burst: 8,
    rate: 18,
    duration: Infinity,
    life: [1.5, 3],
    speed: [0.2, 0.6],
    spread: 0.6,
    up: [0, 1, 0],
    gravity: -0.3,
    drag: 0.5,
    size: [0.18, 1.2],
    colourStart: [0.3, 0.32, 0.34],
    colourEnd: [0.18, 0.19, 0.2],
    alpha: [0.35, 0],
    spin: [-0.5, 0.5],
    inherit: 0,
  },
  fire: {
    pool: 'additive',
    burst: 6,
    rate: 55,
    duration: Infinity,
    life: [0.25, 0.65],
    speed: [0.8, 2],
    spread: 0.35,
    up: [0, 1, 0],
    gravity: -1,
    drag: 0.8,
    size: [0.28, 0.025],
    colourStart: [5, 1.5, 0.1],
    colourEnd: [1.5, 0.025, 0.005],
    alpha: [0.8, 0],
    spin: [-3, 3],
    inherit: 0,
  },
  magic: {
    pool: 'additive',
    burst: 12,
    rate: 28,
    duration: Infinity,
    life: [0.6, 1.5],
    speed: [0.15, 0.65],
    spread: 1.5,
    up: [0, 1, 0],
    gravity: -0.15,
    drag: 0.6,
    size: [0.075, 0.015],
    colourStart: [2.5, 0.3, 5],
    colourEnd: [0.1, 2, 3],
    alpha: [1, 0],
    spin: [-6, 6],
    inherit: 0,
  },
  dust: {
    pool: 'alpha',
    burst: 22,
    rate: 0,
    duration: 0,
    life: [0.4, 1],
    speed: [0.2, 1.4],
    spread: 1.3,
    up: [0, 1, 0],
    gravity: 0.8,
    drag: 2,
    size: [0.1, 0.45],
    colourStart: [0.3, 0.21, 0.12],
    colourEnd: [0.23, 0.18, 0.12],
    alpha: [0.4, 0],
    spin: [-2, 2],
    inherit: 0,
  },
  trail: {
    pool: 'additive',
    burst: 0,
    rate: 120,
    duration: Infinity,
    life: [0.12, 0.3],
    speed: [0, 0],
    spread: 0,
    up: [0, 1, 0],
    gravity: 0,
    drag: 0,
    size: [0.09, 0],
    colourStart: [0.5, 2.5, 4],
    colourEnd: [0.1, 0.3, 1],
    alpha: [1, 0],
    spin: [0, 0],
    inherit: 0.05,
  },
} as const satisfies Record<string, VfxPreset>;
/**
 * Names accepted by the built-in particle emitter.
 *
 * @example
 * ```ts
 * import { PRESETS, type VfxPresetName } from 'gameable/vfx';
 * const name: VfxPresetName = 'fire';
 * console.log(PRESETS[name].pool); // additive
 * ```
 */
export type VfxPresetName = keyof typeof PRESETS;
/**
 * Narrows a string to a built-in preset name.
 *
 * @param name - Preset name to check.
 * @returns Whether the name belongs to the built-in table.
 * @example
 * ```ts
 * import { isPreset, PRESETS } from 'gameable/vfx';
 * const name: string = 'smoke';
 * if (isPreset(name)) console.log(PRESETS[name].rate); // 18
 * ```
 */
export function isPreset(name: string): name is VfxPresetName {
  return Object.prototype.hasOwnProperty.call(PRESETS, name);
}
