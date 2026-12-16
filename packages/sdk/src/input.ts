import { readAction, type GuestActions, type ActionState } from './actions';
/**
 * Keyboard, mouse and gamepad, decoded from `frame-input.input`.
 *
 * The host packs 256 key codes into eight `u32` words per edge. The SDK copies
 * those words into preallocated arrays once per tick (the incoming list is a
 * plain `Array` in wasm mode, so it cannot be aliased) and every query here is
 * a shift and a mask.
 */
import { keyIndex, keyIndex2, readKeyBit, TOUCH_PAD_INDEX, type KeyName } from './keycodes';
import { requireRuntime, type MutableGamepad } from './state';
import type { InputLanes } from './inputLanes';
import type { InputMods, InputState, MouseState } from './types';

/** Mouse button bit positions, matching `mouse-state.buttons`. */
export const MOUSE_BUTTONS = Object.freeze({
  /** Left button. */
  LEFT: 1,
  /** Right button. */
  RIGHT: 2,
  /** Middle button / wheel click. */
  MIDDLE: 4,
  /** Thumb "back" button. */
  BACK: 8,
  /** Thumb "forward" button. */
  FORWARD: 16,
});

/** A two-axis reading. Each facade returns its own object, the same one every call. */
export interface Axis2 {
  x: number;
  y: number;
}

const axisScratch: Axis2 = { x: 0, y: 0 };

/**
 * Combine WASD/arrow keys, the left touch stick and the first connected physical
 * gamepad. Sticks use a radial 0.15 deadzone, rescaled to full range; forward is
 * positive y. The sum is clamped to the unit circle. Allocates nothing.
 *
 * @param state Host input, with either snapshot or guest key storage.
 * @param out Reusable destination for the combined axes.
 * @returns The destination. Never retain a caller's pooled result.
 * @example
 * ```ts
 * import { combineMove } from 'gameable';
 * const move = { x: 0, y: 0 };
 * combineMove({ down: new Uint32Array(8), gamepads: [] }, move);
 * ```
 */
export function combineMove(
  state: { gamepads?: InputState['gamepads'] } & (
    { keys: InputState['keys'] } | { down: ArrayLike<number> }
  ),
  out: Axis2,
): Axis2 {
  const words = 'keys' in state ? state.keys.down : state.down;
  return combineMovement(words, state.gamepads, state.gamepads?.length ?? 0, out);
}

/**
 * Combine movement into pooled storage, reading only the active gamepad lanes.
 *
 * @param words Held-key bitset.
 * @param pads Available gamepad storage.
 * @param count Number of active gamepad lanes.
 * @param out Reusable destination.
 * @returns The destination.
 */
function combineMovement(
  words: ArrayLike<number>,
  pads: InputState['gamepads'] | undefined,
  count: number,
  out: Axis2,
): Axis2 {
  let x =
    (readKeyBit(words, keyIndex('D')) || readKeyBit(words, keyIndex('ArrowRight')) ? 1 : 0) -
    (readKeyBit(words, keyIndex('A')) || readKeyBit(words, keyIndex('ArrowLeft')) ? 1 : 0);
  let y =
    (readKeyBit(words, keyIndex('W')) || readKeyBit(words, keyIndex('ArrowUp')) ? 1 : 0) -
    (readKeyBit(words, keyIndex('S')) || readKeyBit(words, keyIndex('ArrowDown')) ? 1 : 0);
  let physical = false;
  for (let i = 0; pads !== undefined && i < count; i += 1) {
    const pad = pads[i];
    if (!pad.connected) continue;
    if (pad.index !== TOUCH_PAD_INDEX) {
      if (physical) continue;
      physical = true;
    }
    const px = Number.isFinite(pad.axes[0]) ? pad.axes[0] : 0;
    const py = Number.isFinite(pad.axes[1]) ? pad.axes[1] : 0;
    const length = Math.hypot(px, py);
    if (length <= 0.15) continue;
    const scale = (Math.min(length, 1) - 0.15) / (0.85 * length);
    x += px * scale;
    y -= py * scale;
  }
  const length = Math.hypot(x, y);
  const scale = length > 1 ? 1 / length : 1;
  out.x = Math.fround(x * scale);
  out.y = Math.fround(y * scale);
  return out;
}

/** Which thumb stick, or none, an `axis2` reading folds in. */
export type StickSide = 'left' | 'right' | 'none';

/**
 * The touch pad, when a finger is on the screen: the host's touch layer
 * connects a virtual gamepad with this index in the last slot.
 *
 * @param lanes The input to read: the runtime's own, or one player's.
 * @returns The pad, or null when no finger is down.
 */
