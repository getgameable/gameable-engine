/**
 * Controllers (the standard layout: PlayStation, Xbox) in the order they are
 * connected: each player takes the next one. A read gives the stick or the
 * cross as a direction, and the buttons by their place: south (Cross, A),
 * east (Circle, B), west (Square, X), north (Triangle, Y), the shoulders and
 * the triggers, Options and the share button. On a menu, each push is one
 * step: up, down, left, right, ok (south or Options), back (east), the
 * shoulders' L and R, and menu (Options).
 */

/** A menu step from a controller, once per push. */
export type PadStep = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'L' | 'R' | 'menu';

/** One controller, read for a fight. */
export interface PadRead {
  /** The stick or the cross: -1 left, 0, +1 right. */
  x: -1 | 0 | 1;
  /** The stick or the cross: +1 up, 0, -1 down. */
  y: -1 | 0 | 1;
  /** The left stick's raw axes, -1..1, +y pushed down. */
  ax: number;
  ay: number;
  /** Cross or A. */
  south: boolean;
  /** Circle or B. */
  east: boolean;
  /** Square or X. */
  west: boolean;
  /** Triangle or Y. */
  north: boolean;
  /** L1 or LB. */
  l1: boolean;
  /** R1 or RB. */
  r1: boolean;
  /** L2 or LT, pressed. */
  l2: boolean;
  /** R2 or RT, pressed. */
  r2: boolean;
  /** Options or Start. */
  start: boolean;
  /** Share, Select or Back. */
  select: boolean;
}

/** The controllers. */
export interface Pads {
  /** The connected controllers, in the order they were connected. */
  list(): Gamepad[];
  /**
   * Read a player's controller.
   *
   * @param who The player's place (0 the first controller connected).
   * @returns The read, or null when that player has no controller.
   */
  read(who: number): PadRead | null;
  /**
   * Every controller's pushes since the last look, as menu steps.
   *
   * @returns The steps, each with its controller's place.
   */
  steps(): { who: number; step: PadStep }[];
}

/** The slice of `navigator` the pads read. */
export interface PadNavigator {
  /** The browser's controllers. */
  getGamepads?: () => (Gamepad | null)[];
}

/** The stick past this is a direction. */
const X_PUSH = 0.45;
const Y_PUSH = 0.55;
/** On a menu, the stick past this is a step. */
const STEP_PUSH = 0.6;

/**
 * The controllers.
 *
 * @param nav Where the controllers are read from (the navigator).
 * @returns The pads.
 *
 * @example
 * ```ts
 * import { createPads } from 'gameable/screens';
 *
 * const pads = createPads({ getGamepads: () => [] });
 * console.log(pads.list().length, pads.read(0), pads.steps()); // 0 null []
 * ```
 */
export function createPads(nav: PadNavigator): Pads {
  const was = new Map<string, boolean>();
  const list = (): Gamepad[] =>
    (nav.getGamepads?.() ?? []).filter((p): p is Gamepad => !!p && p.connected);
  const read = (who: number): PadRead | null => {
    const pad = list()[who] as Gamepad | undefined;
    if (!pad) return null;
    const ax = pad.axes[0] ?? 0;
    const ay = pad.axes[1] ?? 0;
    const b = (n: number): boolean =>
      (pad.buttons[n] as GamepadButton | undefined)?.pressed ?? false;
    let x: -1 | 0 | 1 = 0;
    if (ax > X_PUSH || b(15)) x = 1;
    if (ax < -X_PUSH || b(14)) x = -1;
    const up = ay < -Y_PUSH || b(12);
    const dn = ay > Y_PUSH || b(13);
    const y: -1 | 0 | 1 = up ? 1 : dn ? -1 : 0;
    return {
      x,
      y,
      ax,
      ay,
      south: b(0),
      east: b(1),
      west: b(2),
      north: b(3),
      l1: b(4),
      r1: b(5),
      l2: b(6),
      r2: b(7),
      select: b(8),
      start: b(9),
    };
  };
  return {
    list,
    read,
    steps() {
      const out: { who: number; step: PadStep }[] = [];
      const pads = list();
      // a pad that left forgets what it held, so a press on its return is a step
      const live = new Set(pads.map((pad) => String(pad.index)));
      for (const key of [...was.keys()]) {
        if (!live.has(key.slice(0, key.indexOf(':')))) was.delete(key);
      }
      pads.forEach((pad, who) => {
        const ax = pad.axes[0] ?? 0;
        const ay = pad.axes[1] ?? 0;
        const b = (n: number): boolean =>
          (pad.buttons[n] as GamepadButton | undefined)?.pressed ?? false;
        const now: Record<PadStep, boolean> = {
          up: b(12) || ay < -STEP_PUSH,
          down: b(13) || ay > STEP_PUSH,
          left: b(14) || ax < -STEP_PUSH,
          right: b(15) || ax > STEP_PUSH,
          ok: b(0),
          back: b(1),
          L: b(4),
          R: b(5),
          menu: b(9),
        };
        for (const k of Object.keys(now) as PadStep[]) {
          const key = `${String(pad.index)}:${k}`;
          if (now[k] && !was.get(key)) out.push({ who, step: k });
          was.set(key, now[k]);
        }
      });
      return out;
    },
  };
}
