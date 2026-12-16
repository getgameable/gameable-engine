/**
 * The test levers: the standard things that trade look for frames a second on a headset, each a button on the page
 * and on the in-headset panel, the setting in force on the card. Nothing moves on its own: the defaults stay as
 * they are until a person presses.
 *
 * - Detail: the character's level (512 / 256 / 128 points per side of the studio's atlas; a quarter and a
 *   sixteenth of the points). The page swaps the package (`hooks.detail`).
 * - Drawing: the share of each eye's drawing size (full / 80 % / 60 %), through the session's framebuffer scale,
 *   set when a session starts; changed inside a headset, the view leaves and re-enters by itself with the new
 *   size (viewport scaling mid-session garbled the picture on a Quest 2: never again).
 * - Foveation: the headset's fixed foveation (off / medium / high), the edges drawn coarser, live.
 * - Points: the share of each character's points drawn on the fallback skin (all / a quarter / a sixteenth), an
 *   evenly spread subset (`hooks.pointShare`): a thinning, not the studio's levels.
 * - Turning: how the right stick turns the viewer, smoothly while held (the default) or in 30-degree steps.
 */
import type { WebGPURenderer } from 'three/webgpu';

import type { PanelButton } from './panel.js';
import { pillButton } from './buttons.js';

/** The levers. */
export type LeverId = 'detail' | 'draw' | 'foveation' | 'points' | 'sort' | 'extra' | 'skin' | 'fill' | 'eyes' | 'turn' | 'pose' | 'budget' | 'shape';

/** What the page gives the levers that need it. */
export interface XrLeverHooks {
  /** The character detail levels: their names, the one in force, and how to swap. Absent: no detail lever. */
  readonly detail?: {
    /** The levels, lightest first; `'automatic'` last when the page runs the governor. */
    readonly levels: readonly string[];
    readonly current: () => string;
    readonly set: (level: string) => Promise<void> | void;
    /** Words for the card's settings line (with automatic: which level each character is at). Default: `current()`. */
    readonly card?: () => string;
  };
  /** Draw this share of the characters' points (1, 0.25, 0.0625). Absent: no points lever. */
  readonly pointShare?: (share: number) => void;
  /** When the characters' draw order is remade. Absent: no sorting lever. */
  readonly sortMode?: (mode: 'pose' | 'turn' | 'slow' | 'frozen') => void;
  /**
   * What the characters' runtimes report as IN FORCE (read from their own stats) where it differs from what the
   * levers asked: plain words for the card ("running speed-up off, asked 1"), or '' when all is as asked.
   */
  readonly inForceWords?: () => string;
  /**
   * How the fallback skin spends the chip's time: the presets' names (`SKIN_PRESET_NAMES` of `gameable/character`,
   * the first today's way) and how to apply one (`runtime.setSkinOptions(SKIN_PRESETS[name])`). Absent: no skin lever.
   */
  readonly skin?: {
    readonly presets: readonly string[];
    readonly set: (preset: string) => void;
    /** After a switch settled: is the character drawn with it (the pass ran, the options in force)? Default yes. */
    readonly check?: (preset: string) => boolean;
  };
  /**
   * The fill's presets (`FILL_PRESET_NAMES` of `gameable/character`: the square tighter, faint points dropped, a
   * smaller buffer per eye) and how to apply one. Shown as "Lighter drawing". Absent: no fill lever.
   */
  readonly fill?: {
    readonly presets: readonly string[];
    readonly set: (preset: string) => void;
    readonly check?: (preset: string) => boolean;
  };
  /**
   * How often every character's movement is re-posed: poses a second (0 = every frame), through
   * `runtime.setSkinOptions({ poseHz })` on each character. Shown as "Movement updates". Absent: no such lever.
   */
  readonly poseRate?: (hz: number) => void;
  /**
   * The scene's shared budget of points re-posed a frame (`setPoseBudgetPoints` of the character host; 0 = off).
   * Shown as "Shared budget". Absent: no such lever.
   */
  readonly poseBudget?: (points: number) => void;
  /** The real posing rate (the slowest character's `stats.posesPerSecond`), for the card; null when unknown. */
  readonly posesPerSecond?: () => number | null;
  /**
   * Is the smaller buffer (a fill preset's `drawScale` under 1) waiting rather than drawn, read from the runtimes'
   * own `stats.lowRes`? It steps aside while both eyes go in one pass. Default: guessed from the eyes lever.
   */
  readonly smallerBufferWaiting?: () => boolean;
  /**
   * How far or small characters are drawn: `'full'` (today's vertex stage for every point) or `'auto'` (the cheap
   * disc stage once a character stands under about 220 px tall on screen). Shown as "Far characters: full /
   * simple". Absent: no such lever.
   */
  readonly drawShape?: (mode: 'full' | 'auto') => void;
  /** Offer the drawing-size lever. Default true. */
  readonly draw?: boolean;
  /** Offer the foveation lever. Default true. */
  readonly foveation?: boolean;
  /** A lever of the page's own (the hall's Heroes 1 / 2 / 4): its name, its settings' words, the one in force, the move. */
  readonly extra?: {
    readonly name: string;
    readonly settings: readonly string[];
    readonly current: () => string;
    readonly set: (setting: string) => Promise<void> | void;
  };
  /** Which levers go on the in-headset panel (every lever stays on the flat page). Default: all of them. */
  readonly onPanel?: readonly LeverId[];
}

