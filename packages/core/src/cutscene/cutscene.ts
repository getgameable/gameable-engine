/**
 * The cutscene player: a clip drawn over the stage at a moment that matters (a
 * boss falls, a level ends, a reveal). One helper for every template and game.
 *
 * What it does: the clip is preloaded when the game names it, so it starts the
 * moment it is called; a black layer fades in over the canvas with the poster
 * showing until the clip's first frame; a tap or a key (Escape, Enter, Space)
 * skips it when allowed; the layer fades out and the game is back. The host
 * hooks `onPause` and `onDuck` pause the stage and duck the game's sound (the
 * player knows no engine and no mixer: `gameable/host`'s cutscene bridge
 * wires both). Phones: `playsinline`, and when the browser refuses to start the
 * clip with sound before a touch, it starts muted; when it refuses even that,
 * the poster waits for the next tap and the clip starts on it.
 *
 * Plain DOM, inline styles, the STYLE.md tokens (the dark surface, the light
 * text, the UI face), no stylesheet.
 */
import { gameUrl } from '@gameable/assets';

/** Why a cutscene ended. */
export type CutsceneEndReason = 'ended' | 'skipped' | 'failed';

/** What `play` resolves with. */
export interface CutsceneEnd {
  /** The clip's URL as given to `play`. */
  readonly url: string;
  /** Natural end, skipped by the person, or the clip could not play. */
  readonly reason: CutsceneEndReason;
  /** Seconds between the call and the end, fades included. */
  readonly seconds: number;
  /** The browser's words when `reason` is `'failed'`. */
  readonly error?: string;
}

/** Options for one `play`. */
export interface CutscenePlayOptions {
  /** Fade in over this many milliseconds. Default 400. */
  readonly fadeIn?: number;
  /** Fade out over this many milliseconds. Default 400. */
  readonly fadeOut?: number;
  /** A tap or a key ends it early. Default true. */
  readonly skippable?: boolean;
  /** A still shown until the first frame (and while a phone waits for a tap). */
  readonly poster?: string;
  /** Pause the stage under it (`onPause(true)`). Default true. */
  readonly pause?: boolean;
  /** The game's sound level under the clip, 0..1 (`onDuck`). Default 0.15. */
  readonly duck?: number;
  /** Play the clip without its own sound. Default false. */
  readonly muted?: boolean;
}

/** Options for {@link createCutscenePlayer}. */
export interface CutscenePlayerOptions {
  /** The element to mount into. Defaults to `document.body`. */
  readonly container?: HTMLElement;
  /** Stacking order. Default 25: over the HUD (10) and the touch sticks (20), under the badge (30). */
  readonly zIndex?: number;
  /** Called with `true` when a clip starts and `false` when it ends: the host pauses the stage. */
  readonly onPause?: (paused: boolean) => void;
  /** Called with the game's sound level under the clip, and `1` when it ends: the host ducks the mixer. */
  readonly onDuck?: (level: number) => void;
  /** The words of the skip hint. Default `'Tap to skip'`. */
  readonly skipHint?: string;
  /** The words shown while a phone waits for a tap to start the clip. Default `'Tap to play'`. */
  readonly tapHint?: string;
  /** A clock, for tests. Default `performance.now`. */
  readonly now?: () => number;
}

/** The events a listener can take. */
export interface CutsceneEvents {
  /** A clip started (the layer is up, the clip asked to play). */
  readonly start: (url: string) => void;
  /** A clip ended, however it ended. */
  readonly end: (end: CutsceneEnd) => void;
}

/** The player. */
export interface CutscenePlayer {
  /** The URL of the clip playing now, or `null`. */
  readonly playing: string | null;
  /**
   * Fetch a clip (and its poster) ahead of time so `play` starts at once.
   *
   * @param url The clip's URL.
   * @param options The poster to fetch beside it.
   * @returns Resolves when the browser has enough of the clip to start, or at once without a DOM.
   */
  preload(url: string, options?: { readonly poster?: string }): Promise<void>;
  /**
   * Draw the clip over the stage; resolves when it is over.
   *
   * @param url The clip's URL (one given to `preload` starts at once).
   * @param options Fades, skip, poster, pause, duck.
   * @returns How it ended.
   */
  play(url: string, options?: CutscenePlayOptions): Promise<CutsceneEnd>;
  /** End the clip playing now as `'skipped'`, whether or not it is skippable. */
  skip(): void;
  /**
   * Listen.
   *
   * @param event `'start'` or `'end'`.
   * @param listener Called on each.
   * @returns Unsubscribe.
   */
  on<K extends keyof CutsceneEvents>(event: K, listener: CutsceneEvents[K]): () => void;
  /** Take the layer off the page and drop the preloaded clips. */
  dispose(): void;
}

