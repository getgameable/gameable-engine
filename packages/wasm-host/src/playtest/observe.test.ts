import { describe, expect, it } from 'vitest';

import { boxWorld } from '../testing/boxWorld';
import { Observer } from './observe';
import { HEIGHT_BLOCKED, HEIGHT_COLS, HEIGHT_SCALE, HEIGHT_VOID, OBS } from './schema';
import { createPlayerState } from './track';

/**
 * The height map's value at a cell.
 *
 * @param obs The observation.
 * @param row The row, 0 just behind the player.
 * @param col The column, 0 on the left.
 * @returns The value.
 */
function cell(obs: Float32Array, row: number, col: number): number {
  return obs[OBS.heights + row * HEIGHT_COLS + col] ?? Number.NaN;
}

describe('Observer', () => {
  // Facing -Z: forward is -Z, right is +X. The player's middle is 0.9 m above its feet at y = 12.
  const heading = { fx: 0, fz: -1 };
  const noGoal = { set: false, x: 0, y: 0, z: 0, entity: 0 };
  const player = createPlayerState();
  Object.assign(player, { found: true, body: 99, x: 0, y: 12.9, z: 0, grounded: true, ground: 1 });

  it('sees a ledge above it, a gap ahead and a wall beside it', () => {
    const world = boxWorld([
      // The floor it stands on: z from 1 down to -1.
      { x: [-1.6, 1.6], z: [-1, 1], top: 12 },
      // A ledge 1.5 m up from z -1.2 to -3, then nothing: a gap.
      { x: [-1.6, 1.6], z: [-3, -1.2], top: 13.5 },
      // A tall wall along its right, 2 m over.
      { x: [1.8, 2.5], z: [-10, 10], top: 30, bottom: 0 },
    ]);
    const observer = new Observer();
    expect(observer.build(player, heading, noGoal, world)).toBe(true);
    const obs = observer.obs;
    const middle = (HEIGHT_COLS - 1) / 2;
    // Rows stand at -0.5, 0.5, 1.5, 2.5, 3.5 ... metres ahead.
    expect(cell(obs, 0, middle)).toBeCloseTo(0, 3);
    expect(cell(obs, 1, middle)).toBeCloseTo(0, 3);
    expect(cell(obs, 2, middle)).toBeCloseTo(1.5 / HEIGHT_SCALE, 3);
    expect(cell(obs, 4, middle)).toBe(HEIGHT_VOID);
    // The rightmost column runs inside the wall.
    expect(cell(obs, 1, HEIGHT_COLS - 1)).toBe(HEIGHT_BLOCKED);
    // The drop straight ahead, for the reports: the ledge rises, the gap never comes back.
    expect(observer.dropAhead(2)).toBeCloseTo(-1.5, 3);
    expect(observer.dropAhead(4)).toBe(Number.POSITIVE_INFINITY);
  });

  it('points at the next waypoint and says when it takes a jump', () => {
    const observer = new Observer();
    // 3 m ahead and 3 m to the right, 1 m up from the feet.
    const waypoint = { set: true, x: 3, y: 13, z: -3, jump: true };
    observer.build(player, heading, noGoal, null, null, waypoint);
    const obs = observer.obs;
    expect(obs[OBS.waypoint]).toBeCloseTo(Math.SQRT1_2, 4);
    expect(obs[OBS.waypoint + 1]).toBeCloseTo(Math.SQRT1_2, 4);
    expect(obs[OBS.waypoint + 2]).toBeCloseTo(Math.log1p(Math.hypot(3, 3)) / 5, 4);
    expect(obs[OBS.waypoint + 3]).toBeCloseTo(1 / 5, 4);
    expect(obs[OBS.waypoint + 4]).toBe(1);
    // Without a route, nothing.
    observer.build(player, heading, noGoal, null, null, null);
    expect(Array.from(observer.obs.subarray(OBS.waypoint, OBS.waypoint + 5))).toEqual([
      0, 0, 0, 0, 0,
    ]);
  });
});