/** The levers' words. */
export const LEVER_WORDS = {
  draw: ['full', '80 %', '60 %'] as const,
  foveation: ['off', 'medium', 'high'] as const,
  points: ['all', 'a quarter', 'a sixteenth'] as const,
  sort: ['live', 'when turning', 'every 2 s', 'frozen'] as const,
  /** Both eyes drawn in two passes (today), or in one where the browser allows it (multiview; takes the next entry). Shown as "Both eyes at once: off / on". */
  eyes: ['two passes', 'one pass'] as const,
  /** The right stick turns smoothly (a calm rate, the default) or in 30-degree steps. */
  turn: ['smooth', 'steps'] as const,
  /** How often every character's movement is re-posed (every frame = the drawing rate). */
  pose: ['every frame', '45 a second', '30 a second'] as const,
  /** The scene's shared budget of points re-posed a frame. */
  budget: ['off', '120,000 points', '60,000 points'] as const,
  /** Far or small characters drawn in full, or the simple way (the disc stage under about 220 px on screen). */
  shape: ['full', 'simple'] as const,
};
const LEVER_ORDER = ['detail', 'extra', 'draw', 'foveation', 'points', 'sort', 'turn', 'skin', 'fill', 'pose', 'budget', 'shape', 'eyes'] as const;
/**
 * What the person reads for the skin's presets (the panel, the flat page, the card, the speed table): plain words.
 * The presets' own names stay the ids in the hooks, the log and `settings()`.
 */
