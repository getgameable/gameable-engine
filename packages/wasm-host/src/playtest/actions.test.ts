import { describe, expect, it } from 'vitest';

import { KEY_WORDS, keyIndex, readKeyBit } from '@gameable/sdk/keycodes';

import {
  foldInput,
  InputWriter,
  moveClass,
  moveX,
  moveY,
  turnClass,
  type PlaytestInput,
} from './actions';
import { HEAD, MOVE_NONE, TURN_NONE, TURN_PIXELS } from './schema';

/** @returns A neutral input block. */
function blank(): PlaytestInput {
  return {
    down: new Uint32Array(KEY_WORDS),
    pressed: new Uint32Array(KEY_WORDS),
    released: new Uint32Array(KEY_WORDS),
    mods: { shift: false },
    mouse: { dx: 0, dy: 0, wheel: 0, buttons: 0, pressed: 0, released: 0, locked: false },
    gamepads: [],
    focused: true,
  };
}

/**
 * @param input An input block.
 * @param key A key name.
 */
function hold(input: PlaytestInput, key: string): void {
  const index = keyIndex(key);
  input.down[index >>> 5] = (input.down[index >>> 5] ?? 0) | (1 << (index & 31));
}

describe('move classes', () => {
  it('round-trips every direction', () => {
    for (let x = -1; x <= 1; x += 1)
      for (let y = -1; y <= 1; y += 1) {
        const move = moveClass(x, y);
        expect([moveX(move), moveY(move)]).toEqual([x, y]);
      }
    expect(moveClass(0, 0)).toBe(MOVE_NONE);
  });

  it('folds mouse pixels into the turn classes', () => {
    expect(turnClass(0)).toBe(TURN_NONE);
    expect(turnClass(-40)).toBe(0);
    expect(turnClass(40)).toBe(4);
    for (let c = 0; c < TURN_PIXELS.length; c += 1) expect(turnClass(TURN_PIXELS[c] ?? 0)).toBe(c);
  });
});

describe('foldInput', () => {
  it('reads keys, arrows, the mouse and a stick', () => {
    const input = blank();
    hold(input, 'KeyW');
    hold(input, 'ArrowRight');
    hold(input, 'Space');
    hold(input, 'ShiftLeft');
    input.mouse.buttons = 1;
    input.mouse.dx = 20;
    const action = new Uint8Array(6);
    foldInput(input, action);
    expect(action[HEAD.move]).toBe(moveClass(1, 1));
    expect(action[HEAD.turn]).toBe(4);
    expect(action[HEAD.jump]).toBe(1);
    expect(action[HEAD.primary]).toBe(1);
    expect(action[HEAD.sprint]).toBe(1);

    const pad = blank();
    pad.gamepads = [{ connected: true, axes: [-0.9, -0.8, 0, 0] }];
    foldInput(pad, action);
    expect(action[HEAD.move]).toBe(moveClass(-1, 1));
  });
});

describe('InputWriter', () => {
  it('writes an action as keys with edges, and folds back to the same action', () => {
    const writer = new InputWriter();
    const input = blank();
    const human = input.down;
    const action = new Uint8Array([moveClass(-1, 1), 3, 1, 0, 1, 1]);
    writer.write(action, input);
    expect(input.down).not.toBe(human); // the input module's bitsets are never written
    expect(readKeyBit(input.down, keyIndex('KeyA'))).toBe(true);
    expect(readKeyBit(input.down, keyIndex('KeyW'))).toBe(true);
    expect(readKeyBit(input.pressed, keyIndex('Space'))).toBe(true);
    // The turn eases in: a quarter of the way the first step, nearly there after twenty.
    expect(input.mouse.dx).toBeCloseTo((TURN_PIXELS[3] ?? 0) * 0.25, 6);
    expect(input.mouse.locked).toBe(true);
    for (let i = 0; i < 20; i += 1) writer.write(action, input);
    expect(input.mouse.dx).toBeCloseTo(TURN_PIXELS[3] ?? 0, 1);
    const back = new Uint8Array(6);
    foldInput(input, back);
    expect(Array.from(back)).toEqual(Array.from(action));
    // A class that flips for one step barely moves the camera, and reset() brings the mouse to rest.
    writer.write(new Uint8Array([moveClass(-1, 1), 0, 1, 0, 1, 1]), input);
    expect(Math.abs(input.mouse.dx)).toBeLessThan(1);
    writer.reset();
    writer.write(new Uint8Array([moveClass(-1, 1), 2, 1, 0, 1, 1]), input);
    expect(input.mouse.dx).toBe(0);

    // Held a second step: no new press; let go: a release.
    writer.write(action, input);
    expect(readKeyBit(input.pressed, keyIndex('Space'))).toBe(false);
    action[HEAD.jump] = 0;
    writer.write(action, input);
    expect(readKeyBit(input.released, keyIndex('Space'))).toBe(true);
  });

  it('replays recorded keys exactly', () => {
    const writer = new InputWriter();
    const input = blank();
    const keys = new Uint32Array(KEY_WORDS);
    keys[0] = 0b1011;
    writer.replay(keys, 3, -2, 1, input);
    expect(Array.from(input.down)).toEqual(Array.from(keys));
    expect(Array.from(input.pressed)).toEqual(Array.from(keys));
    expect(input.mouse).toMatchObject({ dx: 3, dy: -2, buttons: 1, pressed: 1 });
  });
});
