/**
 * THE OWNER'S LOOK for a page shown on another site (the studio's Embed templates: the talk button's look, the words'
 * look, the camera, each changed in the studio and seen at once in its previews). Kept out of `visit.ts` (its text is the visit bundle, under a size budget) and out of `page.ts` (the one
 * look of a page in a tab of its own, unchanged when the address names none of these).
 *
 * Read from the page's address, so a pasted code carries them, and from the frame around the page, so the studio's
 * preview changes at once without loading the character again:
 *
 * | Word     | Values                              | Means                                                     |
 * | -------- | ----------------------------------- | --------------------------------------------------------- |
 * | `mic`    | `round` (as today), `pill`, `bar`   | The talk button: the round mic, a pill "Talk", a wide bar |
 * |          |                                     | "Talk to <name>"                                          |
 * | `micAt`  | `middle` (as today), `left`, `right`| Where the talk button stands along the foot               |
 * | `micTone`| `glass` (as today), `mint`, `white`,| Its colour at rest                                        |
 * |          | `dark`                              |                                                           |
 * | `nameAt` | `none` (as today), `top`, `bottom`  | The character's name on the page                          |
 * | `line`   | up to 80 characters                 | A line under the name                                     |
 * | `font`   | `clean` (as today), `serif`, `round`| The name's and the line's letters                         |
 * | `ink`    | `light` (as today), `dark`          | The name's and the line's colour                          |
 * | `pose`   | `<yaw>,<elev>,<radius>,<fov>,<x>,<y>,<z>` | The owner's own view (`camera.ts` VisitPose)        |
 * | `lens`   | `<computer>,<phone>`                | The owner's lens, degrees (`camera.ts` VisitLens)         |
 *
 * The frame around the page sends `{ kind: 'gameable-look', look, view?, pose? }` (LOOK_KIND): the look is applied at
 * once; a `view` (portrait, half, body, room) or a `pose` (seven numbers, or null for none) moves the camera there.
 * `{ kind: 'gameable-view?' }` (VIEW_ASK) is answered `{ kind: 'gameable-view', pose }` (VIEW_SAID): the camera as the
 * visitor has turned it now, the seven numbers to keep as `pose`. The message's `lens` ([computer, phone], degrees) is
 * the owner's lens: the studio's stage camera, changed in its Embed window with the same controls as the stage's
 * camera, and seen at once in the preview as on the stage.
 *
 * In a frame, a turn, a zoom or a move of the view by the visitor's own hand is said to the frame too, unasked
 * (`{ kind: 'gameable-view', pose, hand: true }`): the studio's preview takes it as the owner's view (a drag inside
 * either preview sets the camera).
 */
import { isVisitFov, poseFromNumbers, type VisitPose } from './cameraPose';

export type { VisitPose } from './cameraPose';

/** The owner's lens: the vertical field of view, degrees, for a computer's screen and for a phone's (src/camera.ts). */
export interface VisitLens {
  fov: number;
  phone: number;
}

export type MicShape = 'round' | 'pill' | 'bar';
export type MicAt = 'middle' | 'left' | 'right';
export type MicTone = 'glass' | 'mint' | 'white' | 'dark';
export type NameAt = 'none' | 'top' | 'bottom';
export type LookFont = 'clean' | 'serif' | 'round';
export type LookInk = 'light' | 'dark';

export interface PageLook {
  mic: MicShape;
  micAt: MicAt;
  micTone: MicTone;
  nameAt: NameAt;
  line: string;
  font: LookFont;
  ink: LookInk;
}

/** The look of a page whose address names none of these: today's page. */
export const PLAIN_LOOK: PageLook = {
  mic: 'round',
  micAt: 'middle',
  micTone: 'glass',
  nameAt: 'none',
  line: '',
  font: 'clean',
  ink: 'light',
};

export const LOOK_KIND = 'gameable-look';
export const VIEW_ASK = 'gameable-view?';
export const VIEW_SAID = 'gameable-view';

const NAMED_VIEWS = ['portrait', 'half', 'body', 'room'];

const ONE_OF = {
  mic: ['round', 'pill', 'bar'],
  micAt: ['middle', 'left', 'right'],
  micTone: ['glass', 'mint', 'white', 'dark'],
  nameAt: ['none', 'top', 'bottom'],
  font: ['clean', 'serif', 'round'],
  ink: ['light', 'dark'],
} as const;

/** The longest line under the name. */
export const LINE_MAX = 80;