const DEFAULT_FADE_MS = 400;
const DEFAULT_DUCK = 0.15;
const DEFAULT_Z = 25;
/** Keys that skip. */
const SKIP_KEYS: ReadonlySet<string> = new Set(['Escape', 'Enter', ' ', 'Spacebar']);

/** The layer: black, over everything the stage draws, taps land on it. */
const LAYER_STYLE: readonly string[] = [
  'position:fixed',
  'inset:0',
  'background:#000',
  'display:none',
  'opacity:0',
  'pointer-events:auto',
  'touch-action:none',
  'user-select:none',
  '-webkit-user-select:none',
  'cursor:default',
];
const MEDIA_STYLE: readonly string[] = [
  'position:absolute',
  'inset:0',
  'width:100%',
  'height:100%',
  'object-fit:contain',
  'background:#000',
];
/** The hint pill, bottom right, in the brand's face on the dark surface. */
const HINT_STYLE: readonly string[] = [
  'position:absolute',
  'right:calc(16px + env(safe-area-inset-right, 0px))',
  'bottom:calc(16px + env(safe-area-inset-bottom, 0px))',
  'padding:8px 14px',
  'border-radius:999px',
  'background:rgba(28,29,34,0.82)',
  'border:1px solid #2e2f36',
  'color:#f2f2f4',
  'font:600 13px/1 "Plus Jakarta Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
  'letter-spacing:-0.01em',
  'white-space:nowrap',
  'pointer-events:none',
  'display:none',
];

/**
 * Apply a list of declarations to an element.
 *
 * @param element The element.
 * @param declarations `property:value` strings.
 */
function applyStyle(element: HTMLElement, declarations: readonly string[]): void {
  for (const declaration of declarations) {
    const at = declaration.indexOf(':');
    element.style.setProperty(declaration.slice(0, at), declaration.slice(at + 1));
  }
}

/**
 * Force a layout, so a transition set right after starts from the value set before.
 *
 * @param element The element.
 */
function reflow(element: HTMLElement): void {
  // reading the height is the whole effect
  element.getBoundingClientRect();
}

/**
 * Wait.
 *
 * @param ms Milliseconds.
 * @returns Resolves after `ms`.
 */
function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, Math.max(0, ms));
  });
}

/**
 * Make the player.
 *
 * @param options See {@link CutscenePlayerOptions}.
 * @returns The player; without a DOM every call resolves at once with `'failed'`.
 *
 * @example
 * ```ts
 * import { createCutscenePlayer } from 'gameable/core';
 *
 * const cutscene = createCutscenePlayer({ onPause: (p) => console.log('paused', p) });
 * void cutscene.preload('/cutscenes/kael-falls.mp4', { poster: '/cutscenes/kael-falls.jpg' });
 * // later, at the moment:
 * const end = await cutscene.play('/cutscenes/kael-falls.mp4', { fadeIn: 300, skippable: true });
 * console.log(end.reason); // 'ended' | 'skipped' | 'failed'
 * ```
 */
