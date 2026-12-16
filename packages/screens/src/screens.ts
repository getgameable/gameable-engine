/**
 * The screen kit's front door: every screen a fighting game needs, on the
 * page's own markup where it has it (found by `data-screen`) and on the
 * kit's default markup where it does not, driven by one set of keys,
 * controllers and fingers.
 *
 * Who shows what: `show('loading' | 'select' | 'versus' | 'none')` for the
 * full screens (one at a time), `fight(on)` for the HUD and the touch
 * controls (they stay under the versus screen while a fight is set up behind
 * it), `pause.show(model)` over a fight. The kit runs its own frame loop:
 * the controllers' menu steps, the keys on the menus, the HUD's fades, the
 * stick's ring.
 */
import { findOrMakeScreen, type ScreenName } from './defaults';
import { createHud, type HudScreen, type HudTimes, type HudWords } from './hud';
import { createKeys, type Keys } from './keys';
import { createLoadingScreen, type LoadingMode, type LoadingScreen } from './loading';
import { createPads, type PadNavigator, type Pads, type PadStep } from './pads';
import { createPauseScreen, type PauseScreen } from './pause';
import type { FigureOf, PicturesOf } from './pictures';
import {
  createSelectScreen,
  type PickHow,
  type RosterEntry,
  type SelectScreen,
  type Tape,
} from './select';
import { bindSlots } from './slots';
import { applyTheme, resolveScreensTheme, type ScreensTheme } from './theme';
import { createTouchControls, type TouchButton, type TouchControls } from './touch';
import { createVersusScreen, type VersusScreen, type VersusWords } from './versus';

/** What the screens tell the game. */
export interface ScreensEvents {
  /**
   * A mode was chosen on the loading screen.
   *
   * @param id The mode.
   */
  mode?: (id: string) => void;
  /**
   * A tile was picked on the select screen.
   *
   * @param id The fighter.
   * @param side 0 or 1 for a step of that side's keys or controller; undefined for a click or a tap.
   * @param how A click or a step.
   */
  pick?: (id: string, side: 0 | 1 | undefined, how: PickHow) => void;
  /** FIGHT (the button, Enter, a controller's ok). */
  fight?: () => void;
  /**
   * BACK, from the select screen (to the modes) or the versus screen (out of the fight).
   *
   * @param from The screen.
   */
  back?: (from: 'select' | 'versus') => void;
  /**
   * A tab on the select screen.
   *
   * @param tab The tab.
   */
  tab?: (tab: '1v1' | 'rumble') => void;
  /** The menu asked for in a fight (Escape, a controller's Options, the touch screen's MENU). */
  menu?: () => void;
}

/** One side's keys on the select screen. */
export interface SelectKeyMap {
  /** Left. */
  left: string[];
  /** Right. */
  right: string[];
  /** Up. */
  up: string[];
  /** Down. */
  down: string[];
}

/** The keys the kit reads on its screens (`KeyboardEvent.code`s). */
export interface ScreensKeys {
  /** Player 1 across the grid. */
  p1: SelectKeyMap;
  /** The other side across the grid. */
  p2: SelectKeyMap;
  /** FIGHT. */
  fight: string[];
  /** BACK. */
  back: string[];
  /** The marked mode up. */
  modeUp: string[];
  /** The marked mode down. */
  modeDown: string[];
  /** Choose the marked mode. */
  modeOk: string[];
  /** The menu in a fight. */
  menu: string[];
}