function oneOf<K extends keyof typeof ONE_OF>(
  key: K,
  value: unknown,
  fallback: PageLook[K],
): PageLook[K] {
  const list = ONE_OF[key] as readonly string[];
  return typeof value === 'string' && list.includes(value) ? (value as PageLook[K]) : fallback;
}

/**
 * A look from words (the address's, or a message's), over a base.
 *
 * @param words Each word's value, or nothing.
 * @param base The look the missing words keep.
 * @returns The look.
 */
export function lookOf(words: (key: string) => unknown, base: PageLook = PLAIN_LOOK): PageLook {
  const line = words('line');
  return {
    mic: oneOf('mic', words('mic'), base.mic),
    micAt: oneOf('micAt', words('micAt'), base.micAt),
    micTone: oneOf('micTone', words('micTone'), base.micTone),
    nameAt: oneOf('nameAt', words('nameAt'), base.nameAt),
    line:
      typeof line === 'string' ? line.replace(/\s+/g, ' ').trim().slice(0, LINE_MAX) : base.line,
    font: oneOf('font', words('font'), base.font),
    ink: oneOf('ink', words('ink'), base.ink),
  };
}

/**
 * The owner's own view from seven numbers (`pose=` on the address), within what the camera allows; else null.
 *
 * @param value The words, `yaw,elev,radius,fov,x,y,z`.
 * @returns The pose, or null.
 */
export function readPose(value: unknown): VisitPose | null {
  const n = (Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []).map(
    Number,
  );
  return poseFromNumbers(n);
}

/**
 * The owner's lens from words (`<computer>,<phone>` degrees, or two numbers), or null.
 *
 * @param value The words or the numbers.
 * @returns The lens, or null.
 */
export function readLensWords(value: unknown): VisitLens | null {
  const n = (Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []).map(
    Number,
  );
  if (!isVisitFov(n[0])) return null;
  return { fov: n[0], phone: isVisitFov(n[1]) ? n[1] : n[0] };
}

/** The pose as the game's status line takes it (`camera.ts` ownerLine); none: `pose:` alone. */
export const poseLine = (pose: VisitPose | null): string =>
  pose === null
    ? 'pose:'
    : `pose:${[pose.yaw, pose.elev, pose.radius, pose.fov, ...pose.target]
        .map((v) => Number(v.toFixed(4)))
        .join(',')}`;

/**
 * Put the look on the page: its words on the root (the stylesheet shapes the talk button by them) and the name block.
 *
 * @param look The look.
 * @param name The character's name.
 * @param root The page's root element (`<html>`).
 */
export function applyLook(
  look: PageLook,
  name: string,
  root: HTMLElement = document.documentElement,
): void {
  if (root.dataset.framed || look.mic !== 'round' || look.micAt !== 'middle') {
    root.dataset.mic = look.mic;
  } else {
    delete root.dataset.mic;
  }
  root.dataset.micAt = look.micAt;
  root.dataset.micTone = look.micTone;
  root.dataset.nameAt = look.nameAt;
  root.dataset.font = look.font;
  root.dataset.ink = look.ink;
  const page = document.querySelector<HTMLElement>('.page');
  const mic = page?.querySelector<HTMLElement>('.page-mic');
  if (mic) {
    let words = mic.querySelector<HTMLElement>('.words');
    if (!words) {
      words = document.createElement('span');
      words.className = 'words';
      words.setAttribute('aria-hidden', 'true');
      mic.append(words);
    }
    words.textContent = look.mic === 'bar' && name.trim() ? `Talk to ${name.trim()}` : 'Talk';
  }
  if (!page) return;
  let block = page.querySelector<HTMLElement>('.page-name');
  if (look.nameAt === 'none') {
    block?.remove();
    return;
  }
  if (!block) {
    block = document.createElement('div');
    block.className = 'page-name';
    block.innerHTML = '<b></b><span></span>';
    page.prepend(block);
  }
  block.querySelector('b')!.textContent = name;
  const lineEl = block.querySelector<HTMLElement>('span')!;
  lineEl.textContent = look.line;
  lineEl.hidden = !look.line;
}

/** What the frame around the page asked: a look, and a camera to move to. */
export interface LookAsked {
  look: PageLook;
  view: string | null;
  /** undefined: the camera's own; null: the owner's view taken away; a pose: go there */
  pose: VisitPose | null | undefined;
  /** the owner's lens, or null: unchanged */
  lens: VisitLens | null;
}

/**
 * A message from the frame around the page, read: a new look (over the one on the page), or nothing.
 *
 * @param data The message's data.
 * @param now The look on the page now.
 * @returns What it asks, or null for any other message.
 */
