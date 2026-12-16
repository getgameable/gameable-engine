/**
 * The screen around the fight: health bars with a lagging shadow, rounds won
 * as pips, the clock, the big words, the hit count held a moment after a
 * combo ends, a callout beside a side (COUNTER, a string's name), the input
 * history and the frame advantage in training, a help line, and the note a
 * controller leaves when it connects.
 */
import type { Bound } from './slots';
import { display, el, setText } from './slots';

/** One side of the HUD. */
export interface HudSide {
  /** The fighter's name. */
  name: string;
  /** Health left, 0..1. */
  health: number;
  /** Rounds to win (pips drawn). 0 in training. */
  pips?: number;
  /** Rounds won (pips lit). */
  won?: number;
  /** The hits of the combo under way; under 2 is none. */
  combo?: number;
  /** Training: the input history, newest first, one line each. */
  history?: string;
}

/** What the HUD shows. */
export interface HudModel {
  /** Player 1's side (left). */
  p1: HudSide;
  /** Player 2's side (right). */
  p2: HudSide;
  /** The clock's words ('' hides it). */
  clock?: string;
  /** The big words, or none. */
  banner?: { big: string; sub?: string } | null;
  /** The help line. */
  help?: string;
  /** Training: the frame advantage line. */
  advantage?: string;
  /** Training: the string under way, as markup the game owns (`<b>` for a key). */
  track?: string;
}

/** The HUD's words. */
export interface HudWords {
  /** The hit count. */
  hits: (n: number) => string;
}

/** How long things stay (ms). */
export interface HudTimes {
  /** A combo's count stays this long after its last hit. Default 1170 (70 frames at 60). */
  combo: number;
  /** A callout stays this long. Default 1000. */
  callout: number;
  /** A controller's note stays this long. Default 3500. */
  note: number;
}

/** The HUD. */
export interface HudScreen {
  /** The HUD's root. */
  readonly element: HTMLElement;
  /**
   * Draw the model (every frame; only what changed touches the page).
   *
   * @param model What to show.
   */
  set(model: HudModel): void;
  /**
   * A word beside a side for a moment (COUNTER, CLEAN HIT, a string's name). A side the HUD does not have (a
   * rumble's third fighter) is ignored.
   *
   * @param side 0 or 1.
   * @param text The word.
   */
  callout(side: 0 | 1, text: string): void;
  /**
   * A note at the top for a moment (CONTROLLER 1 CONNECTED).
   *
   * @param text The words.
   */
  note(text: string): void;
  /**
   * Time passes: combos and callouts fade, the note goes. Once a frame.
   *
   * @param now Milliseconds.
   */
  update(now: number): void;
  /**
   * Shown or hidden; shown starts clean (no hit count or callout left from the last fight).
   *
   * @param on Shown.
   */
  show(on: boolean): void;
  /** Whether the HUD is up. */
  readonly shown: boolean;
}

/** The default words. */
export const HUD_WORDS: HudWords = { hits: (n) => `${String(n)} HITS` };

/** The default times. */
export const HUD_TIMES: HudTimes = { combo: 1170, callout: 1000, note: 3500 };

/**
 * The HUD on a bound root.
 *
 * @param bound The HUD's slots.
 * @param options The words and the times.
 * @param options.words The words.
 * @param options.times How long things stay.
 * @param options.now The clock (`performance.now()` by default).
 * @param options.note Where the controller's note goes, when not the `pad-note` slot (a page's own, outside the screens).
 * @returns The HUD.
 *
 * @example
 * ```ts
 * import { bindSlots, createHud } from 'gameable/screens';
 *
 * const root = document.createElement('div');
 * root.innerHTML = '<div data-slot="p1-health"></div><div data-slot="clock"></div>';
 * const hud = createHud(bindSlots(root));
 * hud.set({ p1: { name: 'REX STONE', health: 0.5 }, p2: { name: 'MAX STONE', health: 1 }, clock: '57' });
 * console.log(root.querySelector<HTMLElement>('[data-slot="p1-health"]')?.style.width); // '50.0%'
 * ```
 */
