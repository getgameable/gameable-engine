/**
 * The touch screen's controls (phones and tablets, for a player with no
 * keyboard and no controller): a
 * stick under the left thumb, wherever it lands, on `gameable/input`'s touch
 * layer and drawn by its stick overlay; named buttons under the right thumb,
 * held while a finger is on them; a button with a hold modifier (punch, kick)
 * throws the quick press as the finger lifts from a tap, and held, the press
 * with its modifier (the power one). Shown on a touch screen during a fight
 * only (the menus are tapped as they are); a key or a controller hides the
 * controls, a finger brings them back. A phone held upright is asked to turn
 * sideways: the fight is wide.
 */
import {
  createInputState,
  createStickOverlay,
  createTouchLayer,
  type TouchSink,
} from '@gameable/input';

import type { Bound } from './slots';
import { el } from './slots';

/** A named button under the right thumb. */
export interface TouchButton {
  /** What the game reads (`held('P')`). */
  id: string;
  /** The words on it. */
  label: string;
  /** Held past the hold time, this modifier is pressed with it; a tap is the quick press alone. */
  hold?: string;
}

/** What the controls say this frame. */
export interface TouchState {
  /** The stick: -1 left, 0, +1 right. */
  x: -1 | 0 | 1;
  /** The stick: +1 up, 0, -1 down. */
  y: -1 | 0 | 1;
  /** The buttons and modifiers held. */
  readonly down: Set<string>;
}

/** The touch controls. */
export interface TouchControls {
  /** The controls' root. */
  readonly element: HTMLElement;
  /** The stick and the buttons, as the game reads them. */
  readonly state: TouchState;
  /**
   * A button or modifier held.
   *
   * @param id Its id.
   * @returns True while held.
   */
  held(id: string): boolean;
  /**
   * The buttons (the page's own `[data-button]` buttons are used when it has them).
   *
   * @param buttons The buttons, in the order they are drawn.
   */
  bind(buttons: readonly TouchButton[]): void;
  /**
   * The fight on (the controls shown on a touch screen) or off (the menus; everything released).
   *
   * @param on The fight is on.
   */
  setFight(on: boolean): void;
  /** The last thing used was a finger (the controls show in a fight). */
  readonly coarse: boolean;
  /** Once a frame: the overlay follows the thumb, the turn-sideways ask follows the screen. */
  update(): void;
  /** Stop listening and take the controls off the page. */
  dispose(): void;
}

/** What the controls need. */
export interface TouchOptions {
  /** The buttons. */
  buttons?: readonly TouchButton[];
  /** A press held this long (ms) is the hold. Default 150. */
  holdMs?: number;
  /** A tap's press, as long as a controller's quickest (ms). Default 50. */
  tapMs?: number;
  /** The stick's reach from its centre to the rim, CSS pixels. Default 56. */
  reach?: number;
  /** The stick pushed past this share of its reach is a direction. Default a third. */
  threshold?: number;
  /** A screen narrower than this (its shorter side, CSS pixels) is a phone, asked to turn. Default 600. */
  phoneBelow?: number;
  /** The menu button's press. */
  onMenu?: () => void;
  /** The window (for the pointer kind, the keys and the size). */
  window?: Window;
  /** Where the turn-sideways ask goes, when not the `turn` slot (a page's own, outside the screens). */
  turn?: HTMLElement;
}

/**
 * Keep a pointer's events on an element (a browser that has already let the pointer go throws; nothing to do then).
 *
 * @param e The element.
 * @param id The pointer.
 */
function capture(e: Element, id: number): void {
  try {
    e.setPointerCapture(id);
  } catch {
    // the pointer is not active any more
  }
}

const SINK: TouchSink = {
  setKey: () => undefined,
  pulseKey: () => undefined,
  pointerDown: () => undefined,
  pointerMove: () => undefined,
  pointerUp: () => undefined,
  wheel: () => undefined,
};

