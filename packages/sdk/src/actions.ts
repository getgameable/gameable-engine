/** Device-independent guest input declarations and their startup compilation. */
import { keyIndex, keyIndex2, TOUCH_PAD_INDEX } from './keycodes';
import type { InputLanes } from './inputLanes';

/** The host action map's mouse aliases, read from the authoritative mouse lane. */
const MOUSE_KEYS: Readonly<Partial<Record<string, number>>> = Object.freeze({
  LMB: 248,
  MouseLeft: 248,
  Mouse0: 248,
  MMB: 249,
  MouseMiddle: 249,
  Mouse1: 249,
  RMB: 250,
  MouseRight: 250,
  Mouse2: 250,
  MB3: 251,
  MouseBack: 251,
  Mouse3: 251,
  MB4: 252,
  MouseForward: 252,
  Mouse4: 252,
});

/**
 * A button or two-axis action, using the host action map's axis order and standard pad indices.
 *
 * @example
 * ```ts
 * import type { ActionDecl } from 'gameable';
 * const fire: ActionDecl = { keys: ['LMB'], gamepad: [7], touch: 'tap' };
 * ```
 */
export type ActionDecl =
  | {
      keys?: readonly string[];
      gamepad?: readonly number[];
      touch?: 'tap' | 'hold' | 'doubleTap' | `button:${string}`;
      devices?: readonly ('keyboard' | 'gamepad' | 'touch')[];
    }
  | {
      /** Keys for [-X, +X, -Y, +Y], matching the host action map. */
      axis2: readonly [string, string, string, string];
      stick?: 'left' | 'right';
      gamepadAxes?: readonly [number, number];
    };

/**
 * A pooled button reading; read immediately, do not retain across calls.
 *
 * @example
 * ```ts
 * import type { ActionState } from 'gameable';
 * const idle: ActionState = { down: false, pressed: false, released: false };
 * ```
 */
export interface ActionState {
  down: boolean;
  pressed: boolean;
  released: boolean;
}

export interface CompiledAction {
  keys: number[];
  buttons: readonly number[];
  touchKey: number;
  axis: Extract<ActionDecl, { axis2: unknown }> | null;
  state: ActionState;
}
export interface GuestActions {
  map: Map<string, CompiledAction>;
  touchButtons: { label: string; key: string }[];
}

/**
 * Compile once per guest, never on the frame path.
 *
 * @param declarations Named device bindings.
 * @returns Compiled bindings and touch overlay metadata.
 */
export function compileActions(
  declarations: Readonly<Record<string, ActionDecl>> = {},
): GuestActions {
  const map = new Map<string, CompiledAction>();
  const touchButtons: GuestActions['touchButtons'] = [];
  for (const [name, decl] of Object.entries(declarations)) {
    const action: CompiledAction = {
      keys: [],
      buttons: [],
      touchKey: -1,
      axis: 'axis2' in decl ? decl : null,
      state: { down: false, pressed: false, released: false },
    };
    if (!('axis2' in decl)) {
      if (!decl.devices || decl.devices.includes('keyboard')) {
        for (const key of decl.keys ?? []) {
          const mouse = MOUSE_KEYS[key];
          const index = typeof mouse === 'number' ? mouse : keyIndex(key);
          if (index < 0) throw new Error(`action "${name}": unknown binding "${key}"`);
          action.keys.push(index);
          const second = keyIndex2(key);
          if (second >= 0) action.keys.push(second);
        }
      }
      if (!decl.devices || decl.devices.includes('gamepad')) {
        action.buttons = decl.gamepad ?? [];
        for (const button of action.buttons)
          if (!Number.isInteger(button) || button < 0 || button > 31)
            throw new Error(`action "${name}": gamepad button must be 0..31`);
      }
      if (decl.touch && (!decl.devices || decl.devices.includes('touch'))) {
        if (decl.touch.startsWith('button:')) {
          if (touchButtons.length === 32) throw new Error('At most 32 touch action buttons');
          const key = `TouchButton${String(touchButtons.length)}`;
          touchButtons.push({ label: decl.touch.slice(7), key });
          action.touchKey = keyIndex(key);
        } else
          action.touchKey = keyIndex(
            decl.touch === 'tap' ? 'Tap' : decl.touch === 'hold' ? 'Hold' : 'DoubleTap',
          );
      }
    } else {
      for (const key of decl.axis2)
        if (keyIndex(key) < 0) throw new Error(`action "${name}": unknown binding "${key}"`);
      for (const axis of decl.gamepadAxes ?? [])
        if (!Number.isInteger(axis) || axis < 0 || axis > 7)
          throw new Error(`action "${name}": gamepad axis must be 0..7`);
    }
    map.set(name, action);
  }
  return { map, touchButtons };
}

/**
 * Any binding's edge, matching the host action map (including simultaneous edges).
 *
 * @param action Compiled button bindings.
 * @param lanes This player's current input lanes.
 * @param edge Which button state to read.
 * @returns Whether any binding supplies this state.
 */
export function readAction(
  action: CompiledAction,
  lanes: InputLanes,
  edge: 'down' | 'pressed' | 'released',
): boolean {
  const words =
    edge === 'down' ? lanes.keysDown : edge === 'pressed' ? lanes.keysPressed : lanes.keysReleased;
  for (let at = 0; at < action.keys.length; at++) {
    const index = action.keys[at];
    if (index >= 248) {
      // Touch's look finger synthesizes a mouse button; it is not a trigger.
      let touching = false;
      for (let i = 0; i < lanes.gamepadCount; i++)
        if (lanes.gamepads[i].index === TOUCH_PAD_INDEX && lanes.gamepads[i].connected)
          touching = true;
      const bits = edge === 'down' ? lanes.mouse.buttons : lanes.mouse[edge];
      if (!touching && (bits & (1 << (index - 248))) !== 0) return true;
    } else if ((words[index >>> 5] & (1 << (index & 31))) !== 0) return true;
  }
  const touch = action.touchKey;
  if (touch >= 0 && (words[touch >>> 5] & (1 << (touch & 31))) !== 0) return true;
  for (let i = 0; i < lanes.gamepadCount; i++) {
    const pad = lanes.gamepads[i];
    if (!pad.connected || pad.index === TOUCH_PAD_INDEX) continue;
    const bits = edge === 'down' ? pad.buttons : pad[edge];
    for (let at = 0; at < action.buttons.length; at++)
      if ((bits & (1 << action.buttons[at])) !== 0) return true;
  }
  return false;
}
