import type { Vec3 } from './views.js';

/**
 * Exclusive two-controller ownership and tracked release velocity, allocated once.
 *
 * @returns Persistent ownership and velocity tracker.
 * @example const hands = createGrabTracker(); hands.take(0, 12, [0, 1, 0]);
 */
export function createGrabTracker() {
  const ids = new Uint32Array(2);
  const positions = new Float64Array(6);
  const velocities = new Float64Array(6);
  return {
    /**
     * Body held by this hand, or zero.
     *
     * @param hand Left (0) or right (1).
     * @returns Held body id, or zero.
     */
    held(hand: number): number {
      return ids[hand] ?? 0;
    },
    /**
     * Acquire an unheld body; either hand can hold a different body.
     *
     * @param hand Left (0) or right (1).
     * @param body Nonzero physics body id.
     * @param at Initial hand position.
     * @returns Whether ownership was acquired.
     */
    take(hand: number, body: number, at: Vec3): boolean {
      if ((hand !== 0 && hand !== 1) || body <= 0 || ids[hand] || ids.includes(body)) return false;
      ids[hand] = body;
      for (let k = 0; k < 3; k++) {
        positions[hand * 3 + k] = at[k];
        velocities[hand * 3 + k] = 0;
      }
      return true;
    },
    /**
     * Sample a held pose. Invalid time resets velocity rather than throwing on stale tracking.
     *
     * @param hand Left (0) or right (1).
     * @param at Current hand position.
     * @param dt Seconds since the preceding sample.
     */
    move(hand: number, at: Vec3, dt: number): void {
      if (!ids[hand]) return;
      for (let k = 0; k < 3; k++) {
        const slot = hand * 3 + k;
        velocities[slot] = dt > 0 && dt <= 0.1 ? (at[k] - positions[slot]) / dt : 0;
        positions[slot] = at[k];
      }
    },
    /**
     * Release into caller-owned velocity; clamp tracking spikes to a safe speed.
     *
     * @param hand Left (0) or right (1).
     * @param out Reusable release velocity destination.
     * @returns Released body id, or zero.
     */
    release(hand: number, out: [number, number, number]): number {
      const body = ids[hand] ?? 0;
      if (!body) {
        out.fill(0);
        return 0;
      }
      const slot = hand * 3;
      const speed = Math.hypot(velocities[slot], velocities[slot + 1], velocities[slot + 2]);
      const scale = speed > 12 ? 12 / speed : 1;
      for (let k = 0; k < 3; k++) out[k] = velocities[slot + k] * scale;
      ids[hand] = 0;
      return body;
    },
  };
}