export function touchPad(lanes: InputLanes): MutableGamepad | null {
  for (let i = 0; i < lanes.gamepadCount; i += 1) {
    const pad = lanes.gamepads[i];
    if (pad.index === TOUCH_PAD_INDEX && pad.connected) return pad;
  }
  return null;
}

/** The left mouse button's bit in `mouse.buttons`. */
const MOUSE_LEFT = 1;

/** How much faster a finger's drag turns the look than a locked mouse's movement. */
const TOUCH_LOOK_GAIN = 1.75;

/**
 * How much of this step's pointer movement turns the look. A locked mouse
 * turns it as it moves. A finger dragging on a touch screen looks as the locked
 * mouse does (the touch layer holds the left button while the pointer finger is
 * down), a little faster: a drag across a phone's width turns about two hundred
 * degrees. Anything else does not turn it.
 *
 * Not part of the public API.
 *
 * @param lanes The input to read: the runtime's own, or one player's.
 * @returns 1 for a locked mouse, the touch gain for a dragging finger, 0 otherwise.
 */
export function lookGain(lanes: InputLanes): number {
  const mouse = lanes.mouse;
  if (mouse.locked) return 1;
  return (mouse.buttons & MOUSE_LEFT) !== 0 && touchPad(lanes) !== null ? TOUCH_LOOK_GAIN : 0;
}

/**
 * Clamp to -1..1.
 *
 * @param value The raw value.
 * @returns The clamped value.
 */
function clamp1(value: number): number {
  return value > 1 ? 1 : value < -1 ? -1 : value;
}

/**
 * Read one key edge across a name that may cover a left/right pair.
 *
 * Not part of the public API.
 *
 * @param words The bitset to read.
 * @param name The key name.
 * @returns True when either bit is set.
 */
export function readKey(words: Uint32Array, name: KeyName): boolean {
  const a = keyIndex(name);
  if (a < 0) return false;
  if (readKeyBit(words, a)) return true;
  const b = keyIndex2(name);
  return b >= 0 && readKeyBit(words, b);
}

/**
 * Return a movement pair's orientation, accepting canonical names and aliases.
 *
 * @param negative Binding for the negative direction.
 * @param positive Binding for the positive direction.
 * @param a Standard negative movement key.
 * @param b Standard positive movement key.
 * @param arrowA Alternative negative arrow key.
 * @param arrowB Alternative positive arrow key.
 * @returns 1 for standard order, -1 for reversed order, or 0 for other bindings.
 */
function movementSign(
  negative: KeyName,
  positive: KeyName,
  a: KeyName,
  b: KeyName,
  arrowA: KeyName,
  arrowB: KeyName,
): number {
  const neg = keyIndex(negative);
  const pos = keyIndex(positive);
  if (
    (neg === keyIndex(a) && pos === keyIndex(b)) ||
    (neg === keyIndex(arrowA) && pos === keyIndex(arrowB))
  )
    return 1;
  if (
    (neg === keyIndex(b) && pos === keyIndex(a)) ||
    (neg === keyIndex(arrowB) && pos === keyIndex(arrowA))
  )
    return -1;
  return 0;
}

/**
 * Build an input facade over one set of lanes. Called once per lane set, never per tick.
 *
 * @param lanes Resolves the lanes to read: the runtime's own, or one player's slot.
 * @param scratch What `axis2` writes and returns; give each facade its own.
 * @param actions Startup-compiled bindings for this guest.
 * @returns The facade.
 */
