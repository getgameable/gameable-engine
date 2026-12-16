import { deviceHere, type DeviceKind } from './device.js';
import { installDiagnostics } from './diagnostics/store.js';

/**
 * Rendering quality; simulation always keeps its configured rate.
 *
 * @example
 * import type { QualityTier } from 'gameable/core';
 * const tier: QualityTier = 'low';
 * console.log(tier);
 */
export type QualityTier = 'low' | 'medium' | 'high';

/**
 * Engine-owned rendering controls.
 *
 * @example
 * import { createEngine } from 'gameable/core';
 * const engine = await createEngine({ canvas: document.createElement('canvas') });
 * engine.quality.set('medium');
 */
export interface Quality {
  readonly tier: QualityTier;
  readonly pixelRatioCap: number;
  readonly vfxCapacityScale: number;
  readonly characterBudgetScale: number;
  /** Select a tier and stop automatic changes. */
  set(tier: QualityTier): void;
  /** Observe structural quality changes; unsubscribe when disposing. */
  subscribe(listener: () => void): () => void;
}

const limits = {
  low: [1, 0.35, 0.4],
  medium: [1.5, 0.7, 0.7],
  high: [2, 1, 1],
} as const;

/**
 * Internal frame sampler, using the loop's measured real frame duration.
 *
 * @param initial Requested tier or automatic device selection.
 * @param device Device class from the shared detector.
 * @returns Quality controls and a reusable frame sampler.
 */
export function createQuality(
  initial: QualityTier | 'auto' = 'auto',
  device: DeviceKind = deviceHere(),
): Quality & { frame(dt: number): void } {
  let tier: QualityTier = initial === 'auto' ? (device === 'phone' ? 'medium' : 'high') : initial;
  let automatic = initial === 'auto';
  let slow = 0;
  let cooldown = 0;
  const listeners = new Set<() => void>();
  const change = (next: QualityTier): void => {
    if (tier === next) return;
    tier = next;
    for (const listener of listeners) listener();
  };
  return {
    get tier() {
      return tier;
    },
    get pixelRatioCap() {
      return limits[tier][0];
    },
    get vfxCapacityScale() {
      return limits[tier][1];
    },
    get characterBudgetScale() {
      return limits[tier][2];
    },
    set(next) {
      automatic = false;
      change(next);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    frame(dt) {
      if (!automatic || tier === 'low' || !Number.isFinite(dt) || dt <= 0) return;
      cooldown = Math.max(0, cooldown - dt);
      slow = dt > 0.0167 ? slow + dt : 0;
      if (slow + 1e-9 < 3 || cooldown > 1e-9) return;
      change(tier === 'high' ? 'medium' : 'low');
      slow = 0;
      cooldown = 10;
      installDiagnostics().report({
        code: 'GAMEABLE_QUALITY_LOWERED',
        severity: 'info',
        source: 'quality',
        phase: 'graphics',
        message: `Rendering quality lowered to ${tier}`,
      });
    },
  };
}
