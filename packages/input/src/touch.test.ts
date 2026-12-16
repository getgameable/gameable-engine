// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import { createInputCapture, type InputCapture } from './capture';
import { keyIndex } from './keycodes';
import { createInputState, isDown, MouseButtons, wasPressed, wasReleased } from './state';
import {
  createTouchLayer,
  TOUCH_KEYS,
  TOUCH_PAD_AXIS_PINCH,
  TOUCH_PAD_AXIS_TURN,
  TOUCH_PAD_INDEX,
  type TouchLayer,
  type TouchPointerEvent,
  type TouchSink,
} from './touch';

/** A sink that records every call, for the layer's own tests. */
interface Recorded {
  keys: Map<number, boolean>;
  pulses: number[];
  pointer: string[];
  wheel: number;
}

/**
 * A recording sink.
 *
 * @returns The record and the sink writing into it.
 */
function recorder(): { log: Recorded; sink: TouchSink } {
  const log: Recorded = { keys: new Map(), pulses: [], pointer: [], wheel: 0 };
  return {
    log,
    sink: {
      setKey: (index, down) => log.keys.set(index, down),
      pulseKey: (index) => log.pulses.push(index),
      pointerDown: (x, y) => log.pointer.push(`down ${String(x)},${String(y)}`),
      pointerMove: (x, y) => log.pointer.push(`move ${String(x)},${String(y)}`),
      pointerUp: () => log.pointer.push('up'),
      wheel: (lines) => {
        log.wheel += lines;
      },
    },
  };
}

const AREA = { left: 0, top: 0, width: 800, height: 600 };

/**
 * A finger event.
 *
 * @param id Pointer id.
 * @param x Client x.
 * @param y Client y.
 * @param type Pointer type.
 *
 * @returns The event fields.
 */
function finger(id: number, x: number, y: number, type = 'touch'): TouchPointerEvent {
  return { pointerId: id, pointerType: type, clientX: x, clientY: y };
}

const TAP = keyIndex(TOUCH_KEYS.tap);
const DOUBLE = keyIndex(TOUCH_KEYS.doubleTap);
const HOLD = keyIndex(TOUCH_KEYS.hold);
const DRAG = keyIndex(TOUCH_KEYS.drag);
const PINCH = keyIndex(TOUCH_KEYS.pinch);
const LEFT = keyIndex(TOUCH_KEYS.stickLeft);
const RIGHT = keyIndex(TOUCH_KEYS.stickRight);

describe('the gesture pseudo-keys', () => {
  it('sit at the end of the shared key table, below the pointer block', () => {
    expect(TAP).toBe(128);
    expect(DOUBLE).toBe(129);
    expect(HOLD).toBe(130);
    expect(DRAG).toBe(131);
    expect(PINCH).toBe(132);
    expect(LEFT).toBe(133);
    expect(RIGHT).toBe(134);
  });
});