export function createInputFacade(
  lanes: () => InputLanes,
  scratch: Axis2 = axisScratch,
  actions: () => GuestActions = () => requireRuntime().inputActions,
) {
  /** What `touch.stick` writes and returns: this facade's own. */
  const stickScratch: Axis2 = { x: 0, y: 0 };
  return {
    /**
     * Read a declared button into pooled storage. Unknown names throw.
     *
     * @param name Declared button action name.
     * @returns Pooled button state; read immediately.
     */
    action(name: string): ActionState {
      const action = actions().map.get(name);
      if (!action || action.axis) throw new Error(`Unknown button action "${name}"`);
      const l = lanes();
      action.state.down = readAction(action, l, 'down');
      action.state.pressed = readAction(action, l, 'pressed');
      action.state.released = readAction(action, l, 'released');
      return action.state;
    },
    /**
     * Is the key held this frame?
     *
     * @param key A DOM `code` (`'KeyW'`), a bare letter/digit (`'W'`, `'1'`) or
     *   an alias (`'Shift'`, `'Esc'`).
     * @returns True while the key is down.
     */
    isDown(key: KeyName): boolean {
      return readKey(lanes().keysDown, key);
    },

    /**
     * Did the key go down this frame?
     *
     * @param key A key name.
     * @returns True on the frame the key went down.
     */
    pressed(key: KeyName): boolean {
      return readKey(lanes().keysPressed, key);
    },

    /**
     * Did the key come up this frame?
     *
     * @param key A key name.
     * @returns True on the frame the key came up.
     */
    released(key: KeyName): boolean {
      return readKey(lanes().keysReleased, key);
    },

    /**
     * Pass a declared axis action name alone, or four keys.
     * A two-axis reading built from four keys, plus a thumb stick on a touch
     * screen: the left one by default, so `axis2('A', 'D', 'S', 'W')` moves on a
     * phone with no other binding. Pass `'right'` for a camera axis, `'none'`
     * for keys only. With the left stick and opposing WASD/arrow movement pairs,
     * uses combined movement (both key sets, left touch and first physical pad,
     * radial deadzone and unit-circle clamp), with each binding's requested sign.
     * Page control supplies that same movement when present. Other bindings
     * read only their four keys and the requested touch stick.
     *
     * @param negX Declared axis name, or key driving x negative, e.g. `'A'`.
     * @param posX Key that drives x positive, for example `'D'`.
     * @param negY Key that drives y negative, for example `'S'`.
     * @param posY Key that drives y positive, for example `'W'`.
     * @param stick Which thumb stick to add, `'left'` by default.
     * @returns A pooled `{ x, y }` with components in -1..1. Never retain it.
     */
    axis2(
      negX: KeyName,
      posX?: KeyName,
      negY?: KeyName,
      posY?: KeyName,
      stick: StickSide = 'left',
    ): Axis2 {
      const l = lanes();
      if (posX === undefined || negY === undefined || posY === undefined) {
        const decl = actions().map.get(negX)?.axis;
        if (!decl) throw new Error(`Unknown axis action "${negX}"`);
        let x =
          (readKey(l.keysDown, decl.axis2[1]) ? 1 : 0) -
          (readKey(l.keysDown, decl.axis2[0]) ? 1 : 0);
        let y =
          (readKey(l.keysDown, decl.axis2[3]) ? 1 : 0) -
          (readKey(l.keysDown, decl.axis2[2]) ? 1 : 0);
        let physical = false;
        for (let i = 0; i < l.gamepadCount; i++) {
          const pad = l.gamepads[i];
          if (!pad.connected) continue;
          const touch = pad.index === TOUCH_PAD_INDEX;
          if (!touch && (physical || !decl.gamepadAxes)) continue;
          if (!touch) physical = true;
          const ix = touch ? (decl.stick === 'right' ? 2 : 0) : (decl.gamepadAxes?.[0] ?? 0);
          const iy = touch ? ix + 1 : (decl.gamepadAxes?.[1] ?? 1);
          const px = Number.isFinite(pad.axes[ix]) ? pad.axes[ix] : 0;
          const py = Number.isFinite(pad.axes[iy]) ? pad.axes[iy] : 0;
          const length = Math.hypot(px, py);
          if (length <= 0.15) continue;
          const scale = (Math.min(length, 1) - 0.15) / (0.85 * length);
          x += px * scale;
          y -= py * scale;
        }
        const length = Math.hypot(x, y);
        const scale = length > 1 ? 1 / length : 1;
        scratch.x = Math.fround(x * scale);
        scratch.y = Math.fround(y * scale);
        return scratch;
      }
      if (stick === 'left') {
        const xSign = movementSign(negX, posX, 'A', 'D', 'ArrowLeft', 'ArrowRight');
        const ySign = movementSign(negY, posY, 'S', 'W', 'ArrowDown', 'ArrowUp');
        if (xSign !== 0 && ySign !== 0) {
          if (l.hasControl) {
            scratch.x = l.control.moveX;
            scratch.y = l.control.moveY;
          } else {
            combineMovement(l.keysDown, l.gamepads, l.gamepadCount, scratch);
          }
          scratch.x = scratch.x === 0 ? 0 : scratch.x * xSign;
          scratch.y = scratch.y === 0 ? 0 : scratch.y * ySign;
          return scratch;
        }
      }
      const words = l.keysDown;
      let x = (readKey(words, posX) ? 1 : 0) - (readKey(words, negX) ? 1 : 0);
      let y = (readKey(words, posY) ? 1 : 0) - (readKey(words, negY) ? 1 : 0);
      if (stick !== 'none') {
        const pad = touchPad(l);
        if (pad !== null) {
          const at = stick === 'left' ? 0 : 2;
          x += pad.axes[at];
          // A stick reports +1 pushed down; up the screen is forward, like W.
          y -= pad.axes[at + 1];
        }
      }
      scratch.x = clamp1(x);
      scratch.y = clamp1(y);
      return scratch;
    },

    /**
     * Fingers on a touch screen, as the host's touch layer packs them: the first
     * finger is the pointer (`mouse`), a tap is `pressed('Tap')`, and the thumb
     * sticks, the pinch and the turn are here.
     */
    touch: {
      /**
       * Is a finger on the screen? (The touch pad is connected.)
       *
       * @returns True while any finger is down.
       */
      get active(): boolean {
        return touchPad(lanes()) !== null;
      },

      /**
       * A thumb stick's push.
       *
       * @param side The left stick (movement) or the right one (the camera).
       * @returns A pooled `{ x, y }`, -1..1, y up the screen positive. Never retain it.
       */
      stick(side: 'left' | 'right'): Axis2 {
        const pad = touchPad(lanes());
        const at = side === 'left' ? 0 : 2;
        stickScratch.x = pad === null ? 0 : pad.axes[at];
        stickScratch.y = pad === null ? 0 : -pad.axes[at + 1];
        return stickScratch;
      },

      /**
       * Two fingers' pinch this step, as a scale factor: over 1 the fingers
       * moved apart (zoom in), under 1 together, exactly 1 with no pinch.
       *
       * @returns The scale factor.
       */
      get pinch(): number {
        const pad = touchPad(lanes());
        return pad === null ? 1 : 2 ** pad.axes[4];
      },

      /**
       * Two fingers' turn this step, in radians, counter-clockwise on the screen
       * positive.
       *
       * @returns The turn.
       */
      get turn(): number {
        const pad = touchPad(lanes());
        return pad === null ? 0 : pad.axes[5];
      },
    },

    /**
     * Keyboard modifier state.
     *
     * @returns The modifiers for this frame.
     */
    get mods(): InputMods {
      return lanes().mods;
    },

    /**
     * Pointer position, per-frame delta, wheel and button bitsets.
     *
     * @returns The mouse state for this frame. Owned by the SDK; never retain it.
     */
    get mouse(): MouseState {
      return lanes().mouse;
    },

    /**
     * Is a mouse button held?
     *
     * @param button A `MOUSE_BUTTONS` value, or a raw bit mask.
     * @returns True while the button is down.
     */
    mouseDown(button: number): boolean {
      return (lanes().mouse.buttons & button) !== 0;
    },

    /**
     * Did a mouse button go down this frame?
     *
     * @param button A `MOUSE_BUTTONS` value, or a raw bit mask.
     * @returns True on the frame the button went down.
     */
    mousePressed(button: number): boolean {
      return (lanes().mouse.pressed & button) !== 0;
    },

    /**
     * Did a mouse button come up this frame?
     *
     * @param button A `MOUSE_BUTTONS` value, or a raw bit mask.
     * @returns True on the frame the button came up.
     */
    mouseReleased(button: number): boolean {
      return (lanes().mouse.released & button) !== 0;
    },

    /**
     * One connected gamepad.
     *
     * @param index Navigator gamepad index.
     * @returns The gamepad, or `null` when nothing is connected at that index.
     *   Owned by the SDK; never retain it.
     */
    gamepad(index: number): {
      index: number;
      connected: boolean;
      buttons: number;
      pressed: number;
      released: number;
      axes: ArrayLike<number>;
    } | null {
      const l = lanes();
      for (let i = 0; i < l.gamepadCount; i += 1) {
        const pad = l.gamepads[i];
        if (pad.index === index) return pad;
      }
      return null;
    },

    /**
     * Received page control for this frame. Owned by the SDK; read during the tick.
     *
     * @returns The control state received with this input sequence.
     */
    get control(): Readonly<NonNullable<InputState['control']>> {
      return lanes().control;
    },

    /**
     * Does the canvas have focus? Treat input as neutral when it does not.
     *
     * @returns True while the canvas is focused.
     */
    get focused(): boolean {
      return lanes().focused;
    },
  };
}

/**
 * The keyboard, mouse and gamepad facade: the local player's input. That is
 * `frame-input.input` in a single-player game and on the authority, and the
 * local player's slot of `frame-input.players` on a client.
 *
 * @example
 * ```ts
 * import { input } from 'gameable';
 *
 * const move = input.axis2('A', 'D', 'S', 'W'); // x = strafe, y = forward
 * if (input.pressed('Space')) jump();
 * if (input.mouseDown(1)) fire();
 * ```
 */
export const input = createInputFacade(() => requireRuntime().inputLanes);
