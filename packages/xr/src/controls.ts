/**
 * Controllers onto the game's existing input. A headset's controllers become the keys and the click the game
 * already reads, through the browser's own events on the page: the left thumb stick is W A S D, the trigger a
 * click (and so the input module's `Tap`), the right stick a turn of the viewer in steps. The input module needs
 * no new path; a game that reads `W` keeps working. Pure where it can be (the stick-to-keys reading), tested in
 * node.
 */

/** Which keys a stick's position holds down. */
export interface StickKeys {
  readonly KeyW: boolean;
  readonly KeyS: boolean;
  readonly KeyA: boolean;
  readonly KeyD: boolean;
}

/** The dead zone past which a thumb stick counts as pushed. */
export const STICK_THRESHOLD = 0.5;

/**
 * Read a thumb stick as the four walking keys: forward is up on the stick (negative y).
 *
 * @param x The stick's x, -1 to 1 (right positive).
 * @param y The stick's y, -1 to 1 (down positive, as WebXR reports it).
 * @param threshold How far it must be pushed. Defaults to {@link STICK_THRESHOLD}.
 * @returns Which keys are held.
 * @example
 * ```ts
 * import { stickKeys } from 'gameable/xr';
 *
 * console.log(stickKeys(0, -1)); // { KeyW: true, KeyS: false, KeyA: false, KeyD: false }
 * ```
 */
export function stickKeys(x: number, y: number, threshold = STICK_THRESHOLD): StickKeys {
  return {
    KeyW: y <= -threshold,
    KeyS: y >= threshold,
    KeyA: x <= -threshold,
    KeyD: x >= threshold,
  };
}

/** A snap turn's state: armed until the stick goes past the flick point, re-armed when it comes back. */
export interface SnapTurn {
  armed: boolean;
}

/** How far the right stick must go for a step turn, and how far back to re-arm. */
export const SNAP_FLICK = 0.7;
export const SNAP_REARM = 0.3;
/** One step of the turn, radians (30 degrees). */
export const SNAP_STEP = Math.PI / 6;

/**
 * A step turn from the right stick: one step per flick, none while held.
 *
 * @param state The snap turn's state, kept between frames.
 * @param x The right stick's x.
 * @returns The turn to apply this frame, radians (positive turns left), usually 0.
 * @example
 * ```ts
 * import { snapTurn } from 'gameable/xr';
 *
 * const state = { armed: true };
 * console.log(snapTurn(state, 0.9)); // -Math.PI / 6: one step to the right
 * console.log(snapTurn(state, 0.9)); // 0: held, no second step
 * ```
 */
export function snapTurn(state: SnapTurn, x: number): number {
  if (state.armed && Math.abs(x) >= SNAP_FLICK) {
    state.armed = false;
    return x > 0 ? -SNAP_STEP : SNAP_STEP;
  }
  if (!state.armed && Math.abs(x) <= SNAP_REARM) state.armed = true;
  return 0;
}

/**
 * A smooth turn from the right stick: the turn to apply this frame while the stick is held past the dead zone,
 * proportional to how far it is pushed.
 *
 * @param x The right stick's x.
 * @param dt Seconds since the last frame.
 * @param rate The full speed, radians a second. Defaults to 60 degrees a second.
 * @param threshold The dead zone. Defaults to {@link STICK_THRESHOLD}.
 * @returns The turn this frame, radians (positive turns left), 0 at rest.
 * @example
 * ```ts
 * import { smoothTurn } from 'gameable/xr';
 *
 * console.log(smoothTurn(1, 0.5)); // -Math.PI / 6: half a second of full speed to the right
 * console.log(smoothTurn(0.2, 0.5)); // 0: within the dead zone
 * ```
 */
export function smoothTurn(x: number, dt: number, rate = Math.PI / 3, threshold = STICK_THRESHOLD): number {
  if (!Number.isFinite(x) || Math.abs(x) < threshold) return 0;
  const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
  // Past the dead zone the speed grows from 0 to full, so a nudge turns slowly.
  const push = (Math.abs(x) - threshold) / (1 - threshold);
  return -Math.sign(x) * Math.min(1, push) * rate * step;
}

/** Key names the module presses on the page, with the `key` value a browser would give. */
const KEY_CHARS: Record<keyof StickKeys, string> = { KeyW: 'w', KeyS: 's', KeyA: 'a', KeyD: 'd' };

/**
 * Press and release keys on the page as the stick moves, so the input module sees them as a keyboard.
 *
 * @param target Where key events go (the window: the input module listens there).
 * @returns An object that applies a stick reading and releases everything.
 * @example
 * ```ts
 * import { createKeyPresser } from 'gameable/xr';
 *
 * const keys = createKeyPresser(window);
 * keys.apply({ KeyW: true, KeyS: false, KeyA: false, KeyD: false });
 * keys.releaseAll();
 * ```
 */
export function createKeyPresser(target: EventTarget): {
  apply(keys: StickKeys): void;
  releaseAll(): void;
} {
  const held: Record<keyof StickKeys, boolean> = { KeyW: false, KeyS: false, KeyA: false, KeyD: false };
  const set = (code: keyof StickKeys, down: boolean): void => {
    if (held[code] === down) return;
    held[code] = down;
    target.dispatchEvent(
      new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: KEY_CHARS[code], bubbles: true }),
    );
  };
  return {
    apply(keys) {
      for (const code of Object.keys(held) as (keyof StickKeys)[]) set(code, keys[code]);
    },
    releaseAll() {
      for (const code of Object.keys(held) as (keyof StickKeys)[]) set(code, false);
    },
  };
}

/**
 * Press and release the left mouse button on the canvas, at its centre: the controller's trigger as the click the
 * game already reads (the input module's `LMB`, its `Tap`).
 *
 * @param canvas The engine's canvas.
 * @param down Press or release.
 * @example
 * ```ts
 * import { clickCanvas } from 'gameable/xr';
 *
 * clickCanvas(canvas, true);
 * clickCanvas(canvas, false);
 * ```
 */
export function clickCanvas(canvas: HTMLElement, down: boolean): void {
  const rect = canvas.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const init = { button: 0, buttons: down ? 1 : 0, clientX: x, clientY: y, bubbles: true };
  canvas.dispatchEvent(new MouseEvent(down ? 'mousedown' : 'mouseup', init));
  if (!down) canvas.dispatchEvent(new MouseEvent('click', init));
}
