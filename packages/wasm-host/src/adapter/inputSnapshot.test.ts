import { describe, expect, it } from 'vitest';
import type { InputService } from '@gameable/input';
import { copyInputState, createInputSnapshot } from './inputSnapshot';

describe('public input snapshots', () => {
  it('creates fresh neutral snapshots without shared mutable fields', () => {
    const first = createInputSnapshot();
    const second = createInputSnapshot();
    for (const keys of [first.down, first.pressed, first.released]) {
      expect(Array.from(keys).every((word) => word === 0)).toBe(true);
    }
    expect(Object.values(first.mods).every((value) => value === false)).toBe(true);
    expect(first.mouse).toEqual({
      x: 0,
      y: 0,
      dx: 0,
      dy: 0,
      wheel: 0,
      buttons: 0,
      pressed: 0,
      released: 0,
      locked: false,
    });
    expect(first.gamepads).toEqual([]);
    expect(first.focused).toBe(true);
    first.down[0] = 1;
    first.mods.shift = true;
    first.mouse.x = 7;
    expect(second.down[0]).toBe(0);
    expect(second.mods.shift).toBe(false);
    expect(second.mouse.x).toBe(0);
  });

  it('renames key lanes, decodes every modifier bit and copies mouse and focus', () => {
    const source = createInputSnapshot();
    const state = {
      keysDown: source.down,
      keysPressed: source.pressed,
      keysReleased: source.released,
      mouse: { ...source.mouse, x: 4, dy: -2, buttons: 3, locked: true },
      mods: 0,
      gamepads: source.gamepads,
      focused: false,
    };
    const target = createInputSnapshot();
    const names = ['shift', 'ctrl', 'alt', 'meta', 'capsLock', 'numLock'] as const;
    for (let bit = 0; bit < names.length; bit += 1) {
      state.mods = 1 << bit;
      copyInputState(state as InputService['state'], target);
      for (let index = 0; index < names.length; index += 1)
        expect(target.mods[names[index]]).toBe(index === bit);
    }
    state.mods = 0;
    copyInputState(state as InputService['state'], target);
    expect(Object.values(target.mods).every((value) => !value)).toBe(true);
    expect(target.down).toBe(state.keysDown);
    expect(target.pressed).toBe(state.keysPressed);
    expect(target.released).toBe(state.keysReleased);
    expect(target.gamepads).toBe(state.gamepads);
    expect(target.mouse).toEqual(state.mouse);
    expect(target.mouse).not.toBe(state.mouse);
    expect(target.focused).toBe(false);
  });
});
