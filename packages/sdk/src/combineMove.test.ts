import { describe, expect, it } from 'vitest';
import { combineMove } from './input';
import { TOUCH_PAD_INDEX } from './keycodes';
import { hold, stubInput } from './testing';
import type { InputState } from './types';

function pad(
  index: number,
  x: number,
  y: number,
  connected = true,
): InputState['gamepads'][number] {
  return { index, connected, axes: [x, y, 0, 0, 0, 0], buttons: 0, pressed: 0, released: 0 };
}

function move(state: InputState) {
  return combineMove(state, { x: 0, y: 0 });
}

describe('combineMove', () => {
  it('combines WASD and arrows without counting duplicate bindings twice', () => {
    const state = stubInput();
    hold(state, 'W');
    hold(state, 'ArrowUp');
    expect(move(state)).toEqual({ x: 0, y: 1 });
    hold(state, 'S');
    hold(state, 'ArrowLeft');
    expect(move(state)).toEqual({ x: -1, y: 0 });
  });

  it('moves with only the left touch stick and flips y to forward', () => {
    const state = stubInput();
    state.gamepads = [pad(TOUCH_PAD_INDEX, 0, -1)];
    expect(move(state)).toEqual({ x: 0, y: 1 });
  });

  it('uses the first connected physical gamepad, alongside the touch pad', () => {
    const state = stubInput();
    state.gamepads = [pad(0, -1, 0, false), pad(1, 1, 0), pad(2, -1, 0)];
    expect(move(state)).toEqual({ x: 1, y: 0 });
    state.gamepads = [pad(1, 1, 0), pad(TOUCH_PAD_INDEX, -1, 0)];
    expect(move(state)).toEqual({ x: 0, y: 0 });
  });

  it('clamps keys and sticks together to the unit circle', () => {
    const state = stubInput();
    hold(state, 'W');
    state.gamepads = [pad(0, 1, 0), pad(TOUCH_PAD_INDEX, 0, -1)];
    const result = move(state);
    expect(result.x).toBeCloseTo(1 / Math.sqrt(5));
    expect(result.y).toBeCloseTo(2 / Math.sqrt(5));
    expect(Math.hypot(result.x, result.y)).toBeCloseTo(1);
  });

  it('applies a radial deadzone and rescales the remaining stick range', () => {
    const state = stubInput();
    state.gamepads = [pad(0, 0.1, 0.1)];
    expect(move(state)).toEqual({ x: 0, y: 0 });
    state.gamepads = [pad(0, 0.15, 0)];
    expect(move(state)).toEqual({ x: 0, y: 0 });
    state.gamepads = [pad(0, 0.575, 0)];
    expect(move(state).x).toBeCloseTo(0.5);
  });

  it('normalizes keyboard and stick diagonals and reuses the destination', () => {
    const state = stubInput();
    hold(state, 'W');
    hold(state, 'D');
    const out = { x: 0, y: 0 };
    expect(combineMove(state, out)).toBe(out);
    expect(out.x).toBeCloseTo(Math.SQRT1_2);
    expect(out.y).toBeCloseTo(Math.SQRT1_2);
    state.keys.down.fill(0);
    state.gamepads = [pad(0, 1, -1)];
    expect(move(state)).toEqual(out);
  });
});
