/**
 * THE WAIT'S FIRST SCRIPT. It is built by itself and written into the page's html (vite.config.ts), so it runs before
 * any of the page's own code has come (12 files, 3.8 MB, measured on the page's build): the waiting cloud is on screen from
 * the page's first moment, as the studio's stage puts its cloud up the moment it knows a character is coming, so a
 * visitor sees at once that the page is not stuck.
 *
 * It owns the wait from then on: the particles (src/wait/drawer.ts), the ring (src/wait/ring.ts) and the steps
 * (src/wait/state.ts). The page's code, once it is in, tells it what it learns through `window.__visitWait`: the
 * camera, where he will stand, how much of his files has come (from the first ask: src/wait/bytes.ts), that his first
 * copy is on the page (`soften`), and that it can go, the moment he is ready (src/wait/page.ts). Between his first copy
 * and his being ready he is soft (the page's canvas blurred: style.css `data-soft`) under a thinner cloud, and the ring
 * counts on to 100: no figure is seen filling in piece by piece. The wait never holds him back: it goes the moment he
 * is ready, and he comes sharp as it does.
 *
 * To the page that frames this one (a card on another site, the studio's card player) it says `gameable-wait` once,
 * at the wait's first drawn frame: the page has something to show, so a picture over it can fade into it.
 * If the character arrives before the wait can be announced, `gameable-shown` (src/shown.ts) goes out on its own.
 * A browser that cannot draw the particles shows the ring alone and announces that instead.
 */
import { makeCloud } from './cloud';
import { createDrawer } from './drawer';
import { readGround, showGround } from '../ground';
import { RING_AFTER_MS, expectedCharacter, type Bounds } from './numbers';
import { createRing } from './ring';
import { createWaitState } from './state';

/** The word to the page that frames this one: its wait is on screen. */
export const WAIT = 'gameable-wait';

/** What the page's code tells the wait, and reads of it. */
export interface VisitWait {
  /** Whether the wait is over: nothing of it is on the page any more. */
  readonly over: boolean;
  /** When its first frame was drawn, milliseconds on the page's clock; null before. */
  readonly firstMs: number | null;
  /** The camera the page draws through (4 x 4, column-major), each frame it draws. */
  camera(view: ArrayLike<number>, projection: ArrayLike<number>): void;
  /** Where he will stand. */
  expect(where: Bounds): void;
  /** How much of his files has come, 0..1. */
  progress(part: number): void;
  /** His first copy is on the page: he is soft under the cloud, thinner now, and the ring counts on until he is
   * ready. */
  soften(): void;
  /**
   * Something of him is on the page (his first copy, or all of him), a thing is shown instead, or he could not be
   * drawn: the cloud fades out and the ring goes.
   */
  letGo(): void;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);
/** How long the cloud takes to move from where this script put it to where the page's camera sees it, ms. */
const GLIDE_MS = 600;
/** The longest the word to the page around waits for the lookup's ground, ms. */
const GROUND_WAIT_MS = 1500;
/** How long an already visible ring shows 100% at readiness, with or without particles. */
const DONE_MS = 900;

/**
 * Whether a camera has a point in view: in front of it, and on the screen or a little past its edge.
 *
 * @param view The world as the camera sees it (4 x 4, column-major).
 * @param projection Its lens.
 * @param at The point.
 * @returns Whether it is in view.
 */
export function inView(
  view: ArrayLike<number>,
  projection: ArrayLike<number>,
  at: readonly number[],
): boolean {
  const x = view[0] * at[0] + view[4] * at[1] + view[8] * at[2] + view[12];
  const y = view[1] * at[0] + view[5] * at[1] + view[9] * at[2] + view[13];
  const z = view[2] * at[0] + view[6] * at[1] + view[10] * at[2] + view[14];
  const w = -z;
  if (!(w > 0.2)) return false;
  const nx = (projection[0] * x + projection[8] * z) / w;
  const ny = (projection[5] * y + projection[9] * z) / w;
  return Math.abs(nx) <= 1.2 && Math.abs(ny) <= 1.2;
}

/**
 * A lens (4 x 4, column-major).
 *
 * @param fov The lens, degrees.
 * @param aspect Width over height.
 * @returns The projection.
 */
function lens(fov: number, aspect: number): Float32Array {
  const f = 1 / Math.tan((fov * Math.PI) / 360);
  const near = 0.05,
    far = 200;
  const m = new Float32Array(16);
  m[0] = f / Math.max(0.01, aspect);
  m[5] = f;
  m[10] = (far + near) / (near - far);
  m[11] = -1;
  m[14] = (2 * far * near) / (near - far);
  return m;
}