/** The default keys: player 1 on W A S D, the other on the arrows, Enter fights, Escape backs out. */
export const SCREENS_KEYS: ScreensKeys = {
  p1: { left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'] },
  p2: { left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'] },
  fight: ['Enter'],
  back: ['Escape'],
  modeUp: ['ArrowUp', 'KeyW'],
  modeDown: ['ArrowDown', 'KeyS'],
  modeOk: ['Enter', 'Space', 'KeyJ'],
  menu: ['Escape'],
};

/** The words a controller leaves when it connects or goes. */
export interface PadNoteWords {
  /** Connected, by its number (1 the first). */
  connected: (n: number) => string;
  /** Gone. */
  disconnected: string;
}

/** What the kit needs. */
export interface ScreensOptions {
  /** Where the screens live (the page's markup is looked for under it). Default the document's body. */
  root?: HTMLElement;
  /** The roster, in the tiles' order. */
  roster?: readonly RosterEntry[];
  /** Tiles to a row. Default 6. */
  columns?: number;
  /** A fixed stage scaled into the window, centred: every `data-slot="stage"` is fitted. */
  stage?: { width: number; height: number };
  /** The default markup's look. */
  theme?: ScreensTheme;
  /** Where the fighters' pictures are. */
  pictures?: PicturesOf;
  /** A fighter's tale of the tape. */
  tape?: (id: string) => Tape | null;
  /** A game's own figure in the slots (its turntable), instead of pictures. */
  figure?: FigureOf;
  /** A fighter's name by id, for one not on the roster (another form of a tile's fighter); the roster's names otherwise. */
  name?: (id: string) => string | undefined;
  /** The loading screen's modes, when the markup has none of its own. */
  modes?: readonly LoadingMode[];
  /** The touch controls' buttons and timings. */
  touch?: { buttons?: readonly TouchButton[]; holdMs?: number; tapMs?: number; reach?: number };
  /** The keys. */
  keys?: Partial<ScreensKeys>;
  /** The words. */
  words?: {
    versus?: Partial<VersusWords>;
    hud?: Partial<HudWords>;
    padNote?: PadNoteWords | false;
  };
  /** How long the HUD's combos, callouts and notes stay. */
  times?: Partial<HudTimes>;
  /** What the screens tell the game. */
  on?: ScreensEvents;
  /** Run the kit's own frame loop. Default true where `requestAnimationFrame` exists. */
  loop?: boolean;
  /** The window. */
  window?: Window;
  /** Where the controllers are read from. */
  navigator?: PadNavigator;
}

/** The full screens, one up at a time. */
export type FullScreen = 'loading' | 'select' | 'versus' | 'none';

/** The screen kit. */
export interface Screens {
  /** Where the screens live. */
  readonly root: HTMLElement;
  /** The loading screen. */
  readonly loading: LoadingScreen;
  /** The select screen. */
  readonly select: SelectScreen;
  /** The versus screen. */
  readonly versus: VersusScreen;
  /** The HUD. */
  readonly hud: HudScreen;
  /** The touch controls. */
  readonly touch: TouchControls;
  /** The pause screen. */
  readonly pause: PauseScreen;
  /** The controllers. */
  readonly pads: Pads;
  /** The keys. */
  readonly keys: Keys;
  /**
   * One full screen up, the others away.
   *
   * @param name The screen, or none.
   */
  show(name: FullScreen): void;
  /** The full screen up now. */
  readonly shown: FullScreen;
  /**
   * The fight on: the HUD, and on a touch screen the controls.
   *
   * @param on On or off.
   */
  fight(on: boolean): void;
  /** Whether the fight is on. */
  readonly fighting: boolean;
  /**
   * One frame: the controllers' steps, the keys, the fades, the stick's ring. The kit's own loop calls it.
   *
   * @param now Milliseconds.
   */
  update(now?: number): void;
  /** Which screens use the kit's default markup. */
  readonly made: ScreenName[];
  /** The slots asked for that the page's markup does not have, by screen. */
  readonly missing: Record<ScreenName, string[]>;
  /** Stop the loop and the listeners; the kit's default markup off the page. */
  dispose(): void;
}

/**
 * Fit a fixed stage into the window, centred.
 *
 * @param stage The element.
 * @param width The stage's width.
 * @param height The stage's height.
 * @param win The window.
 */
function fitStage(stage: HTMLElement, width: number, height: number, win: Window): void {
  const s = Math.min(win.innerWidth / width, win.innerHeight / height);
  stage.style.transform = `translate(-50%, -50%) scale(${String(s)})`;
}

/**
 * Make the screen kit.
 *
 * @param options What it needs.
 * @returns The kit.
 *
 * @example
 * ```ts
 * import { createScreens } from 'gameable/screens';
 *
 * const screens = createScreens({
 *   roster: [{ id: 'rex', name: 'REX STONE' }, { id: 'max', name: 'MAX STONE' }],
 *   modes: [{ id: 'cpu', label: 'SINGLE PLAYER' }],
 *   on: { mode: (id) => console.log('mode', id), pick: (id) => console.log('pick', id) },
 * });
 * screens.loading.set({ frac: 1, text: 'THE GAME IS READY', ready: true });
 * screens.show('select');
 * screens.select.set({ pair: ['rex', 'max'], picking: 'PICK PLAYER 1' });
 * console.log(screens.shown, screens.made.length); // 'select' 6
 * screens.dispose();
 * ```
 */
export function createScreens(options: ScreensOptions = {}): Screens {
  const root = options.root ?? document.body;
  const doc = root.ownerDocument;
  const win = options.window ?? doc.defaultView ?? window;
  const on = options.on ?? {};
  const keymap: ScreensKeys = { ...SCREENS_KEYS, ...options.keys };
  const theme = resolveScreensTheme(options.theme);
  const made: ScreenName[] = [];
  const missing = {} as Record<ScreenName, string[]>;
  const screen = (name: ScreenName): ReturnType<typeof bindSlots> => {
    const { element, made: isMade } = findOrMakeScreen(root, name);
    if (isMade) {
      made.push(name);
      applyTheme(element, theme);
    }
    const bound = bindSlots(element);
    missing[name] = bound.missing;
    return bound;
  };

  /**
   * A page's own slot outside every screen (the controller's note, the turn-sideways ask: shown on the menus too).
   *
   * @param name The slot.
   * @returns The element, or undefined.
   */
  const pageSlot = (name: string): HTMLElement | undefined =>
    [...root.querySelectorAll<HTMLElement>(`[data-slot="${name}"]`)].find(
      (e) => !e.closest('[data-screen]'),
    );
  const loading = createLoadingScreen(screen('loading'), (id) => on.mode?.(id));
  if (options.modes && !loading.modeIds.length) loading.modes(options.modes);
  const select = createSelectScreen(screen('select'), {
    roster: options.roster ?? [],
    columns: options.columns,
    pictures: options.pictures,
    tape: options.tape,
    figure: options.figure,
    name: options.name,
    onPick: (id, side, how) => on.pick?.(id, side, how),
    onFight: () => on.fight?.(),
    onBack: () => on.back?.('select'),
    onTab: (t) => on.tab?.(t),
  });
  const names = new Map((options.roster ?? []).map((r) => [r.id, r.name]));
  const versus = createVersusScreen(screen('versus'), {
    name: (id) => options.name?.(id) ?? names.get(id) ?? id,
    pictures: options.pictures,
    figure: options.figure,
    words: options.words?.versus,
    onBack: () => on.back?.('versus'),
  });
  const hud = createHud(screen('fight'), {
    words: options.words?.hud,
    times: options.times,
    note: pageSlot('pad-note'),
  });
  const touch = createTouchControls(screen('touch'), {
    ...options.touch,
    window: win,
    turn: pageSlot('turn'),
    onMenu: () => on.menu?.(),
  });
  const pause = createPauseScreen(screen('pause'));
  const pads = createPads(options.navigator ?? win.navigator);
  const keys = createKeys(win);

  let shown: FullScreen = 'loading';
  let fighting = false;
  hud.show(false);
  touch.setFight(false);

  // a controller plugged in (the browser tells only once one of its buttons is pressed): said on screen
  const noteWords = options.words?.padNote;
  const padWords: PadNoteWords | null =
    noteWords === false
      ? null
      : (noteWords ?? {
          connected: (n) => `CONTROLLER ${String(n)} CONNECTED`,
          disconnected: 'CONTROLLER DISCONNECTED',
        });
  const onPadIn = (e: Event): void => {
    if (padWords) hud.note(padWords.connected((e as GamepadEvent).gamepad.index + 1));
  };
  const onPadOut = (): void => {
    if (padWords) hud.note(padWords.disconnected);
  };
  win.addEventListener('gamepadconnected', onPadIn);
  win.addEventListener('gamepaddisconnected', onPadOut);

  // a fixed stage scaled into the window
  const stages = options.stage
    ? [...root.querySelectorAll<HTMLElement>('[data-slot="stage"]')]
    : [];
  const fit = (): void => {
    if (!options.stage) return;
    for (const s of stages) fitStage(s, options.stage.width, options.stage.height, win);
  };
  fit();
  win.addEventListener('resize', fit);

  const take = (codes: readonly string[]): boolean => {
    let any = false;
    for (const c of codes) if (keys.take(c)) any = true;
    return any;
  };

  const update = (now = performance.now()): void => {
    // a screen that took itself down (the versus screen done loading, the loading screen gone into a fight) is
    // not up any more: the keys go to the fight, not to a screen nobody sees
    if (shown === 'versus' && !versus.shown) shown = 'none';
    if (shown === 'loading' && !loading.shown) shown = 'none';
    const steps = pads.steps();
    const step = (k: PadStep, who?: number): boolean =>
      steps.some((x) => x.step === k && (who === undefined || x.who === who));
    if (shown === 'loading') {
      if (loading.ready) {
        if (take(keymap.modeDown) || step('down')) loading.mark(loading.marked + 1);
        if (take(keymap.modeUp) || step('up')) loading.mark(loading.marked - 1);
        if (take(keymap.modeOk) || step('ok') || step('menu')) loading.choose();
      }
      keys.clear();
    } else if (shown === 'select') {
      if (take(keymap.fight) || step('ok') || step('menu')) on.fight?.();
      else if (take(keymap.back) || step('back')) on.back?.('select');
      else {
        if (step('L') || step('R')) on.tab?.(step('R') ? 'rumble' : '1v1');
        const sides = [keymap.p1, keymap.p2] as const;
        for (const side of [0, 1] as const) {
          const k = sides[side];
          if (take(k.left) || step('left', side)) select.step(side, -1, 0);
          if (take(k.right) || step('right', side)) select.step(side, 1, 0);
          if (take(k.up) || step('up', side)) select.step(side, 0, -1);
          if (take(k.down) || step('down', side)) select.step(side, 0, 1);
        }
      }
      keys.clear();
    } else if (shown === 'versus') {
      if (take(keymap.back) || step('back') || step('menu')) on.back?.('versus');
      keys.clear();
    } else if (fighting) {
      if (take(keymap.menu) || step('menu')) on.menu?.();
    }
    hud.update(now);
    touch.update();
  };

  let raf = 0;
  const loopOn = options.loop ?? typeof win.requestAnimationFrame === 'function';
  const frame = (): void => {
    update();
    raf = win.requestAnimationFrame(frame);
  };
  if (loopOn) raf = win.requestAnimationFrame(frame);

  return {
    root,
    loading,
    select,
    versus,
    hud,
    touch,
    pause,
    pads,
    keys,
    show(name) {
      shown = name;
      if (name === 'loading') loading.show();
      else loading.hide(name === 'none');
      if (name === 'select') select.show();
      else select.hide();
      if (name !== 'versus') versus.hide(true);
      keys.clear();
    },
    get shown() {
      return shown;
    },
    fight(onNow) {
      fighting = onNow;
      hud.show(onNow);
      touch.setFight(onNow);
    },
    get fighting() {
      return fighting;
    },
    update,
    made,
    missing,
    dispose() {
      pause.hide();
      if (raf) win.cancelAnimationFrame(raf);
      win.removeEventListener('gamepadconnected', onPadIn);
      win.removeEventListener('gamepaddisconnected', onPadOut);
      win.removeEventListener('resize', fit);
      keys.dispose();
      touch.dispose();
      for (const name of made) root.querySelector(`[data-screen="${name}"]`)?.remove();
    },
  };
}
