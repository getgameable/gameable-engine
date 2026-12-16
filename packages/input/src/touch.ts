/**
 * Touch: fingers on the screen turned into the same packed state a mouse, the
 * keys and a gamepad fill, so a template or a game binds once and plays on a
 * phone as it plays on a desk.
 *
 * What a finger becomes:
 *
 * - The first finger on the stage is **the pointer**: `mouse.x/y` follow it,
 *   `mouse.dx/dy` are its movement, the left button is held while it is down.
 *   A game that orbits on a left-button drag orbits on a finger; a game that
 *   binds `fire: ['LMB']` fires on a tap.
 * - Gestures are **pseudo-keys** at the end of the shared key table
 *   (`Tap`, `DoubleTap`, `Hold`, `Drag`, `Pinch`, `StickLeft`, `StickRight`), so
 *   `input.pressed('Tap')` and a binding of `['Space', 'Tap']` both work. A tap
 *   and a double tap are one-step pulses (pressed and released in the same
 *   step); a hold, a drag, a pinch and a stick are levels.
 * - Two fingers on the stage are a **pinch and a turn**: the pinch is the wheel
 *   (fingers apart zoom in, a negative wheel), and both, as this step's
 *   log2-scale and radians, ride the touch pad's fifth and sixth axes.
 * - The **thumb sticks** are a virtual gamepad in the last gamepad slot
 *   (`index` {@link TOUCH_PAD_INDEX}), connected while a finger is on the
 *   screen: `axes[0..1]` the left stick, `axes[2..3]` the right, +y pushed down
 *   like a real stick. A stick appears where the thumb lands on its half of the
 *   screen and its centre follows a thumb pushed past the rim, so reversing is
 *   immediate. With `sticks: 'both'` the right thumb is also the pointer, so a
 *   camera that turns on the mouse's movement turns on it.
 *
 * Pointer events only: nothing here synthesises a mouse event, and the
 * browser's own touch-to-mouse mapping is suppressed by `preventDefault` on
 * the finger's `pointerdown`. Nothing allocates after creation: the finger
 * records are a pool of ten.
 */
import { TOUCH_PAD_INDEX } from '@gameable/sdk/keycodes';
import { keyIndex } from './keycodes';
import type { GamepadState } from './state';

export { TOUCH_PAD_INDEX };

/**
 * Options for the touch layer, given as `touch` to `createInputCapture` or
 * `input()`.
 *
 * @example
 * ```ts
 * import { input, type TouchOptions } from 'gameable/input';
 *
 * const touch: TouchOptions = { sticks: 'both', reach: 56 };
 * console.log(input({ touch }).id); // 'input'
 * ```
 */
export interface TouchOptions {
  /**
   * Which thumb sticks the screen has: `'none'` (every finger is the pointer;
   * the default), `'left'` (a finger landing on the left half moves a stick,
   * the right half is the pointer) or `'both'` (a left stick for movement and
   * a right one for the camera, the right thumb also being the pointer).
   */
  sticks?: 'none' | 'left' | 'both';
  /** The stick's reach from its centre to the rim, in CSS pixels. Default 56. */
  reach?: number;
  /** Radial deadzone of a stick, as a share of the reach. Default 0.15. */
  deadzone?: number;
  /** How far a finger may wander and still be a tap, in CSS pixels. Default 12. */
  tapSlop?: number;
  /** A touch shorter than this (milliseconds) that never moved is a tap. Default 350. */
  tapMs?: number;
  /** A second tap within this many milliseconds and `doubleTapSlop` pixels of the first is a double tap. Default 300. */
  doubleTapMs?: number;
  /** See `doubleTapMs`. Default 40. */
  doubleTapSlop?: number;
  /** A finger held still this long (milliseconds) is a hold. Default 500. */
  holdMs?: number;
  /**
   * A strip at the top of the target, as a share of its height, where a finger
   * landing is nobody's (a page's own bar sits there). Default 0.
   */
  topBand?: number;
}

/**
 * One thumb stick, as the game and a stick overlay read it.
 *
 * @example
 * ```ts
 * import { createInputState } from 'gameable/input';
 *
 * const { left } = createInputState().touch;
 * console.log(left.active, left.x, left.y); // false 0 0
 * ```
 */