describe('the touch layer', () => {
  /**
   * A layer over a fresh state, with sticks as asked.
   *
   * @param sticks The stick layout.
   *
   * @returns The layer, its log and its state.
   */
  function layer(sticks: 'none' | 'left' | 'both' = 'none'): {
    layer: TouchLayer;
    log: Recorded;
    state: ReturnType<typeof createInputState>;
  } {
    const state = createInputState();
    const { log, sink } = recorder();
    const made = createTouchLayer(sink, state.gamepads[3], state.touch, { sticks });
    return { layer: made, log, state };
  }

  it('ignores a mouse pointer', () => {
    const { layer: t, log } = layer();
    expect(t.down(finger(1, 10, 10, 'mouse'), AREA, 0)).toBe(false);
    expect(log.pointer).toEqual([]);
  });

  it('makes the first finger the pointer and a short still touch a tap', () => {
    const { layer: t, log, state } = layer();
    t.down(finger(1, 100, 200), AREA, 0);
    expect(log.pointer).toEqual(['down 100,200']);
    expect(state.gamepads[3].connected).toBe(true);
    expect(state.gamepads[3].index).toBe(TOUCH_PAD_INDEX);
    t.up(finger(1, 103, 201), 120, false);
    expect(log.pointer).toEqual(['down 100,200', 'up']);
    expect(log.pulses).toEqual([TAP]);
    expect(state.touch.tapX).toBe(103);
    expect(state.touch.tapY).toBe(201);
    expect(state.gamepads[3].connected).toBe(false);
    expect(state.gamepads[3].index).toBe(3);
  });

  it('names a second tap close in time and place a double tap', () => {
    const { layer: t, log } = layer();
    t.down(finger(1, 100, 200), AREA, 0);
    t.up(finger(1, 100, 200), 80, false);
    t.down(finger(2, 110, 205), AREA, 200);
    t.up(finger(2, 110, 205), 260, false);
    expect(log.pulses).toEqual([TAP, TAP, DOUBLE]);
    // A third tap starts over: no second double.
    t.down(finger(3, 110, 205), AREA, 400);
    t.up(finger(3, 110, 205), 450, false);
    expect(log.pulses).toEqual([TAP, TAP, DOUBLE, TAP]);
  });

  it('is a drag once past the slop, and never a tap after', () => {
    const { layer: t, log } = layer();
    t.down(finger(1, 100, 200), AREA, 0);
    t.move(finger(1, 104, 200));
    expect(log.keys.get(DRAG)).toBeUndefined();
    t.move(finger(1, 140, 200));
    expect(log.keys.get(DRAG)).toBe(true);
    expect(log.pointer).toEqual(['down 100,200', 'move 104,200', 'move 140,200']);
    t.up(finger(1, 140, 200), 100, false);
    expect(log.keys.get(DRAG)).toBe(false);
    expect(log.pulses).toEqual([]);
  });

  it('is a hold once the finger has rested long enough, released on lift', () => {
    const { layer: t, log } = layer();
    t.down(finger(1, 100, 200), AREA, 0);
    expect(t.tick(300)).toBe(false);
    expect(t.tick(500)).toBe(true);
    expect(log.keys.get(HOLD)).toBe(true);
    expect(t.tick(600)).toBe(false);
    t.up(finger(1, 100, 200), 700, false);
    expect(log.keys.get(HOLD)).toBe(false);
    expect(log.pulses).toEqual([]);
  });

  it('turns two fingers into a pinch (the wheel) and a turn, and lets the button go', () => {
    const { layer: t, log, state } = layer();
    t.down(finger(1, 300, 300), AREA, 0);
    t.down(finger(2, 400, 300), AREA, 10);
    expect(log.pointer).toEqual(['down 300,300', 'up']);
    expect(log.keys.get(PINCH)).toBe(true);
    // Apart by 100 px more: zoom in, a negative wheel, a scale of 2.
    t.move(finger(2, 500, 300));
    expect(log.wheel).toBeCloseTo(-1.5);
    t.consume();
    expect(state.touch.pinch).toBeCloseTo(2);
    expect(state.gamepads[3].axes[TOUCH_PAD_AXIS_PINCH]).toBeCloseTo(1);
    // The second finger swings up round the first: a quarter turn counter-clockwise.
    t.move(finger(2, 300, 100));
    t.consume();
    expect(state.touch.turn).toBeCloseTo(Math.PI / 2);
    expect(state.gamepads[3].axes[TOUCH_PAD_AXIS_TURN]).toBeCloseTo(Math.PI / 2);
    t.endFrame();
    expect(state.touch.turn).toBe(0);
    expect(state.touch.pinch).toBe(1);
    // One finger lifts: the pinch ends, the other carries on as a drag from where it is.
    t.up(finger(2, 300, 100), 200, false);
    expect(log.keys.get(PINCH)).toBe(false);
    expect(log.pointer.at(-1)).toBe('down 300,300');
    expect(log.keys.get(DRAG)).toBe(true);
    t.up(finger(1, 300, 300), 300, false);
    expect(log.pulses).toEqual([]);
  });

  it('places a left stick where the thumb lands and reads its push on the pad', () => {
    const { layer: t, log, state } = layer('left');
    t.down(finger(1, 100, 400), AREA, 0);
    expect(state.touch.left.active).toBe(true);
    expect(log.keys.get(LEFT)).toBe(true);
    expect(log.pointer).toEqual([]);
    // Pushed 56 px up: the whole reach, straight up (a real stick's -y).
    t.move(finger(1, 100, 344));
    expect(state.touch.left.x).toBeCloseTo(0);
    expect(state.touch.left.y).toBeCloseTo(-1);
    expect(state.gamepads[3].axes[0]).toBeCloseTo(0);
    expect(state.gamepads[3].axes[1]).toBeCloseTo(-1);
    // Past the rim the centre follows the thumb.
    t.move(finger(1, 100, 244));
    expect(state.touch.left.originY).toBeCloseTo(300);
    expect(state.touch.left.y).toBeCloseTo(-1);
    // A small push inside the deadzone is nothing.
    t.move(finger(1, 104, 300));
    expect(state.touch.left.x).toBe(0);
    t.up(finger(1, 104, 300), 100, false);
    expect(state.touch.left.active).toBe(false);
    expect(log.keys.get(LEFT)).toBe(false);
    expect(state.gamepads[3].axes[1]).toBe(0);
    // A stick's thumb never taps.
    expect(log.pulses).toEqual([]);
  });

  it('with both sticks, the right thumb is the camera stick and the pointer too', () => {
    const { layer: t, log, state } = layer('both');
    t.down(finger(1, 100, 400), AREA, 0);
    t.down(finger(2, 600, 400), AREA, 0);
    expect(state.touch.right.active).toBe(true);
    expect(log.keys.get(RIGHT)).toBe(true);
    expect(log.pointer).toEqual(['down 600,400']);
    t.move(finger(2, 640, 400));
    expect(state.gamepads[3].axes[2]).toBeGreaterThan(0.5);
    expect(log.pointer.at(-1)).toBe('move 640,400');
    // Two thumbs are two sticks, never a pinch.
    expect(log.keys.get(PINCH)).toBeUndefined();
    t.up(finger(2, 640, 400), 100, false);
    t.up(finger(1, 100, 400), 100, false);
    expect(log.pointer.at(-1)).toBe('up');
  });

  it('names the mouse’s click, hold and drag as the same gestures', () => {
    const { layer: t, log } = layer();
    t.mouseDown(10, 10, 0);
    t.mouseUp(12, 11, 50);
    expect(log.pulses).toEqual([TAP]);
    t.mouseDown(10, 10, 100);
    t.mouseMove(60, 10);
    expect(log.keys.get(DRAG)).toBe(true);
    t.mouseUp(60, 10, 200);
    expect(log.keys.get(DRAG)).toBe(false);
    t.mouseDown(10, 10, 300);
    expect(t.tick(900)).toBe(true);
    expect(log.keys.get(HOLD)).toBe(true);
    t.mouseUp(10, 10, 1000);
    expect(log.keys.get(HOLD)).toBe(false);
    expect(log.pulses).toEqual([TAP]);
  });

  it('lets every finger go at once', () => {
    const { layer: t, log, state } = layer('both');
    t.down(finger(1, 100, 400), AREA, 0);
    t.down(finger(2, 600, 400), AREA, 0);
    t.releaseAll();
    expect(state.touch.fingers).toBe(0);
    expect(state.touch.left.active).toBe(false);
    expect(state.gamepads[3].connected).toBe(false);
    expect(log.pointer.at(-1)).toBe('up');
  });
});

