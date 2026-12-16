/**
 * Bus effects, occlusion and distance low-pass for `gameable/audio`: the
 * settings. The chain itself is built in `effects.ts`.
 */

/** A named bus-effect setting. `dry` is every stage transparent. */
export type FxPreset =
  'dry' | 'room' | 'hall' | 'cave' | 'underwater' | 'radio' | 'muffled' | 'arena';

/** Every preset name, in a fixed order (the WIT `fx-preset` order). */
export const FX_PRESETS: readonly FxPreset[] = [
  'dry',
  'room',
  'hall',
  'cave',
  'underwater',
  'radio',
  'muffled',
  'arena',
];

/**
 * One bus's effect setting: a preset, and optional fields that override that
 * preset's own value for this call.
 */
export interface BusFx {
  /** The base setting. Defaults to `'dry'`. */
  preset?: FxPreset;
  /** Reverb wet level, 0..1. 0 is no reverb. */
  reverb?: number;
  /** Low-pass cutoff in Hz. 22000 or more is off. */
  lowpassHz?: number;
  /** High-pass cutoff in Hz. 10 or less is off. */
  highpassHz?: number;
  /** Whether the bus runs through a compressor. */
  compressor?: boolean;
}

/** The distance low-pass curve applied to every positioned voice. */
export interface DistanceLowpass {
  /** Metres up to which the voice is unfiltered. Default 8. */
  near: number;
  /** Metres at which the cutoff reaches `minHz`. Default 80. */
  far: number;
  /** Cutoff at and beyond `far`, in Hz. Default 2500. */
  minHz: number;
}

/** The default distance curve. */
export const DEFAULT_DISTANCE_LOWPASS: Readonly<DistanceLowpass> = {
  near: 8,
  far: 80,
  minHz: 2500,
};