export function lookAsked(data: unknown, now: PageLook): LookAsked | null {
  const m = data as {
    kind?: unknown;
    look?: unknown;
    view?: unknown;
    pose?: unknown;
    lens?: unknown;
  } | null;
  if (!m || typeof m !== 'object' || m.kind !== LOOK_KIND) return null;
  const words =
    m.look !== null && typeof m.look === 'object' ? (m.look as Record<string, unknown>) : {};
  return {
    look: lookOf((k) => words[k], now),
    view: typeof m.view === 'string' && NAMED_VIEWS.includes(m.view) ? m.view : null,
    pose:
      m.pose === null ? null : m.pose === undefined ? undefined : (readPose(m.pose) ?? undefined),
    lens: readLensWords(m.lens),
  };
}

/** The game's orbit as its HUD says it: yaw, elev, radius, lens, and the aim. */
export type Orbit = [number, number, number, number, number, number, number];

/**
 * Watch the frame around the page for looks and camera asks. The camera goes to the game as its status lines:
 * `setup:` again for a named view (with the owner's view taken away first), `pose:` for the owner's own.
 *
 * @param o What the page gives it.
 * @returns A call that stops watching.
 */
export function watchLook(o: {
  name: string;
  look: PageLook;
  tell: (line: string) => void;
  setup: (view: string) => string;
  /** Ask the game for its orbit; the answer comes in its HUD (`orbit()`) a frame or two later. */
  askOrbit: (hand: boolean) => void;
  orbit: (hand: boolean) => Orbit | null;
  /** the owner's lens changed: the page says it to the game for its screen */
  setLens?: (lens: VisitLens) => void;
  parent?: Window;
}): () => void {
  const parent = o.parent ?? window.parent;
  let look = o.look;
  if (parent !== window) document.documentElement.dataset.framed = '1';
  applyLook(look, o.name);
  if (parent === window) return () => undefined;
  let stopped = false;
  let lastHand: Orbit | null = null;
  /** the game says its orbit in its HUD a frame or two after the ask: looked for over half a second, then said */
  const say = (hand: boolean): void => {
    const before = o.orbit(hand);
    o.askOrbit(hand);
    let tries = 0;
    const seen = (): void => {
      if (stopped) return;
      const now = o.orbit(hand);
      if (now && now !== before) {
        if (!hand) parent.postMessage({ kind: VIEW_SAID, pose: now }, '*');
        else if (now !== lastHand) {
          lastHand = now;
          parent.postMessage({ kind: VIEW_SAID, pose: now, hand: true }, '*');
        }
      } else if (tries++ <= 30) {
        setTimeout(seen, 16);
      } else if (!hand) {
        parent.postMessage({ kind: VIEW_SAID, pose: now }, '*');
      }
    };
    setTimeout(seen, 16);
  };
  const onMessage = (event: MessageEvent): void => {
    if (event.source !== parent) return;
    const data = event.data as { kind?: unknown } | null;
    if (data && typeof data === 'object' && data.kind === VIEW_ASK) return say(false);
    const asked = lookAsked(event.data, look);
    if (!asked) return;
    look = asked.look;
    applyLook(look, o.name);
    if (asked.lens) o.setLens?.(asked.lens);
    if (asked.view !== null) {
      o.tell(poseLine(null));
      o.tell(o.setup(asked.view));
    }
    if (asked.pose !== undefined) o.tell(poseLine(asked.pose));
  };
  // the visitor's own hand on the view: a drag (turn, or a move with the right button or two fingers) let go, or the
  // wheel come to rest; a press that did not move is not a turn (the talk button, a tap)
  let from: [number, number] | null = null;
  let moved = false;
  const down = (e: PointerEvent): void => {
    if ((e.target as Element | null)?.closest?.('button, input, a')) return;
    from = [e.clientX, e.clientY];
    moved = false;
  };
  const move = (e: PointerEvent): void => {
    if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 4) moved = true;
  };
  let handEnd = 0;
  const sayHandAfter = (delay: number): void => {
    clearTimeout(handEnd);
    handEnd = window.setTimeout(() => say(true), delay);
  };
  const up = (): void => {
    if (from && moved) sayHandAfter(120);
    from = null;
  };
  const wheel = (): void => sayHandAfter(300);
  window.addEventListener('message', onMessage);
  window.addEventListener('pointerdown', down, true);
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('wheel', wheel, { capture: true, passive: true });
  return () => {
    stopped = true;
    clearTimeout(handEnd);
    window.removeEventListener('message', onMessage);
    window.removeEventListener('pointerdown', down, true);
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('wheel', wheel, true);
  };
}
