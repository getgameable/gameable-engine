import { describe, expect, it } from 'vitest';

import {
  ARRIVED,
  catchUp,
  COMFORT_DEFAULTS,
  createFollowState,
  narrowStep,
  SNAP_NARROW_SECONDS,
  yawDelta,
} from './comfort';

const DT = 1 / 72;

describe('yawDelta', () => {
  it('takes the short way round', () => {
    expect(yawDelta(0, Math.PI / 2)).toBeCloseTo(Math.PI / 2);
    expect(yawDelta(3, -3)).toBeCloseTo(2 * Math.PI - 6);
    expect(yawDelta(-3, 3)).toBeCloseTo(-(2 * Math.PI - 6));
  });
});

describe('catchUp', () => {
  it('takes the first sample as it comes and holds', () => {
    const state = createFollowState();
    catchUp(state, { at: [1, 0, 2], facing: 0.5 }, DT);
    expect(state.started).toBe(true);
    expect(state.at).toEqual([1, 0, 2]);
    expect(state.facing).toBe(0.5);
    expect(state.moving).toBe(false);
  });

  it('holds still while the hero stays within the dead zone', () => {
    const state = createFollowState();
    catchUp(state, { at: [0, 0, 0], facing: 0 }, DT);
    for (let i = 0; i < 50; i += 1) catchUp(state, { at: [0.2, 0, 0.2], facing: 0.1 }, DT);
    expect(state.at).toEqual([0, 0, 0]);
    expect(state.facing).toBe(0);
    expect(state.moving).toBe(false);
  });

  it('glides after a hero that walked out of the dead zone, and holds again once it has arrived', () => {
    const state = createFollowState();
    catchUp(state, { at: [0, 0, 0], facing: 0 }, DT);
    catchUp(state, { at: [0, 0, -1], facing: 0 }, DT);
    expect(state.moving).toBe(true);
    // Part of the way after one frame, not all of it.
    expect(state.at[2]).toBeLessThan(0);
    expect(state.at[2]).toBeGreaterThan(-1);
    for (let i = 0; i < 120; i += 1) catchUp(state, { at: [0, 0, -1], facing: 0 }, DT);
    expect(state.at[2]).toBe(-1);
    expect(state.moving).toBe(false);
  });

  it('follows a turn past the yaw dead zone', () => {
    const state = createFollowState();
    catchUp(state, { at: [0, 0, 0], facing: 0 }, DT);
    catchUp(state, { at: [0, 0, 0], facing: 0.1 }, DT);
    expect(state.facing).toBe(0);
    for (let i = 0; i < 120; i += 1) catchUp(state, { at: [0, 0, 0], facing: 1 }, DT);
    expect(state.facing).toBeCloseTo(1, 6);
  });

  it('snaps in one step when asked, narrowed for a moment', () => {
    const state = createFollowState();
    catchUp(state, { at: [0, 0, 0], facing: 0 }, DT, { catchUp: 'snap' });
    catchUp(state, { at: [2, 0, 0], facing: 1 }, DT, { catchUp: 'snap' });
    expect(state.at).toEqual([2, 0, 0]);
    expect(state.facing).toBe(1);
    expect(state.moving).toBe(true);
    expect(state.narrowLeft).toBe(SNAP_NARROW_SECONDS);
    let frames = 0;
    while (state.moving && frames < 100) {
      catchUp(state, { at: [2, 0, 0], facing: 1 }, DT, { catchUp: 'snap' });
      frames += 1;
    }
    expect(frames).toBeGreaterThan(10);
    expect(frames).toBeLessThan(30);
  });

  it('follows a change of floor height', () => {
    const state = createFollowState();
    catchUp(state, { at: [0, 0, 0], facing: 0 }, DT);
    for (let i = 0; i < 150; i += 1) catchUp(state, { at: [0, 1, 0], facing: 0 }, DT);
    expect(state.at[1]).toBe(1);
  });

  it('caps a long frame so one stall does not teleport the glide', () => {
    const state = createFollowState();
    catchUp(state, { at: [0, 0, 0], facing: 0 }, DT);
    catchUp(state, { at: [0, 0, -5], facing: 0 }, 2);
    expect(state.at[2]).toBeGreaterThan(-5 + ARRIVED);
  });

  it('documents its defaults', () => {
    expect(COMFORT_DEFAULTS).toEqual({ turn: 'smooth', catchUp: 'glide', narrow: true, deadZone: 0.35, yawDeadZone: 0.2 });
  });
});

describe('narrowStep', () => {
  it('closes quickly and opens gently', () => {
    const closing = narrowStep(1, true, 0.1);
    expect(closing).toBeLessThan(0.4);
    expect(closing).toBeGreaterThan(0);
    const opening = narrowStep(0, false, 0.1);
    expect(opening).toBeGreaterThan(0.4);
    expect(opening).toBeLessThan(1);
    let open = 0;
    for (let i = 0; i < 72; i += 1) open = narrowStep(open, false, 1 / 72);
    expect(open).toBeCloseTo(1, 2);
  });
});
