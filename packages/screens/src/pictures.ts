/**
 * A fighter standing big on the select screen or the versus screen, from
 * the game's own pictures: a still shows at once; an idle video loops over it
 * with no seam; picked, the fighter makes a pick move once and goes back into
 * the idle. The still, the idle's first frame and the pick move's last frame
 * are the same picture, so each change is seamless. Until the still is in, a
 * spinning ring (never an empty space). A phone saving power plays no video:
 * the still stays.
 */
import { gameUrl } from '@gameable/assets';
import { el } from './slots';

/** Which way a standing fighter faces, and where. */
export type Facing = 'left' | 'right';

/** Where a figure stands. */
export type Place = 'select' | 'versus';

/** A fighter's pictures for one place and facing. */
export interface Pictures {
  /** The whole figure standing (the idle's first frame). */
  still: string;
  /** The idle, looping with no seam. */
  idle?: string;
  /** The pick move, played once, ending on the idle's first frame. */
  pick?: string;
}

/**
 * Where a fighter's pictures are, by facing and place; null for a fighter with none.
 *
 * @example
 * ```ts
 * import type { PicturesOf } from 'gameable/screens';
 *
 * const pictures: PicturesOf = (id, facing) => ({ still: `fighters/${id}/still-${facing}.jpg` });
 * console.log(pictures('rex', 'right', 'select')?.still); // 'fighters/rex/still-right.jpg'
 * ```
 */
export type PicturesOf = (id: string, facing: Facing, place: Place) => Pictures | null;

/** A figure in a slot: whatever draws a picked fighter there. */
export interface FigureView {
  /**
   * This fighter, standing.
   *
   * @param id The fighter.
   * @param picked The fighter was just picked: its pick move first, once.
   */
  show(id: string, picked?: boolean): void;
  /** The screen hidden: nothing plays; shown again, the idle from the start. */
  setPlaying(on: boolean): void;
  /** Take the figure off the page. */
  dispose(): void;
}

/**
 * A game's own way to draw a picked fighter in a figure slot (its turntable, its render).
 *
 * @example
 * ```ts
 * import type { FigureOf } from 'gameable/screens';
 *
 * const figure: FigureOf = (slot) => ({
 *   show: (id) => (slot.textContent = id),
 *   setPlaying: () => undefined,
 *   dispose: () => (slot.textContent = ''),
 * });
 * console.log(typeof figure); // 'function'
 * ```
 */
export type FigureOf = (slot: HTMLElement, side: 0 | 1, place: Place) => FigureView;

const ready = (v: HTMLVideoElement): boolean => v.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA;

/**
 * A fighter's pictures in a slot.
 *
 * @param slot The slot (a box the figure fills).
 * @param pictures Where the pictures are.
 * @param facing Which way the fighter faces.
 * @param place Where the figure stands.
 * @returns The figure.
 *
 * @example
 * ```ts
 * import { createPictureFigure } from 'gameable/screens';
 *
 * const slot = document.createElement('div');
 * const figure = createPictureFigure(slot, (id) => ({ still: `${id}.jpg` }), 'right', 'select');
 * figure.show('rex');
 * console.log(slot.querySelector('img')?.getAttribute('src')); // 'rex.jpg'
 * ```
 */
export function createPictureFigure(
  slot: HTMLElement,
  pictures: PicturesOf,
  facing: Facing,
  place: Place,
): FigureView {
  const doc = slot.ownerDocument;
  const video = (cls: string, loop: boolean): HTMLVideoElement => {
    const v = el(doc, 'video', cls);
    v.muted = true;
    v.defaultMuted = true;
    v.playsInline = true;
    v.loop = loop;
    v.preload = 'auto';
    v.disablePictureInPicture = true;
    v.setAttribute('muted', '');
    v.setAttribute('playsinline', '');
    return v;
  };
  const ring = el(doc, 'div', 'gs-spin spin');
  const still = el(doc, 'img', 'gs-still');
  still.alt = '';
  still.decoding = 'async';
  const idle = video('gs-idle', true);
  const pick = video('gs-pick', false);
  slot.append(ring, still, idle, pick);
  still.onload = () => {
    ring.classList.remove('on');
  };
  still.onerror = () => {
    ring.classList.remove('on');
  };
  let id = '';
  /** a token per change of fighter or move: a late event of an earlier one does nothing */
  let turn = 0;
  let playing = true;
  let has: Pictures | null = null;

  const playIdle = (t: number, fromPick = false): void => {
    const v = idle;
    if (!has?.idle) return;
    const go = (): void => {
      if (t !== turn || !playing) return;
      v.currentTime = 0;
      v.play().then(
        () => {
          if (t !== turn) return;
          v.classList.add('on');
          if (fromPick)
            requestAnimationFrame(() => {
              if (t === turn) pick.classList.remove('on');
            });
          else pick.classList.remove('on');
        },
        // a phone saving power plays no video: the still stays (the move's last frame is the same picture)
        () => undefined,
      );
    };
    if (ready(v)) go();
    else {
      v.oncanplay = () => {
        v.oncanplay = null;
        go();
      };
      if (v.networkState === HTMLMediaElement.NETWORK_EMPTY) v.load();
    }
  };
  const playPick = (t: number): void => {
    const p = pick;
    if (!has?.pick) {
      playIdle(t);
      return;
    }
    const go = (): void => {
      if (t !== turn || !playing) return;
      p.currentTime = 0;
      p.play().then(
        () => {
          if (t !== turn) return;
          p.classList.add('on');
        },
        () => {
          playIdle(t);
        },
      );
    };
    p.onended = () => {
      if (t !== turn) return;
      // its last frame is the idle's first: the idle from the start under it, then the move gone
      playIdle(t, true);
    };
    if (ready(p)) go();
    else {
      p.oncanplay = () => {
        p.oncanplay = null;
        go();
      };
      p.load();
    }
  };

  return {
    show(next, picked = false) {
      if (next === id && !picked) return;
      const t = ++turn;
      if (next !== id) {
        id = next;
        has = pictures(next, facing, place);
        still.src = gameUrl(has?.still ?? '');
        ring.classList.toggle('on', !!has && !still.complete);
        idle.classList.remove('on');
        pick.classList.remove('on');
        if (has?.idle) idle.src = gameUrl(has.idle);
        else idle.removeAttribute('src');
        if (has?.pick) pick.src = gameUrl(has.pick);
        else pick.removeAttribute('src');
      }
      if (picked) playPick(t);
      else playIdle(t);
    },
    setPlaying(on) {
      if (on === playing) return;
      playing = on;
      if (!on) {
        idle.pause();
        pick.pause();
        pick.classList.remove('on');
      } else if (id) playIdle(++turn);
    },
    dispose() {
      turn++;
      ring.remove();
      still.remove();
      idle.remove();
      pick.remove();
    },
  };
}