export interface TouchStick {
  /** A thumb is on this stick. */
  active: boolean;
  /** The stick's push, -1..1, right positive. */
  x: number;
  /** The stick's push, -1..1, DOWN positive (a real stick's convention). */
  y: number;
  /** Where the stick's centre is, client-space CSS pixels. */
  originX: number;
  originY: number;
  /** Where the thumb is, client-space CSS pixels. */
  touchX: number;
  touchY: number;
}

/**
 * Everything the touch layer knows this step, beside what it mirrors into the
 * keys, the pointer block and the touch pad.
 *
 * @example
 * ```ts
 * import { createInputState } from 'gameable/input';
 *
 * const { touch } = createInputState();
 * console.log(touch.fingers, touch.pinch, touch.left.active); // 0 1 false
 * ```
 */
export interface TouchState {
  /** Fingers on the target right now, the sticks' included. */
  fingers: number;
  /** The pointer finger's position, client-space CSS pixels (the last known when none). */
  x: number;
  y: number;
  /** The pointer finger's movement this step. */
  dx: number;
  dy: number;
  /** Where the last tap (or double tap) landed. */
  tapX: number;
  tapY: number;
  /** Two fingers: the scale this step (1 = no change), the turn this step in radians (counter-clockwise on screen positive), and their centre. */
  pinch: number;
  turn: number;
  centreX: number;
  centreY: number;
  /** The thumb sticks. */
  left: TouchStick;
  right: TouchStick;
}

/**
 * The gesture pseudo-keys, by gesture.
 *
 * @example
 * ```ts
 * import { keyIndex, TOUCH_KEYS } from 'gameable/input';
 *
 * console.log(TOUCH_KEYS.tap, keyIndex(TOUCH_KEYS.tap)); // 'Tap' 128
 * ```
 */
export const TOUCH_KEYS = Object.freeze({
  tap: 'Tap',
  doubleTap: 'DoubleTap',
  hold: 'Hold',
  drag: 'Drag',
  pinch: 'Pinch',
  stickLeft: 'StickLeft',
  stickRight: 'StickRight',
});

/** Axis slots on the touch pad: a stick's x, its y one past it. */
const AXIS_LX = 0;
const AXIS_RX = 2;
/** This step's pinch as log2 of the scale, and turn in radians. */
export const TOUCH_PAD_AXIS_PINCH = 4;
export const TOUCH_PAD_AXIS_TURN = 5;

/** Wheel lines per pixel of spread change: 100 px of pinch is a line and a half. */
const PINCH_LINES_PER_PX = 0.015;

/** How many fingers the pool can follow at once. */
const MAX_FINGERS = 10;

/** What one finger is doing. */
type Role = 'pointer' | 'second' | 'extra' | 'left' | 'right' | 'none';

/** One finger's record, pooled. */
interface Finger {
  id: number;
  role: Role;
  /** Also the pointer (a right-stick thumb with `sticks: 'both'`). */
  pointer: boolean;
  x0: number;
  y0: number;
  x: number;
  y: number;
  t0: number;
  /** Past the tap slop at some point. */
  moved: boolean;
  /** Reported as a hold. */
  held: boolean;
  /** Took part in a pinch: never a tap. */
  pinched: boolean;
}

/**
 * How the touch layer writes into the capture. The capture binds these to its
 * own live mirrors; a test binds them to fakes.
 */
export interface TouchSink {
  /** Set or clear a level pseudo-key. */
  setKey(index: number, down: boolean): void;
  /** A one-step pulse of a pseudo-key: pressed and released in the same step. */
  pulseKey(index: number): void;
  /** The pointer finger went down (the left button, at this position). */
  pointerDown(x: number, y: number): void;
  /** The pointer finger moved; the capture accumulates the delta itself. */
  pointerMove(x: number, y: number): void;
  /** The pointer finger came up, or stopped being the pointer. */
  pointerUp(): void;
  /** Wheel lines from a pinch; negative zooms in. */
  wheel(lines: number): void;
}

/**
 * A pointer event as the layer reads it: the four fields, so a test can hand
 * over a plain object.
 */