export const SHOWN_WORDS: Record<string, string> = {
  'as is': 'off',
  'one pass': '1',
  'sorted stream': '2',
  'sorted stream, colour 1 band': '2, simpler colour',
  'one pass, colour 1 band': '1, simpler colour',
  'as is, colour 1 band': 'off, simpler colour',
  'as is, eager': 'off, variant',
};
/** The fill presets' shown words ("Lighter drawing: tighter"); the presets' names stay the ids and the log's names. */
export const FILL_SHOWN_WORDS: Record<string, string> = {
  off: 'off',
  'tighter 1.7': 'tighter',
  'tighter 1.5': 'tightest',
  'faint dropped': 'fewer points',
  'tighter 1.7, faint dropped': 'tighter + fewer',
  'smaller buffer 0.7': 'smaller 70 %',
  'smaller buffer 0.5': 'smaller 50 %',
  'smaller buffer 0.7, tighter 1.7': 'smaller 70 % + tighter',
  /** The cost model's preset for 72 frames a second with four heroes at 256: tightest + smaller 70 % + a 48 px cap. */
  'fill for 72': 'for 72',
};
/** The fill presets that draw into the smaller buffer (it steps aside while both eyes go in one pass). */
const SMALLER_BUFFER_PRESETS = ['smaller buffer 0.7', 'smaller buffer 0.5', 'smaller buffer 0.7, tighter 1.7', 'fill for 72'];
/** A preset the lever does not offer (the speed test's control only). */
const SKIN_NOT_ON_LEVER = ['as is, eager'];
/** The words shown for a lever's setting ("Speed-up: 2", "Both eyes at once: on"); other levers show their own. */
export function shownWord(id: LeverId, setting: string): string {
  if (id === 'eyes') return setting === 'one pass' ? 'on' : setting === 'two passes' ? 'off' : setting;
  if (id === 'skin') return SHOWN_WORDS[setting] ?? setting;
  if (id === 'fill') return FILL_SHOWN_WORDS[setting] ?? setting;
  return setting;
}
const SORT_MODES = ['pose', 'turn', 'slow', 'frozen'] as const;
const DRAW_SCALES = [1, 0.8, 0.6];
const FOVEATION_LEVELS = [0, 0.5, 1];
const POINT_SHARES = [1, 0.25, 0.0625];
const POSE_HZ = [0, 45, 30];
const BUDGET_POINTS = [0, 120_000, 60_000];

/** The levers, made once per module. */
export interface XrLevers {
  /** The settings asked, by lever (an empty string for a lever the page does not offer). */
  settings(): Record<LeverId, string>;
  /**
   * The settings IN FORCE: as `settings()`, except that inside a view the drawing size and the eyes' passes are
   * the ones the view was entered with (a change asked inside waits for the next entry). A speed row carries these.
   */
  settingsInForce(): Record<LeverId, string>;
  /** One line for the card: `512 · drawing 80 % · foveation off · points all`. */
  settingsLine(): string;
  /** Move a lever by its words; false when the lever or the setting is unknown. */
  set(id: LeverId, setting: string): Promise<boolean>;
  /** Cycle a lever to its next setting. */
  next(id: LeverId): Promise<void>;
  /** True while a headset view is on and this lever's choice waits for the next entry (drawing, eyes). */
  nextEntry(id: LeverId): boolean;
  /** A lever's words on a button now (`Detail: 256`), whichever way it was moved. */
  label(id: LeverId): string;
  /** The page's pill buttons, one per offered lever; `changed` runs after each press. */
  pageButtons(changed: () => void): HTMLButtonElement[];
  /** The in-headset panel's buttons, one per offered lever. */
  panelButtons(changed: () => void): PanelButton[];
  /** Each presenting frame, with the viewer pose (kept for the module's loop; nothing today). */
  eachFrame(pose: XRViewerPose): void;
  /** True while a lever's move is under way (a level loading, a view restarting): the safety net waits for it. */
  busy(): boolean;
  /** The framebuffer scale a session should start with. */
  framebufferScale(): number;
  /** A session started: apply the foveation and the framebuffer scale in force. */
  sessionStarted(): void;
  /** A session ended. */
  sessionEnded(): void;
}

/**
 * Make the levers.
 *
 * @param options The page's hooks, the renderer, and where to log a change.
 * @returns The levers.
 * @example
 * ```ts
 * import { createLevers } from 'gameable/xr';
 *
 * const levers = createLevers({ hooks: {}, renderer, log: () => undefined });
 * console.log(levers.settings().draw); // 'full'
 * ```
 */
