import { describe, expect, it } from 'vitest';
import { compileActions } from './actions';
import { defineGame } from './defineGame';
import { createInputFacade } from './input';
import { makeLanes } from './inputLanes';
import { keyIndex, TOUCH_PAD_INDEX, writeKeyBit } from './keycodes';
import { createGuest } from './runtime';
import { createStubHost, stubConfig, stubFrame, stubInput, hold } from './testing';

describe('declared guest actions', () => {
  it('fires from a key, any connected physical gamepad button, and a touch tap', () => {
    const readings: boolean[][] = [];
    const guest = createGuest(
      createStubHost(),
      defineGame({
        actions: { fire: { keys: ['Space'], gamepad: [7], touch: 'tap' } },
        update(ctx) {
          const fire = ctx.input.action('fire');
          readings.push([fire.down, fire.pressed, fire.released]);
        },
      }),
    );
    guest.init(stubConfig());
    const key = stubInput();
    hold(key, 'Space');
    guest.tick(stubFrame(0, key));
    const pad = stubInput();
    pad.gamepads = [
      { index: 2, connected: true, buttons: 128, pressed: 128, released: 0, axes: [] },
    ];
    guest.tick(stubFrame(1, pad));
    pad.gamepads[0].buttons = 0;
    pad.gamepads[0].pressed = 0;
    pad.gamepads[0].released = 128;
    guest.tick(stubFrame(2, pad));
    const tap = stubInput();
    writeKeyBit(tap.keys.pressed, keyIndex('Tap'), true);
    writeKeyBit(tap.keys.released, keyIndex('Tap'), true);
    guest.tick(stubFrame(3, tap));
    expect(readings).toEqual([
      [true, true, false],
      [true, true, false],
      [false, false, true],
      [false, true, true],
    ]);
    guest.shutdown();
  });

  it('merges named axis keys, selected touch stick and first physical pad with radial deadzone', () => {
    const lanes = makeLanes();
    const actions = compileActions({
      move: { axis2: ['J', 'L', 'K', 'I'], stick: 'right', gamepadAxes: [2, 3] },
    });
    const input = createInputFacade(
      () => lanes,
      { x: 0, y: 0 },
      () => actions,
    );
    lanes.gamepadCount = 3;
    const pad = lanes.gamepads[0];
    pad.connected = true;
    pad.index = 2;
    pad.axes[3] = -1;
    const touch = lanes.gamepads[1];
    touch.connected = true;
    touch.index = TOUCH_PAD_INDEX;
    touch.axes[2] = -1;
    const second = lanes.gamepads[2];
    second.connected = true;
    second.index = 3;
    second.axes[2] = 1;
    writeKeyBit(lanes.keysDown, keyIndex('L'), true);
    expect(input.axis2('move')).toEqual({ x: 0, y: 1 });
    writeKeyBit(lanes.keysDown, keyIndex('L'), false);
    expect(input.axis2('move').x).toBeCloseTo(-Math.SQRT1_2);
    expect(input.axis2('move').y).toBeCloseTo(Math.SQRT1_2);
    touch.axes[2] = 0.1;
    pad.axes[3] = 0.1;
    expect(input.axis2('move')).toEqual({ x: 0, y: 0 });
    expect(() => input.axis2('missing')).toThrow('Unknown axis');
  });

  it('respects restricted devices, modifier aliases and pooled readings', () => {
    const lanes = makeLanes();
    const actions = compileActions({
      fire: { keys: ['Shift'], gamepad: [7], touch: 'tap', devices: ['keyboard'] },
    });
    const input = createInputFacade(
      () => lanes,
      { x: 0, y: 0 },
      () => actions,
    );
    writeKeyBit(lanes.keysDown, keyIndex('ShiftRight'), true);
    const state = input.action('fire');
    expect(state.down).toBe(true);
    expect(input.action('fire')).toBe(state);
    lanes.keysDown.fill(0);
    writeKeyBit(lanes.keysPressed, keyIndex('Tap'), true);
    lanes.gamepadCount = 1;
    Object.assign(lanes.gamepads[0], { connected: true, index: 0, buttons: 128, pressed: 128 });
    expect(input.action('fire')).toEqual({ down: false, pressed: false, released: false });
  });

  it('emits touch button labels once alongside user UI and again after init', () => {
    let fired = false;
    const guest = createGuest(
      createStubHost(),
      defineGame({
        actions: { fire: { keys: ['LMB'], gamepad: [7], touch: 'button:FIRE' } },
        update(ctx) {
          fired = ctx.input.action('fire').down;
        },
        init(ctx) {
          ctx.ui.set({ type: 'text', text: 'Ready' });
        },
      }),
    );
    guest.init(stubConfig());
    expect(JSON.parse(guest.tick(stubFrame(0)).ui!)).toEqual({
      nodes: [{ type: 'text', text: 'Ready' }],
      inputActions: [{ label: 'FIRE', key: 'TouchButton0' }],
    });
    expect(guest.tick(stubFrame(1)).ui).toBeUndefined();
    const button = stubInput();
    hold(button, 'TouchButton0');
    guest.tick(stubFrame(2, button));
    expect(fired).toBe(true);
    guest.init(stubConfig());
    expect(guest.tick(stubFrame(0)).ui).toContain('FIRE');
    guest.shutdown();
  });
});