export interface TouchPointerEvent {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
}

/** The target's box in client space, as `getBoundingClientRect` gives it. */
export interface TouchArea {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The touch layer, driven by the capture. */
export interface TouchLayer {
  /** The state the capture publishes as `state.touch`. */
  readonly state: TouchState;
  /** The pad slot the layer drives (its `index` is {@link TOUCH_PAD_INDEX} while connected). */
  readonly pad: GamepadState;
  /**
   * A finger landed. Returns false for a pointer the layer ignores (a mouse).
   *
   * @param event The pointer event.
   * @param area The target's box in client space (its halves place the sticks, its top strip the band).
   * @param now Milliseconds, the same clock as `tick`.
   */
  down(event: TouchPointerEvent, area: TouchArea, now: number): boolean;
  /** A finger moved. */
  move(event: TouchPointerEvent): boolean;
  /** A finger lifted (`cancelled`: the browser took it, so never a tap). */
  up(event: TouchPointerEvent, now: number, cancelled: boolean): boolean;
  /**
   * The mouse's left button went down: a click, a hold and a drag are the
   * same gestures a finger makes, so a game binds `Tap` once. The pointer
   * block is the mouse handlers' own; this only names the gesture.
   *
   * @param x Client-space x.
   * @param y Client-space y.
   * @param now Milliseconds.
   */
  mouseDown(x: number, y: number, now: number): void;
  /** The mouse moved with the left button down. */
  mouseMove(x: number, y: number): void;
  /** The mouse's left button came up. */
  mouseUp(x: number, y: number, now: number): void;
  /** Time passes: holds mature. Returns true when something changed. */
  tick(now: number): boolean;
  /** Publish this step's deltas (the pointer's, the pinch's, the turn's) and clear them. */
  consume(): void;
  /** Clear the published deltas at the end of a frame. */
  endFrame(): void;
  /** Every finger let go: focus lost, the page hidden, the capture disposed. */
  releaseAll(): void;
}

/**
 * Fill a stick record with a neutral stick.
 *
 * @returns A stick at rest.
 */
function makeStick(): TouchStick {
  return { active: false, x: 0, y: 0, originX: 0, originY: 0, touchX: 0, touchY: 0 };
}

/**
 * A neutral touch state. `createInputState` calls this, so every state has one.
 *
 * @returns The state, all fingers up.
 *
 * @example
 * ```ts
 * import { createTouchState } from 'gameable/input';
 *
 * console.log(createTouchState().fingers); // 0
 * ```
 */
export function createTouchState(): TouchState {
  return {
    fingers: 0,
    x: 0,
    y: 0,
    dx: 0,
    dy: 0,
    tapX: 0,
    tapY: 0,
    pinch: 1,
    turn: 0,
    centreX: 0,
    centreY: 0,
    left: makeStick(),
    right: makeStick(),
  };
}

/**
 * Put a touch state back to neutral, in place.
 *
 * @param touch The state to reset.
 *
 * @example
 * ```ts
 * import { createTouchState, resetTouchState } from 'gameable/input';
 *
 * const touch = createTouchState();
 * touch.fingers = 2;
 * resetTouchState(touch);
 * console.log(touch.fingers); // 0
 * ```
 */
export function resetTouchState(touch: TouchState): void {
  touch.fingers = 0;
  touch.dx = 0;
  touch.dy = 0;
  touch.pinch = 1;
  touch.turn = 0;
  for (const stick of [touch.left, touch.right]) {
    stick.active = false;
    stick.x = 0;
    stick.y = 0;
  }
}

/**
 * Is this pointer a finger or a pen? A mouse keeps its own events.
 *
 * @param pointerType The event's `pointerType`.
 *
 * @returns True for a touch or a pen.
 */
export function isFingerPointer(pointerType: string): boolean {
  return pointerType === 'touch' || pointerType === 'pen';
}

/**
 * Create the touch layer.
 *
 * @param sink Where the layer writes keys, the pointer block and the wheel.
 * @param pad The gamepad slot the layer drives (the capture's last one).
 * @param touch The state to fill (the capture's `state.touch`).
 * @param options See {@link TouchOptions}.
 *
 * @returns The layer.
 *
 * @example
 * ```ts
 * import { createInputState, createTouchLayer, type TouchSink } from 'gameable/input';
 *
 * const state = createInputState();
 * const sink: TouchSink = {
 *   setKey: () => undefined,
 *   pulseKey: () => undefined,
 *   pointerDown: () => undefined,
 *   pointerMove: () => undefined,
 *   pointerUp: () => undefined,
 *   wheel: () => undefined,
 * };
 * const layer = createTouchLayer(sink, state.gamepads[3], state.touch, { sticks: 'both' });
 * const area = { left: 0, top: 0, width: 800, height: 600 };
 * layer.down({ pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 400 }, area, 0);
 * console.log(state.touch.left.active); // true
 * ```
 */
export function createTouchLayer(
  sink: TouchSink,
  pad: GamepadState,
  touch: TouchState,
  options: TouchOptions = {},
): TouchLayer {
  const sticks = options.sticks ?? 'none';
  const reach = options.reach ?? 56;
  const deadzone = options.deadzone ?? 0.15;
  const tapSlop = options.tapSlop ?? 12;
  const tapMs = options.tapMs ?? 350;
  const doubleTapMs = options.doubleTapMs ?? 300;
  const doubleTapSlop = options.doubleTapSlop ?? 40;
  const holdMs = options.holdMs ?? 500;
  const topBand = options.topBand ?? 0;

  const KEY_TAP = keyIndex(TOUCH_KEYS.tap);
  const KEY_DOUBLE = keyIndex(TOUCH_KEYS.doubleTap);
  const KEY_HOLD = keyIndex(TOUCH_KEYS.hold);
  const KEY_DRAG = keyIndex(TOUCH_KEYS.drag);
  const KEY_PINCH = keyIndex(TOUCH_KEYS.pinch);
  const KEY_LEFT = keyIndex(TOUCH_KEYS.stickLeft);
  const KEY_RIGHT = keyIndex(TOUCH_KEYS.stickRight);

  const pool: Finger[] = [];
  for (let i = 0; i < MAX_FINGERS; i += 1) {
    pool.push({
      id: -1,
      role: 'none',
      pointer: false,
      x0: 0,
      y0: 0,
      x: 0,
      y: 0,
      t0: 0,
      moved: false,
      held: false,
      pinched: false,
    });
  }
  /** Live fingers are the first `count` of the pool. */
  let count = 0;

  // Accumulated until `consume`, like the capture's mouse deltas.
  let accDx = 0;
  let accDy = 0;
  let accPinchLog2 = 0;
  let accTurn = 0;
  /** The pinch pair's last spread and angle. */
  let spread = 0;
  let angle = 0;
  /** When and where the last tap landed, for the double tap. */
  let lastTapAt = -Infinity;
  let lastTapX = 0;
  let lastTapY = 0;
  /** Whether the pad is connected (a finger is on the screen). */
  let connected = false;
  /** The slot's own position, put back when the pad disconnects. */
  const homeIndex = pad.index;
  /** The mouse's left button as a gesture: where and when it went down. */
  const mouse = { down: false, x0: 0, y0: 0, t0: 0, moved: false, held: false };

  /**
   * A tap landed: the pulse, and the double tap when it follows another closely.
   *
   * @param x Where, client space.
   * @param y Where.
   * @param now When.
   */
  const tapped = (x: number, y: number, now: number): void => {
    touch.tapX = x;
    touch.tapY = y;
    sink.pulseKey(KEY_TAP);
    if (now - lastTapAt < doubleTapMs && Math.hypot(x - lastTapX, y - lastTapY) < doubleTapSlop) {
      sink.pulseKey(KEY_DOUBLE);
      lastTapAt = -Infinity;
    } else {
      lastTapAt = now;
      lastTapX = x;
      lastTapY = y;
    }
  };

  /**
   * The live finger with this pointer id.
   *
   * @param id The pointer id.
   *
   * @returns The record, or null.
   */
  const find = (id: number): Finger | null => {
    for (let i = 0; i < count; i += 1) if (pool[i].id === id) return pool[i];
    return null;
  };

  /**
   * The live finger with this role.
   *
   * @param role The role.
   *
   * @returns The record, or null.
   */
  const withRole = (role: Role): Finger | null => {
    for (let i = 0; i < count; i += 1) if (pool[i].role === role) return pool[i];
    return null;
  };

  /**
   * The live finger that is the pointer, whatever else it does.
   *
   * @returns The record, or null.
   */
  const pointerFinger = (): Finger | null => {
    for (let i = 0; i < count; i += 1) if (pool[i].pointer) return pool[i];
    return null;
  };

  /**
   * The pad follows the fingers: connected while any is down.
   */
  const connect = (): void => {
    const want = count > 0;
    if (want === connected) return;
    connected = want;
    pad.connected = want;
    pad.index = want ? TOUCH_PAD_INDEX : homeIndex;
    if (!want) {
      pad.axes.fill(0);
      pad.buttons = 0;
    }
  };

  /**
   * Read a stick from its thumb's position: the centre follows a thumb past
   * the rim, and the push is deadzoned radially so the rim still reads as 1.
   *
   * @param stick The stick record.
   * @param finger The thumb.
   * @param xAxis The pad axis for x; y is the next one.
   */
  const readStick = (stick: TouchStick, finger: Finger, xAxis: number): void => {
    let dx = finger.x - stick.originX;
    let dy = finger.y - stick.originY;
    const d = Math.hypot(dx, dy);
    if (d > reach) {
      const over = (d - reach) / d;
      stick.originX += dx * over;
      stick.originY += dy * over;
      dx = finger.x - stick.originX;
      dy = finger.y - stick.originY;
    }
    stick.touchX = finger.x;
    stick.touchY = finger.y;
    const k = Math.min(1, Math.hypot(dx, dy) / reach);
    let push = 0;
    if (k > deadzone) push = (k - deadzone) / (1 - deadzone);
    const len = Math.hypot(dx, dy) || 1;
    stick.x = (dx / len) * push;
    stick.y = (dy / len) * push;
    pad.axes[xAxis] = stick.x;
    pad.axes[xAxis + 1] = stick.y;
  };

  /**
   * A thumb leaves its stick.
   *
   * @param stick The stick record.
   * @param xAxis The pad axis for x.
   * @param key The stick's pseudo-key.
   */
  const restStick = (stick: TouchStick, xAxis: number, key: number): void => {
    stick.active = false;
    stick.x = 0;
    stick.y = 0;
    pad.axes[xAxis] = 0;
    pad.axes[xAxis + 1] = 0;
    sink.setKey(key, false);
  };

  /**
   * The spread and angle of the pinch pair.
   *
   * @returns Whether both fingers are down; the numbers are left in `spread` and `angle`.
   */
  const measurePair = (): boolean => {
    const a = pointerFinger();
    const b = withRole('second');
    if (a === null || b === null) return false;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    spread = Math.hypot(dx, dy);
    angle = Math.atan2(dy, dx);
    touch.centreX = (a.x + b.x) / 2;
    touch.centreY = (a.y + b.y) / 2;
    return true;
  };

  /**
   * Make a finger the pointer: the left button goes down where it is.
   *
   * @param finger The finger.
   */
  const becomePointer = (finger: Finger): void => {
    finger.pointer = true;
    touch.x = finger.x;
    touch.y = finger.y;
    sink.pointerDown(finger.x, finger.y);
  };

  /**
   * A finger stops being the pointer (it lifted, or a pinch began).
   *
   * @param finger The finger.
   */
  const dropPointer = (finger: Finger): void => {
    if (!finger.pointer) return;
    finger.pointer = false;
    sink.pointerUp();
    if (finger.held) sink.setKey(KEY_HOLD, false);
    finger.held = false;
    sink.setKey(KEY_DRAG, false);
  };

  /**
   * Remove a finger from the pool, keeping the live ones packed at the front.
   *
   * @param finger The finger.
   */
  const remove = (finger: Finger): void => {
    const at = pool.indexOf(finger);
    count -= 1;
    if (at !== count) {
      pool[at] = pool[count];
      pool[count] = finger;
    }
    finger.id = -1;
    finger.role = 'none';
    finger.pointer = false;
    touch.fingers = count;
  };

  return {
    state: touch,
    pad,

    down(event, area, now): boolean {
      if (!isFingerPointer(event.pointerType) || count >= MAX_FINGERS) return false;
      if (find(event.pointerId) !== null) return false;
      const x = event.clientX;
      const y = event.clientY;
      const { width, height } = area;
      const finger = pool[count];
      count += 1;
      touch.fingers = count;
      finger.id = event.pointerId;
      finger.pointer = false;
      finger.x0 = x;
      finger.y0 = y;
      finger.x = x;
      finger.y = y;
      finger.t0 = now;
      finger.moved = false;
      finger.held = false;
      finger.pinched = false;
      connect();

      // A finger in the page's own strip at the top is nobody's.
      if (topBand > 0 && height > 0 && y - area.top < height * topBand) {
        finger.role = 'extra';
        return true;
      }
      const leftHalf = width > 0 && x - area.left < width / 2;
      if (sticks !== 'none' && leftHalf && !touch.left.active) {
        finger.role = 'left';
        touch.left.active = true;
        touch.left.originX = x;
        touch.left.originY = y;
        readStick(touch.left, finger, AXIS_LX);
        sink.setKey(KEY_LEFT, true);
        return true;
      }
      if (sticks === 'both' && !leftHalf && !touch.right.active) {
        finger.role = 'right';
        touch.right.active = true;
        touch.right.originX = x;
        touch.right.originY = y;
        readStick(touch.right, finger, AXIS_RX);
        sink.setKey(KEY_RIGHT, true);
        // The right thumb is the pointer too, unless a finger already is.
        if (pointerFinger() === null) becomePointer(finger);
        return true;
      }
      const pointer = pointerFinger();
      if (pointer === null) {
        finger.role = 'pointer';
        becomePointer(finger);
        return true;
      }
      if (withRole('second') === null) {
        // Two fingers on the stage: a pinch and a turn; the drag ends.
        finger.role = 'second';
        finger.pinched = true;
        pointer.pinched = true;
        dropPointer(pointer);
        pointer.pointer = true;
        measurePair();
        sink.setKey(KEY_PINCH, true);
        return true;
      }
      finger.role = 'extra';
      return true;
    },

    move(event): boolean {
      const finger = find(event.pointerId);
      if (finger === null) return false;
      const x = event.clientX;
      const y = event.clientY;
      const dx = x - finger.x;
      const dy = y - finger.y;
      if (dx === 0 && dy === 0) return false;
      finger.x = x;
      finger.y = y;
      if (!finger.moved && Math.hypot(x - finger.x0, y - finger.y0) > tapSlop) finger.moved = true;
      if (finger.role === 'left') readStick(touch.left, finger, AXIS_LX);
      else if (finger.role === 'right') readStick(touch.right, finger, AXIS_RX);

      const second = withRole('second');
      if (finger.pointer && second === null) {
        // The pointer: a drag once past the slop, never while held still.
        touch.x = x;
        touch.y = y;
        accDx += dx;
        accDy += dy;
        sink.pointerMove(x, y);
        if (finger.moved && !finger.held) sink.setKey(KEY_DRAG, true);
      } else if (second !== null && (finger.pointer || finger.role === 'second')) {
        const previousSpread = spread;
        const previousAngle = angle;
        if (measurePair() && previousSpread > 0) {
          const scale = spread / previousSpread;
          if (scale > 0) accPinchLog2 += Math.log2(scale);
          sink.wheel((previousSpread - spread) * PINCH_LINES_PER_PX);
          let turned = angle - previousAngle;
          if (turned > Math.PI) turned -= 2 * Math.PI;
          else if (turned < -Math.PI) turned += 2 * Math.PI;
          // Screen y points down, so a counter-clockwise turn on screen is a negative atan2 change.
          accTurn -= turned;
        }
      }
      return true;
    },

    up(event, now, cancelled): boolean {
      const finger = find(event.pointerId);
      if (finger === null) return false;
      finger.x = event.clientX;
      finger.y = event.clientY;
      const wasPointer = finger.pointer;
      const second = withRole('second');
      if (finger.role === 'left') restStick(touch.left, AXIS_LX, KEY_LEFT);
      else if (finger.role === 'right') restStick(touch.right, AXIS_RX, KEY_RIGHT);

      if (finger.role === 'second' || (wasPointer && second !== null)) {
        // The pinch ends; the finger left behind carries on as the pointer,
        // from where it is (no jump), with the button down again.
        sink.setKey(KEY_PINCH, false);
        const stays = finger.role === 'second' ? pointerFinger() : second;
        if (finger.pointer) finger.pointer = false;
        remove(finger);
        if (stays !== null) {
          stays.role = stays.role === 'second' ? 'pointer' : stays.role;
          stays.pointer = true;
          stays.moved = true;
          touch.x = stays.x;
          touch.y = stays.y;
          sink.pointerDown(stays.x, stays.y);
          sink.setKey(KEY_DRAG, true);
        }
        connect();
        return true;
      }

      const tap =
        !cancelled &&
        !finger.moved &&
        !finger.held &&
        !finger.pinched &&
        finger.role !== 'extra' &&
        finger.role !== 'left' &&
        now - finger.t0 < tapMs;
      if (wasPointer) dropPointer(finger);
      remove(finger);
      if (tap) tapped(finger.x, finger.y, now);
      connect();
      return true;
    },

    mouseDown(x, y, now): void {
      if (mouse.down) return;
      mouse.down = true;
      mouse.x0 = x;
      mouse.y0 = y;
      mouse.t0 = now;
      mouse.moved = false;
      mouse.held = false;
    },

    mouseMove(x, y): void {
      if (!mouse.down || mouse.moved) return;
      if (Math.hypot(x - mouse.x0, y - mouse.y0) <= tapSlop) return;
      mouse.moved = true;
      if (!mouse.held) sink.setKey(KEY_DRAG, true);
    },

    mouseUp(x, y, now): void {
      if (!mouse.down) return;
      mouse.down = false;
      if (mouse.held) sink.setKey(KEY_HOLD, false);
      if (mouse.moved) sink.setKey(KEY_DRAG, false);
      else if (!mouse.held && now - mouse.t0 < tapMs) tapped(x, y, now);
    },

    tick(now): boolean {
      let changed = false;
      if (mouse.down && !mouse.held && !mouse.moved && now - mouse.t0 >= holdMs) {
        mouse.held = true;
        sink.setKey(KEY_HOLD, true);
        changed = true;
      }
      const finger = pointerFinger();
      if (finger === null || finger.held || finger.moved || finger.pinched) return changed;
      if (withRole('second') !== null || now - finger.t0 < holdMs) return changed;
      finger.held = true;
      sink.setKey(KEY_HOLD, true);
      return true;
    },

    consume(): void {
      touch.dx = accDx;
      touch.dy = accDy;
      touch.pinch = 2 ** accPinchLog2;
      touch.turn = accTurn;
      pad.axes[TOUCH_PAD_AXIS_PINCH] = accPinchLog2;
      pad.axes[TOUCH_PAD_AXIS_TURN] = accTurn;
      accDx = 0;
      accDy = 0;
      accPinchLog2 = 0;
      accTurn = 0;
    },

    endFrame(): void {
      touch.dx = 0;
      touch.dy = 0;
      touch.pinch = 1;
      touch.turn = 0;
      pad.axes[TOUCH_PAD_AXIS_PINCH] = 0;
      pad.axes[TOUCH_PAD_AXIS_TURN] = 0;
    },

    releaseAll(): void {
      while (count > 0) {
        const finger = pool[count - 1];
        if (finger.role === 'left') restStick(touch.left, AXIS_LX, KEY_LEFT);
        else if (finger.role === 'right') restStick(touch.right, AXIS_RX, KEY_RIGHT);
        if (finger.role === 'second') sink.setKey(KEY_PINCH, false);
        dropPointer(finger);
        remove(finger);
      }
      accDx = 0;
      accDy = 0;
      accPinchLog2 = 0;
      accTurn = 0;
      spread = 0;
      if (mouse.held) sink.setKey(KEY_HOLD, false);
      if (mouse.moved) sink.setKey(KEY_DRAG, false);
      mouse.down = false;
      mouse.held = false;
      mouse.moved = false;
      resetTouchState(touch);
      connect();
    },
  };
}
