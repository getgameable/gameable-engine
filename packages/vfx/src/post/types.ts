/**
 * Structural copy of jco's post-cmd: omitted fields retain their current value.
 *
 * @example
 * ```ts
 * import type { PostCommand } from 'gameable/vfx';
 * const command: PostCommand = { reset: false, exposure: 2 };
 * console.log(command.exposure);
 * ```
 */
export interface PostCommand {
  reset: boolean;
  bloom?: number;
  bloomThreshold?: number;
  bloomRadius?: number;
  exposure?: number;
  toneMapping?: 'none' | 'aces' | 'agx' | 'neutral';
  contrast?: number;
  saturation?: number;
  tint?: { x: number; y: number; z: number };
  vignette?: number;
  fogColor?: { x: number; y: number; z: number };
  fogDensity?: number;
}

/**
 * Resolved post settings. Colours are linear RGB.
 *
 * @example
 * ```ts
 * import { NEUTRAL_POST, type PostSettings } from 'gameable/vfx';
 * const look: PostSettings = { ...NEUTRAL_POST, exposure: 2 };
 * console.log(look.exposure);
 * ```
 */
export interface PostSettings {
  readonly bloom: number;
  readonly bloomThreshold: number;
  readonly bloomRadius: number;
  readonly exposure: number;
  readonly toneMapping: NonNullable<PostCommand['toneMapping']>;
  readonly contrast: number;
  readonly saturation: number;
  readonly tint: readonly [number, number, number];
  readonly vignette: number;
  readonly fogColor: readonly [number, number, number];
  readonly fogDensity: number;
}

/**
 * Neutral look: no target, no full-screen pass, no fog.
 *
 * @example
 * ```ts
 * import { NEUTRAL_POST } from 'gameable/vfx';
 * console.log(NEUTRAL_POST.exposure); // 1
 * ```
 */
export const NEUTRAL_POST: PostSettings = Object.freeze({
  bloom: 0,
  bloomThreshold: 1,
  bloomRadius: 0.4,
  exposure: 1,
  toneMapping: 'none',
  contrast: 1,
  saturation: 1,
  tint: Object.freeze([1, 1, 1] as const),
  vignette: 0,
  fogColor: Object.freeze([0.5, 0.55, 0.6] as const),
  fogDensity: 0,
});
