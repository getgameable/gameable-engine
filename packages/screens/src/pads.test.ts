import { describe, expect, it } from 'vitest';

import { createPads } from './pads';

/**
 * A controller with these buttons pressed and these axes.
 *
 * @param index Its slot.
 * @param pressed The buttons pressed, by their place.
 * @param axes The left stick.
 * @returns The controller.
 */
function pad(index: number, pressed: number[] = [], axes: number[] = [0, 0]): Gamepad {
  const buttons = Array.from({ length: 17 }, (_, i) => ({
    pressed: pressed.includes(i),
    touched: false,
    value: pressed.includes(i) ? 1 : 0,
  }));
  return {
    index,
    connected: true,
    axes,
    buttons,
    id: `pad ${String(index)}`,
    mapping: 'standard',
    timestamp: 0,
  } as unknown as Gamepad;
}

describe('pads', () => {
  it('lists the connected controllers in order and reads the standard layout', () => {
    let list: (Gamepad | null)[] = [null, pad(1, [0, 2, 7], [0.6, -0.7])];
    const pads = createPads({ getGamepads: () => list });
    expect(pads.list().map((p) => p.index)).toEqual([1]);
    const r = pads.read(0)!;
    expect(r).toMatchObject({
      x: 1,
      y: 1,
      south: true,
      west: true,
      r2: true,
      east: false,
      l1: false,
    });
    expect(pads.read(1)).toBeNull();
    list = [pad(0, [14, 13])];
    expect(pads.read(0)).toMatchObject({ x: -1, y: -1 });
  });

  it('gives a menu step once per push', () => {
    let list: (Gamepad | null)[] = [pad(0, [0])];
    const pads = createPads({ getGamepads: () => list });
    expect(pads.steps()).toEqual([{ who: 0, step: 'ok' }]);
    expect(pads.steps()).toEqual([]);
    list = [pad(0, [], [0, 0.9])];
    expect(pads.steps()).toEqual([{ who: 0, step: 'down' }]);
    list = [pad(0, [9], [0, 0])];
    expect(pads.steps()).toEqual([{ who: 0, step: 'menu' }]);
  });

  it('forgets what a pad held when it leaves, so a press on its return is a step', () => {
    let list: (Gamepad | null)[] = [pad(0, [0])];
    const pads = createPads({ getGamepads: () => list });
    expect(pads.steps()).toEqual([{ who: 0, step: 'ok' }]);
    list = [];
    expect(pads.steps()).toEqual([]);
    list = [pad(0, [0])];
    expect(pads.steps()).toEqual([{ who: 0, step: 'ok' }]);
  });
});
