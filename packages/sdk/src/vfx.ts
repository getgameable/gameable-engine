/** Particle and post commands for the optional vfx feature. */
import { requireRuntime } from './state';
import type { EffectId, Entity, ToneMapping, Vec3, VfxPreset } from './types';

/**
 * Burst direction, size, brightness and colour overrides.
 *
 * @example
 * ```ts
 * import { vfx, type BurstOptions } from 'gameable';
 * const options: BurstOptions = { scale: 2 };
 * vfx.burst('explosion', { x: 0, y: 1, z: 0 }, options);
 * ```
 */
export interface BurstOptions {
  /** Emission direction; absent uses the preset's own direction. */
  direction?: Vec3;
  /** Size multiplier, default 1. */
  scale?: number;
  /** Count and brightness multiplier, default 1. */
  intensity?: number;
  /** Linear RGB override; values over 1 glow under bloom. */
  tint?: Vec3;
}

/**
 * A persistent emitter's position or entity attachment, plus burst overrides.
 *
 * @example
 * ```ts
 * import { vfx, type StartOptions } from 'gameable';
 * const options: StartOptions = { at: { x: 0, y: 1, z: 0 } };
 * const id = vfx.start('fire', options);
 * vfx.stop(id);
 * ```
 */
export interface StartOptions extends BurstOptions {
  /** World position, or offset when attached to an entity; defaults to zero. */
  at?: Vec3;
  /** Follow this entity. */
  entity?: Entity;
}

/**
 * Partial post settings. Omitted fields retain the host's current values.
 *
 * @example
 * ```ts
 * import { vfx, type PostSettings } from 'gameable';
 * const settings: PostSettings = { reset: true, bloom: 0.4, toneMapping: 'aces' };
 * vfx.post(settings);
 * ```
 */
export interface PostSettings {
  /** Return to neutral before applying the supplied fields. */
  reset?: boolean;
  /** Bloom strength; neutral 0. */
  bloom?: number;
  /** Bloom threshold in linear light; neutral 1. */
  bloomThreshold?: number;
  /** Bloom radius; neutral 0.4. */
  bloomRadius?: number;
  /** Exposure multiplier; neutral 1. */
  exposure?: number;
  /** Tone mapping; neutral 'none'. */
  toneMapping?: ToneMapping;
  /** Contrast multiplier; neutral 1. */
  contrast?: number;
  /** Saturation multiplier; neutral 1. */
  saturation?: number;
  /** Linear RGB grade; neutral (1, 1, 1). */
  tint?: Vec3;
  /** Vignette strength; neutral 0. */
  vignette?: number;
  /** Fog linear RGB colour; neutral (0.5, 0.55, 0.6). */
  fogColor?: Vec3;
  /** Exponential fog density; neutral 0. */
  fogDensity?: number;
}

/**
 * Emit particles and change the page's look. Declare `features: { vfx: true }`.
 * Options and vectors are copied; reuse them in frame callbacks.
 *
 * @example
 * ```ts
 * import { defineGame, vfx } from 'gameable';
 * export default defineGame({
 *   features: { vfx: true },
 *   init() {
 *     vfx.burst('hit-sparks', { x: 0, y: 1, z: 0 });
 *     vfx.post({ bloom: 0.5 });
 *   },
 * });
 * ```
 */
export const vfx = {
  /**
   * Play a one-shot preset at a world position.
   *
   * @param preset Built-in preset name.
   * @param at World position.
   * @param options Optional overrides.
   * @returns Nothing.
   * @example
   * ```ts
   * import { vfx } from 'gameable';
   * vfx.burst('dust', { x: 0, y: 0, z: 0 });
   * ```
   */
  burst(preset: VfxPreset, at: Vec3, options?: BurstOptions): void {
    const d = options?.direction;
    requireRuntime().commands.effect(
      'play',
      0,
      preset,
      at.x,
      at.y,
      at.z,
      d?.x ?? 0,
      d?.y ?? 0,
      d?.z ?? 0,
      undefined,
      options?.scale ?? 1,
      options?.intensity ?? 1,
      options?.tint,
    );
  },

  /**
   * Start an emitter that runs until stopped.
   *
   * @param preset Built-in preset name.
   * @param options Position or entity attachment and overrides.
   * @returns A guest-minted effect handle.
   * @example
   * ```ts
   * import { vfx } from 'gameable';
   * const id = vfx.start('smoke', { at: { x: 0, y: 0, z: 0 } });
   * vfx.stop(id);
   * ```
   */
  start(preset: VfxPreset, options: StartOptions): EffectId {
    const rt = requireRuntime();
    const id = rt.nextEffect;
    rt.nextEffect += 1;
    const at = options.at;
    const d = options.direction;
    rt.commands.effect(
      'play',
      id,
      preset,
      at?.x ?? 0,
      at?.y ?? 0,
      at?.z ?? 0,
      d?.x ?? 0,
      d?.y ?? 0,
      d?.z ?? 0,
      options.entity,
      options.scale ?? 1,
      options.intensity ?? 1,
      options.tint,
    );
    return id;
  },

  /**
   * Move an emitter (or change its entity offset).
   *
   * @param id Handle from start; 0 is ignored.
   * @param at Position or offset.
   * @returns Nothing.
   * @example
   * ```ts
   * import { vfx } from 'gameable';
   * const id = vfx.start('fire', {});
   * vfx.move(id, { x: 1, y: 0, z: 0 });
   * ```
   */
  move(id: EffectId, at: Vec3): void {
    if (id === 0) return;
    requireRuntime().commands.effect(
      'move',
      id,
      '',
      at.x,
      at.y,
      at.z,
      0,
      0,
      0,
      undefined,
      1,
      1,
      undefined,
    );
  },

  /**
   * Stop an emitter.
   *
   * @param id Handle from start; 0 is ignored.
   * @returns Nothing.
   * @example
   * ```ts
   * import { vfx } from 'gameable';
   * const id = vfx.start('trail', {});
   * vfx.stop(id);
   * ```
   */
  stop(id: EffectId): void {
    if (id === 0) return;
    requireRuntime().commands.effect('stop', id, '', 0, 0, 0, 0, 0, 0, undefined, 1, 1, undefined);
  },

  /**
   * Apply partial post settings.
   *
   * @param settings Fields to change; reset first restores neutral values.
   * @returns Nothing.
   * @example
   * ```ts
   * import { vfx } from 'gameable';
   * vfx.post({ reset: true, exposure: 1.2 });
   * ```
   */
  post(settings: PostSettings): void {
    requireRuntime().commands.setPost(settings);
  },
};
