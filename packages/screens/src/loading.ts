/**
 * The loading screen: the page opens on it, and until the game's own things
 * are in it is only a loading screen (the ring and the bar, no modes to press);
 * ready, the modes. The bar is real progress, never a sweep. Nothing can be
 * selected until the game is ready.
 */
import type { Bound } from './slots';
import { display, el, setText } from './slots';

/** A mode the loading screen offers (single player, multiplayer, watch, training). */
export interface LoadingMode {
  /** What the game is told when it is chosen. */
  id: string;
  /** The words on the button. */
  label: string;
  /** Drawn smaller, under a rule (a mode for the few). */
  small?: boolean;
}

/** What the loading screen shows. */
export interface LoadingModel {
  /** How much is in, 0..1. */
  frac: number;
  /** The words under the ring. */
  text: string;
  /** The game's own things are in: the modes are there to press. */
  ready: boolean;
  /** The game's title, where the markup has a slot for it. */
  title?: string;
  /** A line under the title. */
  subtitle?: string;
}

/** The loading screen. */
export interface LoadingScreen {
  /** The screen's root. */
  readonly element: HTMLElement;
  /**
   * Draw the bar and the words; ready shows the modes.
   *
   * @param model What to show.
   */
  set(model: LoadingModel): void;
  /**
   * The modes, when the markup has none of its own (a page's own `[data-mode]` buttons are found and kept).
   *
   * @param modes The modes, in order.
   */
  modes(modes: readonly LoadingMode[]): void;
  /** The modes' ids, in order. */
  readonly modeIds: string[];
  /** The marked mode's place. */
  readonly marked: number;
  /**
   * Mark a mode (the keys, a pad, the mouse over it).
   *
   * @param i Its place; wraps.
   */
  mark(i: number): void;
  /**
   * Choose the marked mode, or one by place. Nothing until ready.
   *
   * @param i The place; the marked one when left out.
   */
  choose(i?: number): void;
  /** The page opened straight into a fight: the screen without its modes. */
  hideModes(): void;
  /** Shown, and whether it is. */
  show(): void;
  /**
   * Away: a fade, or gone at once.
   *
   * @param now Gone at once.
   */
  hide(now?: boolean): void;
  /** Whether the screen is up. */
  readonly shown: boolean;
  /** Whether the modes are there to press. */
  readonly ready: boolean;
}

/**
 * The loading screen on a bound root.
 *
 * @param bound The screen's slots.
 * @param onMode What a chosen mode does.
 * @returns The screen.
 *
 * @example
 * ```ts
 * import { bindSlots, createLoadingScreen } from 'gameable/screens';
 *
 * const root = document.createElement('div');
 * root.innerHTML = '<div data-slot="bar"></div><div data-slot="text"></div><div data-slot="modes"></div>';
 * const loading = createLoadingScreen(bindSlots(root), (id) => console.log('mode', id));
 * loading.modes([{ id: 'cpu', label: 'SINGLE PLAYER' }]);
 * loading.set({ frac: 1, text: 'THE GAME IS READY', ready: true });
 * loading.choose(); // mode cpu
 * ```
 */
export function createLoadingScreen(bound: Bound, onMode: (id: string) => void): LoadingScreen {
  const root = bound.root;
  const doc = root.ownerDocument;
  const bar = bound.slot('bar');
  const text = bound.slot('text');
  const modesBox = bound.slot('modes');
  let buttons: HTMLButtonElement[] = [
    ...modesBox.querySelectorAll<HTMLButtonElement>('[data-mode]'),
  ];
  let marked = 0;
  let ready = false;
  let shown = true;
  let modesHidden = false;

  const wire = (): void => {
    buttons.forEach((b, i) => {
      b.onmouseenter = () => {
        mark(i);
      };
      b.onclick = () => {
        choose(i);
      };
    });
    mark(buttons.findIndex((b) => b.classList.contains('on')));
  };
  const mark = (i: number): void => {
    if (!buttons.length) return;
    marked = ((i % buttons.length) + buttons.length) % buttons.length;
    buttons.forEach((b, k) => b.classList.toggle('on', k === marked));
  };
  const choose = (i = marked): void => {
    if (!ready || modesHidden) return;
    const b = buttons[i] as HTMLButtonElement | undefined;
    if (b?.dataset.mode) onMode(b.dataset.mode);
  };
  wire();

  return {
    element: root,
    set(model) {
      const pct = Math.round(Math.max(0, Math.min(1, model.frac)) * 100);
      const width = `${String(pct)}%`;
      if (bar.style.width !== width) bar.style.width = width;
      setText(text, model.text);
      if (model.title !== undefined) setText(bound.slot('title'), model.title);
      if (model.subtitle !== undefined) setText(bound.slot('subtitle'), model.subtitle);
      ready = model.ready;
      root.classList.toggle('loading', !ready);
    },
    modes(modes) {
      for (const b of buttons) if (b.parentElement === modesBox && !b.dataset.kept) b.remove();
      buttons = [];
      let rule = false;
      for (const m of modes) {
        if (m.small && !rule) {
          rule = true;
          el(doc, 'div', 'gs-rule ld-rule', modesBox);
        }
        const b = el(
          doc,
          'button',
          m.small ? 'gs-mode small ld-small' : 'gs-mode',
          modesBox,
          m.label,
        );
        b.dataset.mode = m.id;
        buttons.push(b);
      }
      if (buttons[0]) buttons[0].classList.add('on');
      wire();
    },
    get modeIds() {
      return buttons.map((b) => b.dataset.mode ?? '');
    },
    get marked() {
      return marked;
    },
    mark,
    choose,
    hideModes() {
      modesHidden = true;
      for (const e of modesBox.querySelectorAll<HTMLElement>('[data-mode], [data-rule], .gs-rule'))
        display(e, false);
    },
    show() {
      shown = true;
      root.classList.remove('gone');
      display(root, true);
    },
    hide(now = false) {
      shown = false;
      if (now) display(root, false);
      else root.classList.add('gone');
    },
    get shown() {
      return shown;
    },
    get ready() {
      return ready;
    },
  };
}