/**
 * The touch controls on a bound root.
 *
 * @param bound The controls' slots: `stick`, `buttons`, `menu`, `turn`.
 * @param options What they need.
 * @returns The controls.
 *
 * @example
 * ```ts
 * import { bindSlots, createTouchControls } from 'gameable/screens';
 *
 * const root = document.createElement('div');
 * root.innerHTML = '<div data-slot="stick"></div><div data-slot="buttons"></div>';
 * document.body.append(root);
 * const touch = createTouchControls(bindSlots(root), { buttons: [{ id: 'P', label: 'PUNCH', hold: 'power' }] });
 * console.log(touch.held('P'), touch.state.x); // false 0
 * touch.dispose();
 * ```
 */
export function createTouchControls(bound: Bound, options: TouchOptions = {}): TouchControls {
  const root = bound.root;
  const doc = root.ownerDocument;
  const win = options.window ?? doc.defaultView ?? window;
  const holdMs = options.holdMs ?? 150;
  const tapMs = options.tapMs ?? 50;
  const reach = options.reach ?? 56;
  const threshold = reach * (options.threshold ?? 1 / 3);
  const phoneBelow = options.phoneBelow ?? 600;
  const zone = bound.slot('stick');
  const pad = bound.slot('buttons');
  const menu = bound.slot('menu');
  const turn = options.turn ?? bound.slot('turn');
  const state: TouchState = { x: 0, y: 0, down: new Set() };
  const timers = new Set<number>();
  /** How many buttons hold each modifier down: two strikes may share one (power). */
  const holders = new Map<string, number>();

  // a touch screen: the main pointer a finger; the last thing used wins
  let coarse = typeof win.matchMedia === 'function' && win.matchMedia('(pointer: coarse)').matches;
  let fightOn = false;
  const refresh = (): void => {
    doc.body.classList.toggle('touchscreen', coarse);
    root.classList.toggle('on', coarse && fightOn);
  };
  const setCoarse = (on: boolean): void => {
    if (on === coarse) return;
    coarse = on;
    refresh();
  };
  const onKey = (): void => {
    setCoarse(false);
  };
  const onPad = (): void => {
    setCoarse(false);
  };
  const onTouch = (): void => {
    setCoarse(true);
  };
  win.addEventListener('keydown', onKey);
  win.addEventListener('gamepadconnected', onPad);
  win.addEventListener('touchstart', onTouch, { passive: true });
  refresh();

  // the stick: gameable/input's touch layer on the zone, drawn by its overlay
  const input = createInputState();
  const layer = createTouchLayer(SINK, input.gamepads[input.gamepads.length - 1], input.touch, {
    sticks: 'left',
    reach,
  });
  const overlay = createStickOverlay({ parent: root, reach });
  /**
   * The zone as the layer's left half: an area twice the zone's width.
   *
   * @returns The area.
   */
  const area = (): { left: number; top: number; width: number; height: number } => {
    const r = zone.getBoundingClientRect();
    return { left: r.left, top: r.top, width: Math.max(1, r.width) * 2, height: r.height };
  };
  const readStick = (): void => {
    const s = input.touch.left;
    if (!s.active) {
      state.x = 0;
      state.y = 0;
      return;
    }
    const dx = s.touchX - s.originX;
    const dy = s.touchY - s.originY;
    state.x = dx > threshold ? 1 : dx < -threshold ? -1 : 0;
    state.y = dy < -threshold ? 1 : dy > threshold ? -1 : 0;
  };
  const onDown = (e: PointerEvent): void => {
    if (!layer.down(e, area(), performance.now())) return;
    capture(zone, e.pointerId);
    readStick();
    e.preventDefault();
  };
  const onMove = (e: PointerEvent): void => {
    if (layer.move(e)) readStick();
  };
  const onUp = (e: PointerEvent): void => {
    if (layer.up(e, performance.now(), e.type === 'pointercancel')) readStick();
  };
  zone.addEventListener('pointerdown', onDown);
  zone.addEventListener('pointermove', onMove);
  zone.addEventListener('pointerup', onUp);
  zone.addEventListener('pointercancel', onUp);

  // the buttons
  let made: HTMLButtonElement[] = [];
  const set = (id: string, on: boolean, b: HTMLElement): void => {
    if (on) state.down.add(id);
    else state.down.delete(id);
    b.classList.toggle('on', on);
  };
  /**
   * A timer the controls own (cleared on dispose).
   *
   * @param fn What runs.
   * @param ms After how long.
   * @returns The timer.
   */
  const later = (fn: () => void, ms: number): number => {
    const t = win.setTimeout(() => {
      timers.delete(t);
      fn();
    }, ms);
    timers.add(t);
    return t;
  };
  const wireButton = (b: HTMLButtonElement, id: string, hold: string | undefined): void => {
    let timer = 0;
    let powered = false;
    const down = (): void => {
      if (!hold) {
        set(id, true, b);
        return;
      }
      // the press waits to see whether it is a tap or a hold
      b.classList.add('on');
      powered = false;
      timer = later(() => {
        timer = 0;
        powered = true;
        holders.set(hold, (holders.get(hold) ?? 0) + 1);
        state.down.add(hold);
        state.down.add(id);
      }, holdMs);
    };
    const up = (cancel: boolean): void => {
      if (!hold) {
        set(id, false, b);
        return;
      }
      b.classList.remove('on');
      if (timer) {
        // a tap: the quick one, now
        win.clearTimeout(timer);
        timers.delete(timer);
        timer = 0;
        if (!cancel) {
          state.down.add(id);
          later(() => state.down.delete(id), tapMs);
        }
      } else if (powered) {
        state.down.delete(id);
        // the modifier stays while another button still holds it
        const left = (holders.get(hold) ?? 1) - 1;
        if (left > 0) holders.set(hold, left);
        else {
          holders.delete(hold);
          state.down.delete(hold);
        }
        powered = false;
      }
    };
    b.addEventListener('pointerdown', (e) => {
      capture(b, e.pointerId);
      down();
      e.preventDefault();
    });
    b.addEventListener('pointerup', () => {
      up(false);
    });
    b.addEventListener('pointercancel', () => {
      up(true);
    });
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });
  };
  const bind = (buttons: readonly TouchButton[]): void => {
    for (const b of made) b.remove();
    made = [];
    const own = [...pad.querySelectorAll<HTMLButtonElement>('[data-button]')];
    if (own.length) {
      for (const b of own) {
        const id = b.dataset.button ?? '';
        wireButton(b, id, b.dataset.hold ?? buttons.find((x) => x.id === id)?.hold);
      }
      return;
    }
    for (const spec of buttons) {
      const b = el(doc, 'button', `gs-btn touch-btn touch-${spec.id}`, pad, spec.label);
      b.dataset.button = spec.id;
      wireButton(b, spec.id, spec.hold);
      made.push(b);
    }
  };
  bind(options.buttons ?? []);
  menu.onclick = () => options.onMenu?.();

  const checkTurn = (): void => {
    const phone = coarse && Math.min(win.innerWidth, win.innerHeight) < phoneBelow;
    turn.classList.toggle('on', phone && win.innerHeight > win.innerWidth);
  };
  win.addEventListener('resize', checkTurn);
  checkTurn();
  // no page scroll or zoom from a thumb on the game
  const noScroll = (e: Event): void => {
    e.preventDefault();
  };
  doc.addEventListener('touchmove', noScroll, { passive: false });

  return {
    element: root,
    state,
    held: (id) => state.down.has(id),
    bind,
    setFight(on) {
      fightOn = on;
      refresh();
      if (!on) {
        layer.releaseAll();
        state.x = 0;
        state.y = 0;
        state.down.clear();
        holders.clear();
        for (const b of pad.querySelectorAll('.on')) b.classList.remove('on');
      }
    },
    get coarse() {
      return coarse;
    },
    update() {
      readStick();
      overlay.update(input.touch);
    },
    dispose() {
      win.removeEventListener('keydown', onKey);
      win.removeEventListener('gamepadconnected', onPad);
      win.removeEventListener('touchstart', onTouch);
      win.removeEventListener('resize', checkTurn);
      doc.removeEventListener('touchmove', noScroll);
      for (const t of timers) win.clearTimeout(t);
      overlay.dispose();
      doc.body.classList.remove('touchscreen');
      root.remove();
    },
  };
}