export function createCutscenePlayer(options: CutscenePlayerOptions = {}): CutscenePlayer {
  const doc =
    options.container?.ownerDocument ?? (typeof document === 'undefined' ? null : document);
  const now =
    options.now ?? (() => (typeof performance === 'undefined' ? Date.now() : performance.now()));
  const listeners = {
    start: new Set<CutsceneEvents['start']>(),
    end: new Set<CutsceneEvents['end']>(),
  };
  const preloaded = new Map<string, HTMLVideoElement>();
  const posters = new Map<string, HTMLImageElement>();
  let playing: string | null = null;
  /** Ends the clip playing now; set while one plays. */
  let endNow: ((reason: CutsceneEndReason, error?: string) => void) | null = null;
  /** Counts the plays: an older play's fade-out tail must not undo a newer one. */
  let generation = 0;

  if (doc === null) {
    return {
      get playing() {
        return playing;
      },
      preload: () => Promise.resolve(),
      play: (url) => Promise.resolve({ url, reason: 'failed', seconds: 0, error: 'no document' }),
      skip: () => undefined,
      on: () => () => undefined,
      dispose: () => undefined,
    };
  }

  /** The document, narrowed once for the closures below. */
  const page: Document = doc;
  const container = options.container ?? page.body;
  const layer = page.createElement('div');
  layer.className = 'aos-cutscene';
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-label', 'Cutscene');
  applyStyle(layer, LAYER_STYLE);
  layer.style.setProperty('z-index', String(options.zIndex ?? DEFAULT_Z));
  const poster = page.createElement('img');
  poster.className = 'aos-cutscene-poster';
  poster.alt = '';
  poster.draggable = false;
  applyStyle(poster, MEDIA_STYLE);
  poster.style.setProperty('display', 'none');
  const hint = page.createElement('div');
  hint.className = 'aos-cutscene-hint';
  applyStyle(hint, HINT_STYLE);
  layer.appendChild(poster);
  layer.appendChild(hint);
  container.appendChild(layer);
  let mounted: HTMLVideoElement | null = null;

  /**
   * A `<video>` for a URL, made once and kept.
   *
   * @param url The clip's URL.
   * @returns The element, loading.
   */
  function videoFor(url: string): HTMLVideoElement {
    const had = preloaded.get(url);
    if (had !== undefined) return had;
    const video = page.createElement('video');
    video.className = 'aos-cutscene-video';
    video.preload = 'auto';
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.disablePictureInPicture = true;
    video.controls = false;
    video.src = gameUrl(url);
    applyStyle(video, MEDIA_STYLE);
    video.style.setProperty('display', 'none');
    video.load();
    preloaded.set(url, video);
    return video;
  }

  /**
   * Fetch a poster once.
   *
   * @param url The poster's URL.
   * @returns The image.
   */
  function posterFor(url: string): HTMLImageElement {
    const had = posters.get(url);
    if (had !== undefined) return had;
    const img = page.createElement('img');
    img.src = gameUrl(url);
    posters.set(url, img);
    return img;
  }

  /**
   * Put a video into the layer (one at a time).
   *
   * @param video The element.
   */
  function mount(video: HTMLVideoElement): void {
    if (mounted === video) return;
    if (mounted !== null) {
      mounted.style.setProperty('display', 'none');
      mounted.remove();
    }
    layer.insertBefore(video, poster);
    mounted = video;
  }

  function emitStart(url: string): void {
    for (const l of listeners.start) l(url);
  }
  function emitEnd(end: CutsceneEnd): void {
    for (const l of listeners.end) l(end);
  }

  const player: CutscenePlayer = {
    get playing() {
      return playing;
    },

    preload(url, opts) {
      const video = videoFor(url);
      if (opts?.poster !== undefined) posterFor(opts.poster);
      if (video.readyState >= 3) return Promise.resolve();
      return new Promise((resolve) => {
        const done = (): void => {
          video.removeEventListener('canplaythrough', done);
          video.removeEventListener('loadeddata', done);
          video.removeEventListener('error', done);
          resolve();
        };
        video.addEventListener('canplaythrough', done);
        video.addEventListener('loadeddata', done);
        video.addEventListener('error', done);
      });
    },

    async play(url, opts = {}) {
      if (endNow !== null) endNow('skipped');
      generation += 1;
      const gen = generation;
      const t0 = now();
      const fadeIn = opts.fadeIn ?? DEFAULT_FADE_MS;
      const fadeOut = opts.fadeOut ?? DEFAULT_FADE_MS;
      const skippable = opts.skippable ?? true;
      const pause = opts.pause ?? true;
      const duck = opts.duck ?? DEFAULT_DUCK;
      const video = videoFor(url);
      mount(video);
      video.muted = opts.muted ?? false;
      video.loop = false;
      playing = url;

      // the poster until the first frame
      if (opts.poster !== undefined) {
        poster.src = posterFor(opts.poster).src;
        poster.style.setProperty('display', 'block');
      } else {
        poster.style.setProperty('display', 'none');
      }
      video.style.setProperty('display', 'block');
      hint.textContent = options.skipHint ?? 'Tap to skip';
      hint.style.setProperty('display', skippable ? 'block' : 'none');
      layer.style.setProperty('transition', `opacity ${String(fadeIn)}ms ease-out`);
      layer.style.setProperty('display', 'block');
      // a layout read, so the transition starts from 0
      reflow(layer);
      layer.style.setProperty('opacity', '1');
      if (pause) options.onPause?.(true);
      options.onDuck?.(Math.min(1, Math.max(0, duck)));
      emitStart(url);

      const end = await new Promise<CutsceneEnd>((resolve) => {
        let settled = false;
        /** Read through a call: `finish` may have run during an `await` above. */
        const isSettled = (): boolean => settled;
        /** The phone refused to start the clip: the next tap starts it. */
        let waitingForTap = false;
        const cleanup: (() => void)[] = [];
        const finish = (reason: CutsceneEndReason, error?: string): void => {
          if (settled) return;
          settled = true;
          endNow = null;
          for (const c of cleanup) c();
          resolve({
            url,
            reason,
            seconds: (now() - t0) / 1000,
            ...(error === undefined ? {} : { error }),
          });
        };
        endNow = finish;

        const hidePoster = (): void => {
          if (video.currentTime > 0 || video.readyState >= 2)
            poster.style.setProperty('display', 'none');
        };
        const onEnded = (): void => {
          finish('ended');
        };
        const onError = (): void => {
          finish('failed', video.error?.message ?? 'the clip could not be played');
        };
        const onTap = (e: Event): void => {
          if (waitingForTap) {
            waitingForTap = false;
            hint.style.setProperty('display', skippable ? 'block' : 'none');
            hint.textContent = options.skipHint ?? 'Tap to skip';
            void video.play().catch((err: unknown) => {
              finish('failed', err instanceof Error ? err.message : String(err));
            });
            return;
          }
          if (skippable) {
            e.preventDefault();
            finish('skipped');
          }
        };
        const onKey = (e: KeyboardEvent): void => {
          if (!SKIP_KEYS.has(e.key)) return;
          if (waitingForTap) {
            onTap(e);
            return;
          }
          if (skippable) {
            e.preventDefault();
            finish('skipped');
          }
        };
        video.addEventListener('playing', hidePoster);
        video.addEventListener('timeupdate', hidePoster);
        video.addEventListener('ended', onEnded);
        video.addEventListener('error', onError);
        layer.addEventListener('pointerdown', onTap);
        page.addEventListener('keydown', onKey);
        cleanup.push(() => {
          video.removeEventListener('playing', hidePoster);
          video.removeEventListener('timeupdate', hidePoster);
          video.removeEventListener('ended', onEnded);
          video.removeEventListener('error', onError);
          layer.removeEventListener('pointerdown', onTap);
          page.removeEventListener('keydown', onKey);
        });

        try {
          video.currentTime = 0;
        } catch {
          // not seekable yet: it starts from the top anyway
        }
        const start = async (): Promise<void> => {
          try {
            await video.play();
          } catch (first: unknown) {
            if (isSettled()) return;
            // the phone's rule: no sound before a touch. Muted it may go; else the next tap starts it.
            if (!video.muted) {
              video.muted = true;
              try {
                await video.play();
                return;
              } catch {
                // fall through to the tap
              }
            }
            if (isSettled()) return;
            if (
              first instanceof Error &&
              first.name !== 'NotAllowedError' &&
              first.name !== 'AbortError'
            ) {
              finish('failed', first.message);
              return;
            }
            waitingForTap = true;
            hint.textContent = options.tapHint ?? 'Tap to play';
            hint.style.setProperty('display', 'block');
          }
        };
        void start();
      });

      // the fade out, then the game is back; unless a newer clip took the layer meanwhile
      if (gen !== generation) {
        emitEnd(end);
        return end;
      }
      playing = null;
      layer.style.setProperty('transition', `opacity ${String(fadeOut)}ms ease-in`);
      layer.style.setProperty('opacity', '0');
      await wait(fadeOut);
      if (gen !== generation) {
        emitEnd(end);
        return end;
      }
      video.pause();
      layer.style.setProperty('display', 'none');
      poster.style.setProperty('display', 'none');
      hint.style.setProperty('display', 'none');
      options.onDuck?.(1);
      if (pause) options.onPause?.(false);
      emitEnd(end);
      return end;
    },

    skip() {
      if (endNow !== null) endNow('skipped');
    },

    on(event, listener) {
      const set = listeners[event] as Set<CutsceneEvents[typeof event]>;
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    },

    dispose() {
      if (endNow !== null) endNow('skipped');
      for (const v of preloaded.values()) {
        v.pause();
        v.removeAttribute('src');
        v.load();
        v.remove();
      }
      preloaded.clear();
      posters.clear();
      layer.remove();
      listeners.start.clear();
      listeners.end.clear();
    },
  };
  return player;
}
