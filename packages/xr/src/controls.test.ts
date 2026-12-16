import { describe, expect, it } from 'vitest';

import { smoothTurn, SNAP_STEP, snapTurn, stickKeys } from './controls';

describe('stickKeys', () => {
  it('reads forward as W (stick up is negative y), the others likewise, within the dead zone nothing', () => {
    expect(stickKeys(0, -1)).toEqual({ KeyW: true, KeyS: false, KeyA: false, KeyD: false });
    expect(stickKeys(0, 1)).toEqual({ KeyW: false, KeyS: true, KeyA: false, KeyD: false });
    expect(stickKeys(-1, 0)).toEqual({ KeyW: false, KeyS: false, KeyA: true, KeyD: false });
    expect(stickKeys(0.8, -0.8)).toEqual({ KeyW: true, KeyS: false, KeyA: false, KeyD: true });
    expect(stickKeys(0.2, -0.2)).toEqual({ KeyW: false, KeyS: false, KeyA: false, KeyD: false });
  });
});

describe('snapTurn', () => {
  it('turns one step per flick and re-arms when the stick comes back', () => {
    const state = { armed: true };
    expect(snapTurn(state, 0.9)).toBe(-SNAP_STEP);
    expect(snapTurn(state, 0.9)).toBe(0);
    expect(snapTurn(state, 0.5)).toBe(0);
    expect(snapTurn(state, 0.1)).toBe(0);
    expect(snapTurn(state, -0.8)).toBe(SNAP_STEP);
  });
});

describe('smoothTurn', () => {
  it('turns at full speed when the stick is pushed all the way, nothing within the dead zone', () => {
    expect(smoothTurn(1, 0.05)).toBeCloseTo(-(Math.PI / 3) * 0.05);
    expect(smoothTurn(-1, 0.05)).toBeCloseTo((Math.PI / 3) * 0.05);
    expect(smoothTurn(0.2, 0.05)).toBe(0);
    // Half way past the dead zone: half the speed.
    expect(smoothTurn(0.75, 0.05)).toBeCloseTo(-(Math.PI / 6) * 0.05);
  });

  it('caps a long frame', () => {
    expect(smoothTurn(1, 5)).toBeCloseTo(-(Math.PI / 3) * 0.1);
  });
});