describe('the capture with fingers', () => {
  const open: InputCapture[] = [];
  afterEach(() => {
    for (const made of open.splice(0)) made.dispose();
  });

  /**
   * A capture on a canvas, registered for disposal.
   *
   * @param options Capture options.
   *
   * @returns The capture and its canvas.
   */
  function capture(options: Parameters<typeof createInputCapture>[1] = {}): {
    input: InputCapture;
    canvas: HTMLCanvasElement;
  } {
    const canvas = document.createElement('canvas');
    document.body.appendChild(canvas);
    // jsdom lays nothing out: the canvas says it is 800 by 600 at the page's corner.
    canvas.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 800,
        height: 600,
        right: 800,
        bottom: 600,
        x: 0,
        y: 0,
      }) as DOMRect;
    const input = createInputCapture(canvas, { focused: true, ...options });
    open.push(input);
    return { input, canvas };
  }

  /**
   * Dispatch a pointer event on an element.
   *
   * @param target The element.
   * @param type The event type.
   * @param init The fields.
   *
   * @returns The event, for `defaultPrevented`.
   */
  function pointer(
    target: Element,
    type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
    init: PointerEventInit,
  ): PointerEvent {
    const event = new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerType: 'touch',
      ...init,
    });
    target.dispatchEvent(event);
    return event;
  }

  it('makes a finger the left button and a tap a press with no mouse event at all', () => {
    const { input, canvas } = capture();
    expect(canvas.style.touchAction).toBe('none');
    const down = pointer(canvas, 'pointerdown', { pointerId: 1, clientX: 50, clientY: 60 });
    expect(down.defaultPrevented).toBe(true);
    input.beginFrame();
    input.consume();
    expect((input.state.mouse.buttons & MouseButtons.Left) !== 0).toBe(true);
    expect(isDown(input.state, keyIndex('LMB'))).toBe(true);
    expect(input.state.mouse.x).toBe(50);
    expect(input.state.touch.fingers).toBe(1);
    input.endFrame();
    pointer(canvas, 'pointermove', { pointerId: 1, clientX: 80, clientY: 70 });
    input.beginFrame();
    input.consume();
    expect(input.state.mouse.dx).toBe(30);
    expect(input.state.mouse.dy).toBe(10);
    expect(input.state.touch.dx).toBe(30);
    expect(isDown(input.state, keyIndex('Drag'))).toBe(true);
    input.endFrame();
    pointer(canvas, 'pointerup', { pointerId: 1, clientX: 80, clientY: 70 });
    input.beginFrame();
    input.consume();
    expect(input.state.mouse.buttons).toBe(0);
    expect(wasReleased(input.state, keyIndex('LMB'))).toBe(true);
    expect(input.state.touch.fingers).toBe(0);
  });

  it('delivers a tap as one step of pressed and released', () => {
    const { input, canvas } = capture();
    pointer(canvas, 'pointerdown', { pointerId: 7, clientX: 10, clientY: 10 });
    pointer(canvas, 'pointerup', { pointerId: 7, clientX: 11, clientY: 10 });
    input.beginFrame();
    input.consume();
    expect(wasPressed(input.state, keyIndex('Tap'))).toBe(true);
    expect(wasReleased(input.state, keyIndex('Tap'))).toBe(true);
    expect(isDown(input.state, keyIndex('Tap'))).toBe(false);
    expect(wasPressed(input.state, keyIndex('LMB'))).toBe(true);
    expect(wasReleased(input.state, keyIndex('LMB'))).toBe(true);
    input.endFrame();
    input.beginFrame();
    input.consume();
    expect(wasPressed(input.state, keyIndex('Tap'))).toBe(false);
  });

  it('keeps a mouse click a click and names it a tap too', () => {
    const { input, canvas } = capture();
    canvas.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 5, clientY: 5 }),
    );
    canvas.dispatchEvent(
      new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 5, clientY: 5 }),
    );
    input.beginFrame();
    input.consume();
    expect(wasPressed(input.state, keyIndex('LMB'))).toBe(true);
    expect(wasPressed(input.state, keyIndex('Tap'))).toBe(true);
    expect(input.state.touch.fingers).toBe(0);
  });

  it('puts the thumb sticks on the last gamepad slot, leaving the others to real pads', () => {
    const { input, canvas } = capture({ touch: { sticks: 'both' } });
    pointer(canvas, 'pointerdown', { pointerId: 1, clientX: 40, clientY: 100 });
    pointer(canvas, 'pointermove', { pointerId: 1, clientX: 40, clientY: 44 });
    input.beginFrame();
    input.consume();
    const pad = input.state.gamepads[3];
    expect(pad.connected).toBe(true);
    expect(pad.index).toBe(TOUCH_PAD_INDEX);
    expect(pad.axes[1]).toBeCloseTo(-1);
    expect(isDown(input.state, keyIndex('StickLeft'))).toBe(true);
    // The left thumb is not the pointer.
    expect(input.state.mouse.buttons).toBe(0);
    expect(input.state.gamepads[0].connected).toBe(false);
  });

  it('can be switched off for a page that handles touch itself', () => {
    const { input, canvas } = capture({ touch: false });
    const down = pointer(canvas, 'pointerdown', { pointerId: 1, clientX: 50, clientY: 60 });
    expect(down.defaultPrevented).toBe(false);
    input.beginFrame();
    input.consume();
    expect(input.state.mouse.buttons).toBe(0);
    expect(input.state.touch.fingers).toBe(0);
    expect(canvas.style.touchAction).toBe('');
  });

  it('lets every finger go when the window blurs', () => {
    const { input, canvas } = capture();
    pointer(canvas, 'pointerdown', { pointerId: 1, clientX: 50, clientY: 60 });
    window.dispatchEvent(new Event('blur'));
    input.beginFrame();
    input.consume();
    expect(input.state.touch.fingers).toBe(0);
    expect(input.state.mouse.buttons).toBe(0);
    expect(input.state.gamepads[3].connected).toBe(false);
  });
});