export function createLevers(options: {
  hooks: XrLeverHooks;
  renderer: WebGPURenderer;
  log: (kind: string, data: Record<string, unknown>) => void;
  /** Where the levers start (a test order on a headset: the lightest first); the defaults when omitted. */
  initial?: Partial<Record<LeverId, string>>;
  /** Remember the person's choices for the tab under this key (`sessionStorage`); they win over `initial`. */
  rememberKey?: string;
  /** The eyes lever: ask for both eyes in one pass at the next entry (the module's own hook). Absent: no eyes lever. */
  multiview?: (onePass: boolean) => void;
  /** Points drawn now (the module counts them), for the skin guard: a switch that leaves none falls back. */
  pointsDrawn?: () => number;
  /** The turning lever: how the right stick turns (the module's own hook). Absent: no turning lever. */
  turnMode?: (mode: 'smooth' | 'steps') => void;
}): XrLevers {
  const { hooks, renderer } = options;
  const offered: Record<LeverId, boolean> = {
    detail: hooks.detail !== undefined && hooks.detail.levels.length > 1,
    draw: hooks.draw !== false,
    foveation: hooks.foveation !== false,
    points: hooks.pointShare !== undefined,
    sort: hooks.sortMode !== undefined,
    extra: hooks.extra !== undefined && hooks.extra.settings.length > 1,
    skin: hooks.skin !== undefined && hooks.skin.presets.filter((p) => !SKIN_NOT_ON_LEVER.includes(p)).length > 1,
    fill: hooks.fill !== undefined && hooks.fill.presets.length > 1,
    eyes: options.multiview !== undefined,
    turn: options.turnMode !== undefined,
    pose: hooks.poseRate !== undefined,
    budget: hooks.poseBudget !== undefined,
    shape: hooks.drawShape !== undefined,
  };
  let shape = 0;
  let pose = 0;
  let budget = 0;
  let turn = 0;
  let fill = 0;
  let draw = 0;
  let foveation = 0;
  let points = 0;
  let sort = 0;
  let skin = 0;
  let eyes = 0;
  let busy = false;
  let presenting = false;
  // What the session in force was entered with: the drawing size and the eyes' passes are read at a session's
  // start, so a change inside a headset applies from the next entry (a browser lets no page re-enter by itself).
  let drawInForce = 0;
  let eyesInForce = 0;
  const nextEntry = (id: LeverId): boolean =>
    presenting && ((id === 'draw' && draw !== drawInForce) || (id === 'eyes' && eyes !== eyesInForce));

  /** The remembered choices, or none. */
  const remembered = (): Partial<Record<LeverId, string>> => {
    if (!options.rememberKey) return {};
    try {
      const raw = sessionStorage.getItem(options.rememberKey);
      return raw ? (JSON.parse(raw) as Partial<Record<LeverId, string>>) : {};
    } catch {
      return {};
    }
  };
  const remember = (settings: Record<LeverId, string>): void => {
    if (!options.rememberKey) return;
    try {
      sessionStorage.setItem(options.rememberKey, JSON.stringify(settings));
    } catch {
      // a browser that blocks storage forgets
    }
  };

  const words = (id: LeverId): readonly string[] =>
    id === 'detail'
      ? (hooks.detail?.levels ?? [])
      : id === 'extra'
        ? (hooks.extra?.settings ?? [])
        : id === 'skin'
          ? (hooks.skin?.presets ?? []).filter((p) => !SKIN_NOT_ON_LEVER.includes(p))
          : id === 'fill'
            ? (hooks.fill?.presets ?? [])
            : LEVER_WORDS[id];
  const index = (id: LeverId): number => {
    if (id === 'detail') return Math.max(0, (hooks.detail?.levels ?? []).indexOf(hooks.detail?.current() ?? ''));
    if (id === 'extra') return Math.max(0, (hooks.extra?.settings ?? []).indexOf(hooks.extra?.current() ?? ''));
    if (id === 'draw') return draw;
    if (id === 'foveation') return foveation;
    if (id === 'sort') return sort;
    if (id === 'skin') return skin;
    if (id === 'fill') return fill;
    if (id === 'eyes') return eyes;
    if (id === 'turn') return turn;
    if (id === 'pose') return pose;
    if (id === 'budget') return budget;
    if (id === 'shape') return shape;
    return points;
  };
  const current = (id: LeverId): string => words(id)[index(id)] ?? '';
  const NAMES: Record<LeverId, string> = {
    detail: 'Detail',
    draw: 'Drawing',
    foveation: 'Foveation',
    points: 'Points',
    sort: 'Sorting',
    extra: hooks.extra?.name ?? 'Extra',
    skin: 'Speed-up',
    fill: 'Lighter drawing',
    eyes: 'Both eyes at once',
    turn: 'Turning',
    pose: 'Movement updates',
    budget: 'Shared budget',
    shape: 'Far characters',
  };
  /** The guard shared by the skin and the fill levers: a switch that leaves a blank character falls back to "off". */
  const guarded = async (id: 'skin' | 'fill', i: number, hook: NonNullable<XrLeverHooks['skin']>, preset: string): Promise<void> => {
    hook.set(preset);
    busy = true;
    try {
      await new Promise((resolve) => setTimeout(resolve, 900));
      const drawn = options.pointsDrawn?.() ?? -1;
      const took = hook.check?.(preset) ?? true;
      if (i !== 0 && (drawn === 0 || !took)) {
        options.log(`${id}-fallback`, { preset, shown: shownWord(id, preset), pointsDrawn: drawn, took, fellBackTo: hook.presets[0] });
        if (id === 'skin') skin = 0;
        else fill = 0;
        hook.set(hook.presets[0]);
      }
    } finally {
      busy = false;
    }
  };
  const label = (id: LeverId): string =>
    `${NAMES[id]}: ${shownWord(id, current(id))}${nextEntry(id) ? ' (from the next time you enter)' : ''}`;

  const apply = async (id: LeverId, i: number): Promise<void> => {
    if (id === 'detail') {
      const level = hooks.detail?.levels[i];
      if (level === undefined || hooks.detail === undefined) return;
      busy = true;
      try {
        await hooks.detail.set(level);
      } finally {
        busy = false;
      }
    } else if (id === 'extra') {
      if (hooks.extra === undefined) return;
      busy = true;
      try {
        await hooks.extra.set(hooks.extra.settings[i]);
      } finally {
        busy = false;
      }
    } else if (id === 'draw') {
      draw = i;
      // The framebuffer scale is read when a session starts: on the flat page it is set now; inside a headset the
      // choice waits for the next entry (the label says so). The view is never ended by a lever.
      if (!presenting) renderer.xr.setFramebufferScaleFactor(DRAW_SCALES[draw]);
    } else if (id === 'foveation') {
      foveation = i;
      renderer.xr.setFoveation(FOVEATION_LEVELS[foveation]);
    } else if (id === 'sort') {
      sort = i;
      hooks.sortMode?.(SORT_MODES[sort]);
    } else if (id === 'skin') {
      skin = i;
      const preset = hooks.skin?.presets[i];
      // The guard: a skin that leaves a blank character (no points drawn, or the page says the switch did not
      // take) falls back to the first preset (today's way), and the log says so.
      if (preset !== undefined && hooks.skin !== undefined) await guarded('skin', i, hooks.skin, preset);
    } else if (id === 'fill') {
      fill = i;
      const preset = hooks.fill?.presets[i];
      if (preset !== undefined && hooks.fill !== undefined) await guarded('fill', i, hooks.fill, preset);
    } else if (id === 'turn') {
      turn = i;
      options.turnMode?.(LEVER_WORDS.turn[turn]);
    } else if (id === 'pose') {
      pose = i;
      hooks.poseRate?.(POSE_HZ[pose]);
    } else if (id === 'budget') {
      budget = i;
      hooks.poseBudget?.(BUDGET_POINTS[budget]);
    } else if (id === 'shape') {
      shape = i;
      hooks.drawShape?.(shape === 1 ? 'auto' : 'full');
    } else if (id === 'eyes') {
      eyes = i;
      // Three reads the one-pass choice at a session's start: inside a headset the choice waits for the next entry.
      options.multiview?.(eyes === 1);
    } else {
      points = i;
      hooks.pointShare?.(POINT_SHARES[points]);
    }
    options.log('lever', { lever: id, setting: current(id), shown: label(id) });
    remember(levers.settings());
  };

  const levers: XrLevers = {
    settings() {
      return {
        detail: offered.detail ? current('detail') : '',
        extra: offered.extra ? current('extra') : '',
        draw: offered.draw ? current('draw') : '',
        foveation: offered.foveation ? current('foveation') : '',
        points: offered.points ? current('points') : '',
        sort: offered.sort ? current('sort') : '',
        skin: offered.skin ? current('skin') : '',
        fill: offered.fill ? current('fill') : '',
        eyes: offered.eyes ? current('eyes') : '',
        turn: offered.turn ? current('turn') : '',
        pose: offered.pose ? current('pose') : '',
        budget: offered.budget ? current('budget') : '',
        shape: offered.shape ? current('shape') : '',
      };
    },
    settingsInForce() {
      const asked = levers.settings();
      if (!presenting) return asked;
      return {
        ...asked,
        draw: offered.draw ? (LEVER_WORDS.draw[drawInForce] ?? asked.draw) : '',
        eyes: offered.eyes ? (LEVER_WORDS.eyes[eyesInForce] ?? asked.eyes) : '',
      };
    },
    settingsLine() {
      const parts: string[] = [];
      if (offered.detail) parts.push(hooks.detail?.card?.() ?? current('detail'));
      if (offered.extra) parts.push(`${(hooks.extra?.name ?? 'extra').toLowerCase()} ${current('extra')}`);
      if (offered.draw) parts.push(`drawing ${current('draw')}${nextEntry('draw') ? ' (next entry)' : ''}`);
      if (offered.foveation) parts.push(`foveation ${current('foveation')}`);
      if (offered.points) parts.push(`points ${current('points')}`);
      if (offered.sort) parts.push(`sorting ${current('sort')}`);
      if (offered.turn && turn !== 0) parts.push(`turning ${current('turn')}`);
      if (offered.skin) parts.push(`speed-up ${shownWord('skin', current('skin'))}`);
      if (offered.fill && fill !== 0) parts.push(`lighter drawing ${shownWord('fill', current('fill'))}`);
      // The movement's real rate goes on the card whenever the page measures it; the levers' words when they are
      // not the default.
      if (offered.pose || offered.budget) {
        const measured = hooks.posesPerSecond?.() ?? null;
        const asked = offered.pose && pose !== 0 ? `${current('pose')}, ` : '';
        if (measured !== null) parts.push(`movement updates ${asked}measured ${String(Math.round(measured))} a second`);
        else if (asked.length > 0) parts.push(`movement updates ${current('pose')}`);
        if (offered.budget && budget !== 0) parts.push(`shared budget ${current('budget')}`);
      }
      if (offered.eyes) parts.push(`both eyes at once ${shownWord('eyes', current('eyes'))}${nextEntry('eyes') ? ' (next entry)' : ''}`);
      if (offered.shape && shape !== 0) parts.push(`far characters ${current('shape')}`);
      // The smaller buffer cannot be drawn while both eyes go in one pass: said, never silent; "for 72" then runs
      // as its other two parts. The truth is the runtimes' own (`smallerBufferWaiting`); the eyes lever is the guess.
      const bufferWaits = hooks.smallerBufferWaiting ? hooks.smallerBufferWaiting() : eyes === 1;
      if (offered.fill && bufferWaits && SMALLER_BUFFER_PRESETS.includes(current('fill')))
        parts.push(current('fill') === 'fill for 72' ? 'for 72 runs as tightest + the 48 px cap: the smaller buffer waits while both eyes at once is on' : 'the smaller buffer waits while both eyes at once is on');
      // What the runtime really runs, when it is not what was asked: said on the card, never silent.
      const running = hooks.inForceWords?.() ?? '';
      if (running.length > 0) parts.push(running);
      return parts.join(' · ');
    },
    async set(id, setting) {
      if (!offered[id] || busy) return false;
      const list = words(id);
      const i = list.indexOf(setting) >= 0 ? list.indexOf(setting) : list.findIndex((w) => shownWord(id, w) === setting);
      if (i < 0) return false;
      await apply(id, i);
      return true;
    },
    async next(id) {
      if (!offered[id] || busy) return;
      const list = words(id);
      await apply(id, (index(id) + 1) % list.length);
    },
    label(id) {
      return label(id);
    },
    pageButtons(changed) {
      const out: HTMLButtonElement[] = [];
      for (const id of LEVER_ORDER) {
        if (!offered[id]) continue;
        const button = pillButton(label(id));
        button.dataset.lever = id;
        button.dataset.label = label(id);
        button.addEventListener('click', () => {
          void levers.next(id).then(() => {
            button.dataset.label = label(id);
            button.textContent = label(id);
            changed();
          });
        });
        out.push(button);
      }
      return out;
    },
    panelButtons(changed) {
      const out: PanelButton[] = [];
      for (const id of LEVER_ORDER) {
        if (!offered[id]) continue;
        if (hooks.onPanel !== undefined && !hooks.onPanel.includes(id)) continue;
        out.push({
          id: `lever-${id}`,
          label: () => label(id),
          disabled: () => busy,
          onPress: () => {
            void levers.next(id).then(changed);
          },
        });
      }
      return out;
    },
    eachFrame() {
      // nothing per frame: the drawing size is the session's, set at its start
    },
    sessionStarted() {
      presenting = true;
      drawInForce = draw;
      eyesInForce = eyes;
      renderer.xr.setFoveation(FOVEATION_LEVELS[foveation]);
    },
    nextEntry(id) {
      return nextEntry(id);
    },
    sessionEnded() {
      presenting = false;
    },
    /** The framebuffer scale a session should start with (the drawing lever). */
    busy() {
      return busy;
    },
    framebufferScale() {
      return DRAW_SCALES[draw];
    },
  };
  // The starting settings: the tab's memory, else what the page asked for; applied through the hooks now (the
  // detail lever is the page's own to start: it loads the package).
  const start = { ...options.initial, ...remembered() };
  for (const id of ['draw', 'foveation', 'points', 'sort', 'skin', 'fill', 'eyes', 'turn', 'pose', 'budget', 'shape'] as const) {
    // the drawing lever's remembered share is applied by `framebufferScale()` at the session's start
    const wanted = start[id];
    if (!offered[id] || wanted === undefined) continue;
    const i = words(id).indexOf(wanted);
    if (i < 0) continue;
    if (id === 'draw') {
      draw = i;
      renderer.xr.setFramebufferScaleFactor(DRAW_SCALES[draw]);
    } else if (id === 'foveation') foveation = i;
    else if (id === 'points') {
      points = i;
      hooks.pointShare?.(POINT_SHARES[points]);
    } else if (id === 'skin') {
      skin = i;
      hooks.skin?.set(wanted);
    } else if (id === 'fill') {
      fill = i;
      hooks.fill?.set(wanted);
    } else if (id === 'eyes') {
      eyes = i;
      options.multiview?.(eyes === 1);
    } else if (id === 'turn') {
      turn = i;
      options.turnMode?.(LEVER_WORDS.turn[turn]);
    } else if (id === 'pose') {
      pose = i;
      hooks.poseRate?.(POSE_HZ[pose]);
    } else if (id === 'budget') {
      budget = i;
      hooks.poseBudget?.(BUDGET_POINTS[budget]);
    } else if (id === 'shape') {
      shape = i;
      hooks.drawShape?.(shape === 1 ? 'auto' : 'full');
    } else {
      sort = i;
      hooks.sortMode?.(SORT_MODES[sort]);
    }
  }
  return levers;
}
