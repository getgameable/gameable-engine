/**
 * The versus screen, which is also the loading screen before a fight: player
 * 1 on one side, the opponent on the other, VS between them, and while
 * anything the fight needs is still coming a spinning ring and a bar. It shows
 * at least 1.5 s, and until every fighter in the fight is in (`versusDone`).
 * A fighter that did not load is named, with the way back.
 */
import type { FigureOf, FigureView, PicturesOf } from './pictures';
import { createPictureFigure } from './pictures';
import type { Bound } from './slots';
import { display, setText } from './slots';

/** The words the versus screen says. */
export interface VersusWords {
  /** While the fighters load, with the percentage in. */
  loading: (pct: number) => string;
  /** Everything is in. */
  ready: string;
  /** A fighter did not load, by name. */
  failed: (name: string) => string;
}

/** The default words. */
export const VERSUS_WORDS: VersusWords = {
  loading: (pct) => `LOADING THE FIGHTERS ${String(pct)}%`,
  ready: 'THE FIGHTERS ARE READY',
  failed: (name) => `${name} DID NOT LOAD`,
};

/** The versus screen. */
export interface VersusScreen {
  /** The screen's root. */
  readonly element: HTMLElement;
  /**
   * Player 1's fighter against the rest (one, or a rumble's).
   *
   * @param p1 Player 1's fighter.
   * @param others The rest, the first of them big on the right.
   */
  show(p1: string, others: readonly string[]): void;
  /**
   * How much is in, everything in, or a fighter that did not load (with the way back).
   *
   * @param frac 0..1.
   * @param allIn Everything the fight needs is in.
   * @param failed The name of a fighter that did not load, or ''.
   */
  progress(frac: number, allIn: boolean, failed: string): void;
  /**
   * Away, fading into the fight.
   *
   * @param now Gone at once.
   */
  hide(now?: boolean): void;
  /** Whether the screen is up. */
  readonly shown: boolean;
  /** When it was shown (ms, `performance.now()`), for the 1.5 s rule. */
  readonly shownAt: number;
}

/** What the versus screen needs. */
export interface VersusOptions {
  /** A fighter's name, by id. */
  name: (id: string) => string;
  /** Where the fighters' pictures are. */
  pictures?: PicturesOf;
  /** A game's own figure in the slots, instead of pictures. */
  figure?: FigureOf;
  /** A name over two lines, the last word on the second ("REX STONE" -> REX / STONE). Default true. */
  twoLines?: boolean;
  /** The words. */
  words?: Partial<VersusWords>;
  /** Back, out of the fight that did not load. */
  onBack: () => void;
  /** The clock (`performance.now()` by default). */
  now?: () => number;
}

/**
 * A name over two lines, the last word on the second.
 *
 * @param e The element.
 * @param name The name.
 */
function twoLineName(e: HTMLElement, name: string): void {
  const words = name.split(' ');
  e.textContent = '';
  if (words.length < 2) e.textContent = name;
  else
    e.append(
      words.slice(0, -1).join(' '),
      e.ownerDocument.createElement('br'),
      words[words.length - 1] ?? '',
    );
}

/**
 * The versus screen on a bound root.
 *
 * @param bound The screen's slots.
 * @param options What it needs.
 * @returns The screen.
 *
 * @example
 * ```ts
 * import { bindSlots, createVersusScreen } from 'gameable/screens';
 *
 * const root = document.createElement('div');
 * root.innerHTML = '<div data-slot="p1-name"></div><div data-slot="p2-name"></div><div data-slot="text"></div>';
 * const versus = createVersusScreen(bindSlots(root), { name: (id) => id.toUpperCase(), onBack: () => undefined });
 * versus.show('rex', ['max']);
 * versus.progress(0.5, false, '');
 * console.log(root.querySelector('[data-slot="text"]')?.textContent); // 'LOADING THE FIGHTERS 50%'
 * ```
 */
export function createVersusScreen(bound: Bound, options: VersusOptions): VersusScreen {
  const root = bound.root;
  const words = { ...VERSUS_WORDS, ...options.words };
  const now = options.now ?? (() => performance.now());
  const twoLines = options.twoLines ?? true;
  const nameL = bound.slot('p1-name');
  const nameR = bound.slot('p2-name');
  const more = bound.slot('more');
  const text = bound.slot('text');
  const fill = bound.slot('bar');
  const spin = bound.slot('spinner');
  const back = bound.slot('back');
  back.onclick = () => {
    options.onBack();
  };
  const figure = (side: 0 | 1): FigureView | null => {
    const slot = bound.slot(side === 0 ? 'p1-figure' : 'p2-figure');
    if (options.figure) return options.figure(slot, side, 'versus');
    if (options.pictures)
      return createPictureFigure(slot, options.pictures, side === 0 ? 'right' : 'left', 'versus');
    return null;
  };
  const left = figure(0);
  const right = figure(1);
  let shown = false;
  let shownAt = 0;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  display(root, false);

  return {
    element: root,
    show(p1, others) {
      shown = true;
      shownAt = now();
      clearTimeout(hideTimer);
      root.classList.remove('gone');
      display(root, true);
      const other = others[0] ?? p1;
      left?.show(p1);
      right?.show(other);
      left?.setPlaying(true);
      right?.setPlaying(true);
      if (twoLines) {
        twoLineName(nameL, options.name(p1));
        twoLineName(nameR, options.name(other));
      } else {
        setText(nameL, options.name(p1));
        setText(nameR, options.name(other));
      }
      setText(more, others.length > 1 ? `+ ${others.slice(1).map(options.name).join(', ')}` : '');
      this.progress(0, false, '');
    },
    progress(frac, allIn, failed) {
      const pct = Math.round(Math.max(0, Math.min(1, frac)) * 100);
      setText(text, failed ? words.failed(failed) : allIn ? words.ready : words.loading(pct));
      const width = `${String(allIn ? 100 : pct)}%`;
      if (fill.style.width !== width) fill.style.width = width;
      const hideSpin = allIn || !!failed;
      if ((spin.style.visibility === 'hidden') !== hideSpin)
        spin.style.visibility = hideSpin ? 'hidden' : '';
      display(back, !!failed);
    },
    hide(now = false) {
      if (!shown) return;
      shown = false;
      left?.setPlaying(false);
      right?.setPlaying(false);
      if (now) display(root, false);
      else {
        root.classList.add('gone');
        hideTimer = setTimeout(() => {
          if (!shown) display(root, false);
        }, 500);
      }
    },
    get shown() {
      return shown;
    },
    get shownAt() {
      return shownAt;
    },
  };
}