export function createHud(
  bound: Bound,
  options: {
    words?: Partial<HudWords>;
    times?: Partial<HudTimes>;
    now?: () => number;
    note?: HTMLElement;
  } = {},
): HudScreen {
  const root = bound.root;
  const doc = root.ownerDocument;
  const words = { ...HUD_WORDS, ...options.words };
  const times = { ...HUD_TIMES, ...options.times };
  const now = options.now ?? (() => performance.now());
  const sides = ([0, 1] as const).map((i) => {
    const p = i === 0 ? 'p1' : 'p2';
    return {
      name: bound.slot(`${p}-name`),
      fill: bound.slot(`${p}-health`),
      lag: bound.slot(`${p}-lag`),
      pips: bound.slot(`${p}-pips`),
      combo: bound.slot(`${p}-combo`),
      history: bound.slot(`${p}-history`),
      comboShown: 0,
      comboUntil: 0,
      call: '',
      callUntil: 0,
      comboHtml: '',
    };
  });
  const clock = bound.slot('clock');
  const banner = bound.slot('banner');
  const big = bound.slot('banner-big');
  const sub = bound.slot('banner-sub');
  const help = bound.slot('help');
  const advantage = bound.slot('advantage');
  const track = bound.slot('track');
  const noteBox = options.note ?? bound.slot('pad-note');
  let noteUntil = 0;
  let shown = true;

  return {
    element: root,
    set(model) {
      const t = now();
      for (const i of [0, 1] as const) {
        const m = i === 0 ? model.p1 : model.p2;
        const s = sides[i];
        setText(s.name, m.name);
        const pct = `${String(Math.round(Math.max(0, Math.min(1, m.health)) * 1000) / 10)}%`;
        if (s.fill.style.width !== pct) {
          s.fill.style.width = pct;
          s.lag.style.width = pct;
        }
        const pips = m.pips ?? 0;
        if (s.pips.childElementCount !== pips) {
          s.pips.textContent = '';
          for (let k = 0; k < pips; k++) el(doc, 'div', 'gs-pip pip', s.pips);
        }
        const won = m.won ?? 0;
        [...s.pips.children].forEach((p, k) => p.classList.toggle('on', k < won));
        const c = m.combo ?? 0;
        if (c >= 2 && (c !== s.comboShown || s.comboUntil <= t)) {
          s.comboShown = c;
          s.comboUntil = t + times.combo;
        } else if (c >= 2) s.comboUntil = t + times.combo;
        setText(s.history, m.history ?? '');
      }
      setText(clock, model.clock ?? '');
      const b = model.banner;
      if (b) {
        setText(big, b.big);
        setText(sub, b.sub ?? '');
      }
      const opacity = b ? '1' : '0';
      if (banner.style.opacity !== opacity) banner.style.opacity = opacity;
      setText(help, model.help ?? '');
      setText(advantage, model.advantage ?? '');
      const tr = model.track ?? '';
      if (track.innerHTML !== tr) track.innerHTML = tr;
    },
    callout(side, text) {
      // a side the HUD has no slot for (a rumble's third fighter) is nobody's callout
      const s = sides[side] as (typeof sides)[0] | undefined;
      if (!s) return;
      s.call = text;
      s.callUntil = now() + times.callout;
    },
    note(text) {
      setText(noteBox, text);
      noteBox.classList.add('on');
      noteUntil = now() + times.note;
    },
    update(t) {
      for (const s of sides) {
        const comboLeft = s.comboUntil - t;
        const callLeft = s.callUntil - t;
        const call = callLeft > 0 ? `<small>${s.call}</small>` : '';
        let html = '';
        let opacity = '';
        if (comboLeft > 0 && s.comboShown >= 2) {
          html = `${words.hits(s.comboShown)}${call}`;
          opacity = String(Math.min(1, comboLeft / 333));
        } else if (call) {
          html = call;
          opacity = String(Math.min(1, callLeft / 250));
        }
        if (s.comboHtml !== html) {
          s.comboHtml = html;
          s.combo.innerHTML = html;
        }
        if (s.combo.style.opacity !== opacity) s.combo.style.opacity = opacity;
      }
      if (noteUntil && t >= noteUntil) {
        noteUntil = 0;
        noteBox.classList.remove('on');
      }
    },
    show(on) {
      shown = on;
      display(root, on);
      for (const s of sides) {
        s.comboUntil = 0;
        s.callUntil = 0;
        s.comboHtml = '';
        s.combo.textContent = '';
      }
    },
    get shown() {
      return shown;
    },
  };
}