/**
 * The world as a camera sees it: level, looking at a point from a little above, straight ahead of the character.
 *
 * @param aimY The height it looks at.
 * @param dist How far it stands.
 * @param pitch How far above level, radians.
 * @returns The view (4 x 4, column-major).
 */
function looking(aimY: number, dist: number, pitch: number): Float32Array {
  const c = Math.cos(pitch),
    s = Math.sin(pitch);
  // right (1,0,0), up (0,c,-s), back (0,s,c); the eye at aim + back * dist
  const ey = aimY + s * dist,
    ez = c * dist;
  const m = new Float32Array(16);
  m[0] = 1;
  m[5] = c;
  m[6] = s;
  m[9] = -s;
  m[10] = c;
  m[13] = -(c * ey - s * ez);
  m[14] = -(s * ey + c * ez);
  m[15] = 1;
  return m;
}

/**
 * Start the wait on a page.
 *
 * @param win The page's window.
 * @param parent The page this one is framed by (itself when it is the top page).
 * @returns What the page's code tells it; null where there is no page to draw on.
 */
export function startWait(win: Window, parent: Window = win.parent): VisitWait | null {
  const doc = win.document;
  if (!doc.body) return null;
  const since = win.performance.now();
  const quiet = win.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const canvas = doc.createElement('canvas');
  canvas.className = 'visit-wait';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText =
    'position:fixed;inset:0;width:100%;height:100%;display:block;pointer-events:none;z-index:5';
  let drawer = quiet ? null : createDrawer(canvas, makeCloud());
  if (drawer) doc.body.append(canvas);
  // (no particles, by the person's choice or the browser's: the ring alone)
  const state = createWaitState(!drawer);
  const ring = createRing(doc);

  // the camera: this script's own until the page's is known, then the page's, the cloud gliding from one to the other
  let own: { view: Float32Array; projection: Float32Array } | null = null;
  let ownAspect = 0;
  let liveView: ArrayLike<number> | undefined;
  let liveProjection: ArrayLike<number> | undefined;
  let liveSince = 0;
  const view = new Float32Array(16);
  const projection = new Float32Array(16);
  const ownCamera = (aspect: number): { view: Float32Array; projection: Float32Array } => {
    if (own && ownAspect === aspect) return own;
    // the page's whole-figure view of whoever is expected (src/game.ts `body`: a 35 degree lens, a little above level;
    // src/camera.ts: 8 % of the height over the hair, 5 % under the soles, never narrower than half his height)
    const b = state.bounds;
    const bottom = b.centre[1] - b.half[1];
    const h = 2 * b.half[1];
    const seen = Math.max(h / (1 - 0.08 - 0.05), (0.5 * h) / Math.max(0.2, aspect));
    const dist = seen / (2 * Math.tan((35 * Math.PI) / 360));
    ownAspect = aspect;
    own = {
      view: looking(bottom + h + 0.08 * seen - seen / 2, dist, 0.06),
      projection: lens(35, aspect),
    };
    return own;
  };

  let over = false;
  let firstMs: number | null = null;
  let said = false;
  let drewCloud = false;
  let ringVisible = false;
  let completedAt: number | null = null;
  let last = since;
  let raf = 0;

  // WHAT THE LOOKUP ALREADY SAYS, read from the answer the page's first script asked for (index.html): the ground the
  // page stands on, put up now and not when the page's code is in (a card that took its picture off at once showed a
  // dark page that turned white a moment later), and where the character will stand (the top of his hair). The
  // page's own code reads the same answer as before: this is a copy of it.
  const early = (win as { __visitLookup?: { answer?: Promise<Response> } }).__visitLookup?.answer;
  /** the ground is up, or the lookup names none: the page behind the particles is the one that stays */
  let grounded = !early;
  void early
    ?.then((answer) => (answer.ok ? (answer.clone().json() as Promise<unknown>) : null))
    .then((read) => {
      const lookup = (read ?? {}) as {
        setting?: { splat?: unknown } | null;
        world?: unknown;
        figure?: { bottom?: unknown; top?: unknown } | null;
      };
      // (a place or a made world is its own ground: the page draws it)
      const ground =
        typeof lookup.setting?.splat === 'string' || typeof lookup.world === 'string'
          ? null
          : readGround(lookup);
      if (ground) showGround(ground, doc.documentElement);
      const f = lookup.figure;
      if (f && typeof f.bottom === 'number' && typeof f.top === 'number') {
        const tall = f.top - f.bottom;
        if (tall > 0.2 && tall < 20) {
          state.expect(expectedCharacter(f.bottom, f.top));
          own = null;
        }
      }
    })
    .catch(() => undefined)
    .finally(() => {
      grounded = true;
    });

  const say = (): void => {
    // the word waits for the ground (never long: a lookup slower than this, and the page shows as it is)
    if (said || state.leaving || (!grounded && win.performance.now() - since < GROUND_WAIT_MS))
      return;
    said = true;
    firstMs = win.performance.now();
    win.performance.mark?.('visit-wait:first');
    if (parent !== win) parent.postMessage({ kind: WAIT }, '*');
  };
  const end = (): void => {
    delete doc.documentElement.dataset.soft;
    if (over) return;
    over = true;
    win.cancelAnimationFrame(raf);
    drawer?.dispose();
    canvas.remove();
    ring.remove();
  };
  const step = (now: number): void => {
    raf = win.requestAnimationFrame(step);
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    const drawStatus = drawer?.status();
    if (drawStatus === 'failed') {
      drawer?.dispose();
      canvas.remove();
      drawer = null;
    }
    state.tick(dt);
    const showDone = completedAt !== null && now - completedAt < DONE_MS;
    if (!showDone && (state.phase === 'gone' || (!drawer && state.leaving))) {
      end();
      return;
    }
    const width = doc.documentElement.clientWidth || win.innerWidth;
    const height = doc.documentElement.clientHeight || win.innerHeight;
    if (width < 1 || height < 1) return;
    const dpr = Math.min(win.devicePixelRatio || 1, 2);
    const mine = ownCamera(width / height);
    const glide = liveView ? smooth(Math.min(1, (now - liveSince) / GLIDE_MS)) : 0;
    for (let i = 0; i < 16; i++) {
      view[i] = liveView ? mine.view[i] + (liveView[i] - mine.view[i]) * glide : mine.view[i];
      projection[i] = liveProjection
        ? mine.projection[i] + (liveProjection[i] - mine.projection[i]) * glide
        : mine.projection[i];
    }
    const dark = doc.documentElement.dataset.ground !== 'light';
    const frame = state.frame();
    if (drawer && drawStatus === 'ready') {
      drawer.resize(width, height, dpr);
      drawer.draw(frame, { view, projection, height, dpr, time: now / 1000, dark });
      if (frame.on) {
        drewCloud = true;
        say();
      }
    }
    // The ring stays at the cloud's heart through loading and briefly shows 100% at readiness.
    const waited = showDone || (!state.leaving && (!drawer || now - since >= RING_AFTER_MS));
    let at: { x: number; y: number } | null = null;
    if (waited) {
      const c = state.bounds.centre;
      const vx = view[0] * c[0] + view[4] * c[1] + view[8] * c[2] + view[12];
      const vy = view[1] * c[0] + view[5] * c[1] + view[9] * c[2] + view[13];
      const vz = view[2] * c[0] + view[6] * c[1] + view[10] * c[2] + view[14];
      const w = -vz;
      if (w > 0.01) {
        const nx = (projection[0] * vx + projection[8] * vz) / w;
        const ny = (projection[5] * vy + projection[9] * vz) / w;
        if (Number.isFinite(nx) && Number.isFinite(ny))
          at = { x: ((nx + 1) / 2) * width, y: ((1 - ny) / 2) * height };
      }
    }
    ringVisible = at !== null;
    ring.show(at, state.fraction, dark);
    if (!drawer && at) say();
  };
  raf = win.requestAnimationFrame(step);

  return {
    get over() {
      return over;
    },
    get firstMs() {
      return firstMs;
    },
    camera(v, p) {
      // The page's camera looks at nothing for its first frames, before its game has framed the character: the
      // cloud keeps this script's own camera until the page's has the cloud's heart in view.
      if (!liveView) {
        if (!inView(v, p, state.bounds.centre)) return;
        liveSince = win.performance.now();
      }
      liveView = v;
      liveProjection = p;
    },
    expect(where) {
      state.expect(where);
      own = null;
    },
    progress(part) {
      state.progress(part);
    },
    soften() {
      if (state.phase === 'gone' || state.leaving) return;
      state.soften();
      doc.documentElement.dataset.soft = '';
    },
    letGo() {
      if (over || state.leaving) return;
      delete doc.documentElement.dataset.soft;
      if (state.fraction === 1 && ringVisible) completedAt = win.performance.now();
      if (completedAt !== null || (drawer && drewCloud)) state.letGo();
      else end();
    },
  };
}

declare global {
  interface Window {
    /** The wait this page's first script started (src/wait/first.ts); absent where it did not run. */
    __visitWait?: VisitWait | null;
  }
}

if (
  typeof window !== 'undefined' &&
  typeof document !== 'undefined' &&
  window.__visitWait === undefined
) {
  try {
    window.__visitWait = startWait(window);
  } catch (error) {
    // the page loads as it always has, with no sign of its own: the page around it keeps its cover until
    // `gameable-shown`
    console.warn('the wait could not start:', error);
    window.__visitWait = null;
  }
}
