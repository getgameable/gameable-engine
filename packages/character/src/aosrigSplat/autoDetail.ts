import type { Quality } from '@gameable/core';
/**
 * Automatic detail: which of a character's levels (the studio's 128 / 256 / 512) to show, per character, by its
 * size on screen and the frame budget, with no flicker.
 *
 * The rules (written for the Quest 2, where Tala's 128 level held 90 frames a second, 256 about 50 and
 * 512 ten):
 * - By size: a character gets the level its height on screen asks for (`levelForScreenHeight`: a figure under
 *   `sizeThresholdsPx[level]` pixels tall never needs that level), with a band either side so a figure at the
 *   threshold does not flicker. Smaller or farther is lighter at once (after the minimum interval).
 * - By the budget: when the frames stay under `slowShare` of the target for `slowSeconds`, the heaviest character
 *   (most points on screen) steps down one level; when they stay at `headroomShare` of the target for
 *   `headroomSeconds`, the nearest character (tallest on screen) steps up one level, never past what its size asks.
 * - By a scene budget in points (`budgetPoints`, the Quest 3 holds about 85k to 100k at 72 frames a second): the
 *   looked-at or nearest character gets the heaviest level the budget leaves after the others' lightest, the next in
 *   rank the next, and so on; a holder keeps its heavier level unless a challenger beats it by a margin. With a
 *   target the budget itself moves with the frames (down 15 % after a slow spell, up 10 % with headroom).
 * - Never flicker: at least `minSecondsBetween` between any two changes, one change in flight at a time, the old
 *   level stays until the page says the new one draws (`swap` resolves then; the page spawns the new level first
 *   and removes the old one after), and a level that was just stepped down for the budget is not stepped up again
 *   for `holdDownSeconds`.
 *
 * Pure logic, no browser: a page (or the character bridge) gives each character's levels, its height on screen and
 * a `swap`, and calls `frame(fps, dt)` once a frame. Every change goes to `log`.
 */

/** A character the governor looks after. */
export interface AutoDetailCharacter {
  /** Its name in the log. */
  readonly id: string;
  /** Its levels, lightest first (`['128', '256', '512']`); the ones it has. */
  readonly levels: readonly string[];
  /** The level shown now. */
  current(): string;
  /** Points at a level (the package's `splatCount`), to pick the heaviest character to step down. */
  points(level: string): number;
  /** Its height on screen this frame, pixels (0 when out of view). */
  screenHeightPx(): number;
  /** The angle between the view's direction and the character, degrees (0 = looked straight at). Optional. */
  viewAngleDeg?(): number;
  /**
   * The game's own order under the scene budget, 0 first (a fight: the player, then the opponent, then the
   * rest), before any size or view: a lower rank gets the heavier level the budget leaves. Optional: without
   * it the looked-at or nearest character comes first.
   */
  rank?(): number;
  /** Show this level; resolves when the new level draws (the old one is removed by the page after). */
  swap(level: string): Promise<void>;
}

/** What {@link planLevels} reads of a character: the part of {@link AutoDetailCharacter} the plan needs. */
export interface LevelPlanCharacter {
  readonly id: string;
  /** Its levels, lightest first. */
  readonly levels: readonly string[];
  points(level: string): number;
  /** The game's own order, 0 first; optional. */
  rank?(): number;
  /** Its size on screen and its angle off the view, for the order within a rank; optional (then all equal). */
  screenHeightPx?(): number;
  viewAngleDeg?(): number;
  /** The level shown now (a holder keeps its heavier level unless beaten by the margin); optional. */
  current?(): string;
}

/**
 * The level each character should show under a scene budget in points: by rank (the game's own order first, then
 * the looked-at or nearest), the heaviest level the budget leaves after every other character's lightest; a holder
 * of a heavier level keeps its place in the rank unless a challenger beats it by `holderMargin`. With no `current`
 * this is the plan a fight starts on: every character at its heaviest level when they all fit the budget, else the
 * first in rank at the heaviest and the rest a step down, never over the budget.
 *
 * @param characters The characters, with their levels and points.
 * @param budgetPoints The budget, points posed a frame (252,000 on a phone or a headset).
 * @param options `wanted(c)`: the heaviest level a character's size asks for (default its heaviest); `holderMargin`
 *   (default 0.2).
 * @returns Each character's level, by id.
 *
 * @example
 * ```ts
 * import { planLevels } from 'gameable/character';
 *
 * const plan = planLevels(
 *   [
 *     { id: 'rex', levels: ['128', '256'], points: (l) => (l === '128' ? 30_561 : 119_333), rank: () => 0 },
 *     { id: 'elio', levels: ['128', '256'], points: (l) => (l === '128' ? 30_007 : 117_210), rank: () => 1 },
 *     { id: 'desmond', levels: ['128', '256'], points: (l) => (l === '128' ? 26_683 : 103_851), rank: () => 2 },
 *   ],
 *   252_000,
 * );
 * console.log([...plan.values()]); // ['256', '128', '128']: after the first at 256, the others do not fit at 256
 * ```
 */
export function planLevels(
  characters: readonly LevelPlanCharacter[],
  budgetPoints: number,
  options: { wanted?: (c: LevelPlanCharacter) => string; holderMargin?: number } = {},
): Map<string, string> {
  const holderMargin = options.holderMargin ?? 0.2;
  const wanted =
    options.wanted ?? ((c: LevelPlanCharacter): string => c.levels[c.levels.length - 1]);
  const size = (c: LevelPlanCharacter): number => {
    const angle = c.viewAngleDeg?.() ?? 0;
    return (c.screenHeightPx?.() ?? 1) / (1 + Math.max(0, angle) / 30);
  };
  const ranked = [...characters]
    .map((c) => {
      const holding = c.current !== undefined && c.levels.indexOf(c.current()) > 0;
      return { c, order: c.rank?.() ?? Infinity, r: size(c) * (holding ? 1 + holderMargin : 1) };
    })
    .sort((x, y) => x.order - y.order || y.r - x.r)
    .map((x) => x.c);
  const plan = new Map<string, string>();
  let reserved = 0;
  for (const c of characters) reserved += c.points(c.levels[0]);
  for (const c of ranked) {
    const lightest = c.points(c.levels[0]);
    let chosen = c.levels[0];
    for (let i = c.levels.indexOf(wanted(c)); i > 0; i--) {
      const level = c.levels[i];
      if (reserved - lightest + c.points(level) <= budgetPoints) {
        chosen = level;
        break;
      }
    }
    reserved += c.points(chosen) - lightest;
    plan.set(c.id, chosen);
  }
  return plan;
}

/** The governor's numbers. */
export interface AutoDetailOptions {
  /** Engine rendering quality, scoped to this governor. */
  readonly quality?: Quality;
  /** Frames a second to hold (the headset's rate). Default 72. */
  readonly targetFps?: number;
  /** Under this share of the target for `slowSeconds`: step the heaviest character down. Default 0.9 for 2 s. */
  readonly slowShare?: number;
  readonly slowSeconds?: number;
  /** At or over this share of the target for `headroomSeconds`: step the nearest character up. Default 0.97 for 5 s. */
  readonly headroomShare?: number;
  readonly headroomSeconds?: number;
  /** The least time between two changes, seconds. Default 4. */
  readonly minSecondsBetween?: number;
  /** After a step down for the budget, no step up of that character for this long, seconds. Default 12. */
  readonly holdDownSeconds?: number;
  /** A level is worth showing when the figure is at least this tall on screen, pixels. Default 256 at 350 px, 512 at 800 px. */
  readonly sizeThresholdsPx?: Readonly<Record<string, number>>;
  /** The band either side of a size threshold, a share of it. Default 0.15. */
  readonly sizeBand?: number;
  /** Where every change goes (and every refusal, for the log). */
  readonly log?: (event: AutoDetailEvent) => void;
  /** The clock, seconds. Default `performance.now() / 1000`. */
  readonly now?: () => number;
  /**
   * The scene budget, points over every character; 0 (the default) means none (the rules above alone). The page's
   * one knob: a fixed `budgetPoints`, or `budgetPoints` as a start with `targetFps`, and it moves with the frames.
   */
  readonly budgetPoints?: number;
  /** The budget's ceiling when it adapts. Default 4 x the start. */
  readonly maxBudgetPoints?: number;
  /** Let the budget move with the frames (needs `budgetPoints` > 0). Default true when `targetFps` is given. */
  readonly adaptBudget?: boolean;
  /** A holder keeps its heavier level unless a challenger's rank beats it by this share. Default 0.2. */
  readonly holderMargin?: number;
  /**
   * Under the scene budget, how long (seconds) the plan must ask the same of a character before it changes: a gaze
   * sweeping across the heroes asks a different thing every few hundred milliseconds and moves nothing; a gaze that
   * rests moves the heavier level after this long. Default 1.5.
   */
  readonly dwellSeconds?: number;
  /**
   * How long (seconds) after one of the governor's own swaps the frames are not counted as slow or roomy: a level's
   * load stalls the frames, and counting the stall as "slow" made the budget undo its own lift. The frames are not
   * counted while the swap is in flight either. Default 1.
   */
  readonly settleSeconds?: number;
  /**
   * Derive the scene budget from the characters' own level sizes whenever one is added: every character at its
   * lightest level plus one step up for the largest step among them, and 2 % room (four heroes at 21.4k / 63k give
   * about 130k); `budgetPoints` is then the fallback until a character is known. The scene defaults set it.
   */
  readonly deriveBudget?: boolean;
}

/** What the governor reports. */
export interface AutoDetailEvent {
  readonly kind: 'step-down' | 'step-up' | 'size' | 'failed' | 'budget-down' | 'budget-up';
  readonly id: string;
  readonly from: string;
  readonly to: string;
  /** Why: the frames a second (budget steps) or the height on screen (size steps). */
  readonly fps: number;
  readonly screenHeightPx: number;
  readonly at: number;
}

/** The governor. */
export interface AutoDetail {
  add(character: AutoDetailCharacter): void;
  remove(id: string): void;
  /** Once a frame: the frames a second now and the frame's length in seconds. */
  frame(fps: number, dt: number): void;
  setTargetFps(fps: number): void;
  /** What it knows: per character the level, the wanted-by-size level, whether a swap is in flight. */
  state(): {
    id: string;
    current: string;
    wantedBySize: string;
    swapping: boolean;
    screenHeightPx: number;
  }[];
  /** The scene budget in force, points (0 = none), and the points the levels shown add up to. */
  budget(): { points: number; shown: number };
  /** Set the scene budget, points (0 = none). */
  setBudgetPoints(points: number): void;
  /** No more changes. */
  dispose(): void;
}

const DEFAULT_THRESHOLDS: Readonly<Record<string, number>> = { '256': 350, '512': 800 };

/**
 * The level a figure's height on screen asks for: the heaviest level whose threshold it clears. A level without a
 * threshold (the lightest) is always allowed. With `current` and a band, the answer sticks near a threshold.
 *
 * @param px The figure's height on screen, pixels.
 * @param levels The character's levels, lightest first.
 * @param thresholds Pixels a level needs.
 * @param current The level shown now, for the band (optional).
 * @param band The band either side of a threshold, a share of it.
 * @returns The level.
 * @example
 * ```ts
 * levelForScreenHeight(900, ['128', '256', '512']); // '512'
 * ```
 */
export function levelForScreenHeight(
  px: number,
  levels: readonly string[],
  thresholds: Readonly<Record<string, number>> = DEFAULT_THRESHOLDS,
  current?: string,
  band = 0.15,
): string {
  let wanted = levels[0];
  const currentIndex = current === undefined ? -1 : levels.indexOf(current);
  for (let i = 1; i < levels.length; i++) {
    const level = levels[i];
    const threshold = (thresholds as Readonly<Record<string, number | undefined>>)[level];
    if (threshold === undefined) {
      wanted = level;
      continue;
    }
    // the band: a level kept needs less than a level gained
    const needed = currentIndex >= i ? threshold * (1 - band) : threshold * (1 + band);
    if (px >= needed) wanted = level;
    else break;
  }
  return wanted;
}

/**
 * A figure's height on screen, pixels, from its height in metres, its distance to the eye and the eye's own numbers.
 *
 * @param heightM The figure's height, metres.
 * @param distanceM Its distance from the eye, metres.
 * @param viewportHeightPx The eye's picture height, pixels.
 * @param verticalFovDeg The eye's vertical field of view, degrees.
 * @returns Pixels (0 at or behind the eye).
 * @example
 * ```ts
 * screenHeightPx(1.7, 1.5, 1346, 98); // about 660
 * ```
 */
export function screenHeightPx(
  heightM: number,
  distanceM: number,
  viewportHeightPx: number,
  verticalFovDeg: number,
): number {
  if (!(distanceM > 0)) return 0;
  const focal = viewportHeightPx / 2 / Math.tan((verticalFovDeg * Math.PI) / 360);
  return (heightM * focal) / distanceM;
}

/**
 * Make the governor.
 *
 * @param options The numbers.
 * @returns The governor.
 * @example
 * ```ts
 * const detail = createAutoDetail({ targetFps: 72, budgetPoints: 125_000, log: (e) => console.log(e) });
 * detail.add({ id: 'tala', levels: ['128', '256', '512'], current: () => level, points, screenHeightPx, swap });
 * engine.events.on('engine:frame', ({ dt }) => detail.frame(fps, dt));
 * ```
 */
export function createAutoDetail(options: AutoDetailOptions = {}): AutoDetail {
  let target = options.targetFps ?? 72;
  const slowShare = options.slowShare ?? 0.9;
  const slowSeconds = options.slowSeconds ?? 2;
  const headroomShare = options.headroomShare ?? 0.97;
  const headroomSeconds = options.headroomSeconds ?? 5;
  const minBetween = options.minSecondsBetween ?? 4;
  const holdDown = options.holdDownSeconds ?? 12;
  const thresholds = options.sizeThresholdsPx ?? DEFAULT_THRESHOLDS;
  const band = options.sizeBand ?? 0.15;
  const now = options.now ?? ((): number => performance.now() / 1000);
  const log = options.log ?? ((): void => undefined);
  let budgetPoints = Math.max(
    0,
    options.budgetPoints ?? (options.quality ? SCENE_DETAIL_DEFAULTS.maxBudgetPoints : 0),
  );
  const baseMaxBudget = options.maxBudgetPoints ?? (options.quality ? 260_000 : budgetPoints * 4);
  let maxBudget = baseMaxBudget;
  const applyQuality = (): void => {
    maxBudget = options.quality
      ? Math.min(
          baseMaxBudget,
          SCENE_DETAIL_DEFAULTS.maxBudgetPoints * options.quality.characterBudgetScale,
        )
      : baseMaxBudget;
    budgetPoints = Math.min(budgetPoints, maxBudget);
  };
  const unsubscribeQuality = options.quality?.subscribe(applyQuality);
  applyQuality();
  /** The budget the characters' own levels ask: all at the lightest, the largest step up once, and 2 % room. */
  const derivedBudget = (): number => {
    let sum = 0;
    let step = 0;
    for (const c of characters.values()) {
      const light = c.points(c.levels[0]);
      sum += light;
      if (c.levels.length > 1) step = Math.max(step, c.points(c.levels[1]) - light);
    }
    return Math.round((sum + step) * 1.02);
  };
  const adapt = options.adaptBudget ?? options.targetFps !== undefined;
  const holderMargin = options.holderMargin ?? 0.2;
  const dwell = options.dwellSeconds ?? 1.5;
  const settle = options.settleSeconds ?? 1;
  const deriveBudget = options.deriveBudget ?? false;
  /** When the last swap of the governor's own ended (its stall is not the frames' fault). */
  let swapEndedAt = -Infinity;
  /** Since when the plan has asked each character's current wish (the dwell clock). */
  const wishSince = new Map<string, { level: string; since: number }>();
  let lastBudgetMoveAt = -Infinity;
  const characters = new Map<string, AutoDetailCharacter>();
  const heldDownUntil = new Map<string, number>();
  let slowFor = 0;
  let headroomFor = 0;
  let lastChangeAt = -Infinity;
  let swapping: string | null = null;
  let disposed = false;

  const change = (
    c: AutoDetailCharacter,
    to: string,
    kind: AutoDetailEvent['kind'],
    fps: number,
  ): void => {
    const from = c.current();
    if (from === to || swapping !== null) return;
    swapping = c.id;
    lastChangeAt = now();
    slowFor = 0;
    headroomFor = 0;
    const event = {
      kind,
      id: c.id,
      from,
      to,
      fps: Math.round(fps * 10) / 10,
      screenHeightPx: Math.round(c.screenHeightPx()),
      at: lastChangeAt,
    };
    if (kind === 'step-down') heldDownUntil.set(c.id, lastChangeAt + holdDown);
    c.swap(to).then(
      () => {
        if (swapping === c.id) swapping = null;
        swapEndedAt = now();
        slowFor = 0;
        headroomFor = 0;
        log(event);
      },
      () => {
        if (swapping === c.id) swapping = null;
        swapEndedAt = now();
        slowFor = 0;
        headroomFor = 0;
        log({ ...event, kind: 'failed' });
      },
    );
  };

  const wantedBySize = (c: AutoDetailCharacter): string =>
    levelForScreenHeight(c.screenHeightPx(), c.levels, thresholds, c.current(), band);
  const lighter = (c: AutoDetailCharacter): string | null => {
    const i = c.levels.indexOf(c.current());
    return i > 0 ? c.levels[i - 1] : null;
  };
  const heavier = (c: AutoDetailCharacter): string | null => {
    const i = c.levels.indexOf(c.current());
    return i >= 0 && i < c.levels.length - 1 ? c.levels[i + 1] : null;
  };
  /** A character's rank for the scene budget: its height on screen, the looked-at ones first. */
  const rank = (c: AutoDetailCharacter): number => {
    const angle = c.viewAngleDeg?.() ?? 0;
    return c.screenHeightPx() / (1 + Math.max(0, angle) / 30);
  };
  const shownPoints = (): number => {
    let sum = 0;
    for (const c of characters.values()) sum += c.points(c.current());
    return sum;
  };
  const lightestSum = (): number => {
    let sum = 0;
    for (const c of characters.values()) sum += c.points(c.levels[0]);
    return sum;
  };
  /**
   * The level each character should show under the scene budget: by rank (the game's own order first, then
   * size and view), the heaviest level its size allows that the budget leaves after the others' lightest; a
   * holder of a heavier level keeps its place in the rank unless a challenger beats it by the margin
   * ({@link planLevels}).
   */
  const budgetPlan = (): Map<string, string> =>
    planLevels([...characters.values()], budgetPoints, {
      wanted: (c) => wantedBySize(c as AutoDetailCharacter),
      holderMargin,
    });
  const budgetEvent = (
    kind: 'budget-down' | 'budget-up',
    to: number,
    fps: number,
    t: number,
  ): void => {
    log({
      kind,
      id: 'scene',
      from: String(budgetPoints),
      to: String(to),
      fps: Math.round(fps * 10) / 10,
      screenHeightPx: 0,
      at: t,
    });
    budgetPoints = to;
    lastBudgetMoveAt = t;
  };

  return {
    add(c) {
      characters.set(c.id, c);
      if (deriveBudget && c.levels.length > 1) {
        // the characters' own ask replaces the fallback; once the frames have moved the budget it only raises it
        const derived = derivedBudget();
        budgetPoints = lastBudgetMoveAt === -Infinity ? derived : Math.max(budgetPoints, derived);
        if (options.maxBudgetPoints === undefined && options.quality === undefined)
          maxBudget = Math.max(maxBudget, budgetPoints * 4);
        budgetPoints = Math.min(budgetPoints, maxBudget);
      }
    },
    remove(id) {
      characters.delete(id);
      heldDownUntil.delete(id);
      wishSince.delete(id);
      if (swapping === id) swapping = null;
    },
    frame(fps, dt) {
      if (disposed || characters.size === 0) return;
      const t = now();
      // The frames are the scene's only while no swap of the governor's own is in flight or just ended: a level's
      // load stalls them, and a stall counted as slow would make the budget undo its own lift (in a
      // trace: a step up, the budget down 15 % three seconds later, the step back down, at a steady 60 against a 40).
      const settling = swapping !== null || t - swapEndedAt < settle;
      if (settling) {
        slowFor = 0;
        headroomFor = 0;
      } else if (fps < target * slowShare) {
        slowFor += dt;
        headroomFor = 0;
      } else if (fps >= target * headroomShare) {
        headroomFor += dt;
        slowFor = 0;
      } else {
        slowFor = 0;
        headroomFor = 0;
      }
      // the scene budget moving with the frames: never down while the rate is at or above the target
      if (budgetPoints > 0 && adapt && !settling && t - lastBudgetMoveAt >= minBetween) {
        if (slowFor >= slowSeconds && fps < target && budgetPoints > lightestSum()) {
          budgetEvent(
            'budget-down',
            Math.max(lightestSum(), Math.round(budgetPoints * 0.85)),
            fps,
            t,
          );
          slowFor = 0;
        } else if (headroomFor >= headroomSeconds && budgetPoints < maxBudget) {
          budgetEvent('budget-up', Math.min(maxBudget, Math.round(budgetPoints * 1.1)), fps, t);
          headroomFor = 0;
        }
      }
      const all = [...characters.values()];
      // the dwell clock runs every frame, even while a swap is in flight or the interval holds
      const plan = budgetPoints > 0 ? budgetPlan() : null;
      if (plan !== null)
        for (const c of all) {
          const want = plan.get(c.id) ?? c.levels[0];
          const held = wishSince.get(c.id);
          if (held === undefined || held.level !== want)
            wishSince.set(c.id, { level: want, since: t });
        }
      if (swapping !== null || t - lastChangeAt < minBetween) return;
      if (plan !== null) {
        // the plan under the budget: the worst mismatch that has been asked for the whole dwell moves, a step down
        // before a step up
        let down: AutoDetailCharacter | null = null;
        let up: AutoDetailCharacter | null = null;
        let upRank = -1;
        for (const c of all) {
          const want = plan.get(c.id) ?? c.levels[0];
          const since = wishSince.get(c.id)?.since ?? t;
          if (t - since < dwell) continue;
          const delta = c.levels.indexOf(want) - c.levels.indexOf(c.current());
          if (delta < 0 && down === null) down = c;
          if (delta > 0 && rank(c) > upRank) {
            upRank = rank(c);
            up = c;
          }
        }
        // a step down only for a step up that has dwelt too, or when the scene is over its budget: a holder never
        // loses its level to a gaze that merely passed by
        if (down !== null && (up !== null || shownPoints() > budgetPoints))
          change(down, plan.get(down.id) ?? down.levels[0], 'step-down', fps);
        else if (up !== null)
          change(up, up.levels[up.levels.indexOf(up.current()) + 1], 'step-up', fps);
        return;
      }
      // by size first: a figure that shrank is lighter at once
      for (const c of all) {
        const wanted = wantedBySize(c);
        if (c.levels.indexOf(wanted) < c.levels.indexOf(c.current())) {
          change(c, wanted, 'size', fps);
          return;
        }
      }
      if (slowFor >= slowSeconds) {
        // the heaviest on screen steps down
        let pick: { c: AutoDetailCharacter; to: string } | null = null;
        let most = -1;
        for (const c of all) {
          const to = lighter(c);
          if (to === null || c.screenHeightPx() <= 0) continue;
          const p = c.points(c.current());
          if (p > most) {
            most = p;
            pick = { c, to };
          }
        }
        if (pick !== null) change(pick.c, pick.to, 'step-down', fps);
        return;
      }
      if (headroomFor >= headroomSeconds) {
        // the nearest steps up, within what its size asks and not just after a step down
        let pick: { c: AutoDetailCharacter; to: string } | null = null;
        let tallest = 0;
        for (const c of all) {
          const up = heavier(c);
          if (up === null) continue;
          if (c.levels.indexOf(up) > c.levels.indexOf(wantedBySize(c))) continue;
          if ((heldDownUntil.get(c.id) ?? -Infinity) > t) continue;
          const h = c.screenHeightPx();
          if (h > tallest) {
            tallest = h;
            pick = { c, to: up };
          }
        }
        // nobody eligible: the headroom keeps counting, so the first one to become eligible steps up at once
        if (pick !== null) change(pick.c, pick.to, 'step-up', fps);
      }
    },
    setTargetFps(fps) {
      if (fps > 0) target = fps;
    },
    state() {
      return [...characters.values()].map((c) => ({
        id: c.id,
        current: c.current(),
        wantedBySize: wantedBySize(c),
        swapping: swapping === c.id,
        screenHeightPx: Math.round(c.screenHeightPx()),
      }));
    },
    budget() {
      return { points: budgetPoints, shown: shownPoints() };
    },
    setBudgetPoints(points) {
      budgetPoints = Math.min(maxBudget, Math.max(0, points));
    },
    dispose() {
      disposed = true;
      unsubscribeQuality?.();
      characters.clear();
    },
  };
}

/** The scene budget's defaults for a page with several characters (`createSceneDetail`). */
export const SCENE_DETAIL_DEFAULTS = {
  /**
   * The fallback until the characters are known: `deriveBudget` then takes every character at its lightest level
   * plus the largest single step up, with 2 % room (four heroes at 21.4k / 63k: about 130k; 125k could never lift
   * one of them).
   */
  budgetPoints: 130_000,
  deriveBudget: true,
  maxBudgetPoints: 260_000,
  targetFps: 72,
  holderMargin: 0.2,
  dwellSeconds: 1.5,
  settleSeconds: 1,
  minSecondsBetween: 2,
} as const;

/**
 * The detail governor for a page with several characters, the scene budget as its default path: the looked-at or
 * nearest hero heavier, the others lighter, within a budget in points that moves with the frames; the heavier
 * level follows a gaze that rests (the dwell) and never a gaze that sweeps. The options override the defaults.
 *
 * @param options What to change from `SCENE_DETAIL_DEFAULTS` (`budgetPoints` first).
 * @returns The governor.
 * @example
 * const detail = createSceneDetail({ budgetPoints: 125_000 });
 * for (const hero of heroes) detail.add(hero);
 */
export function createSceneDetail(options: AutoDetailOptions = {}): AutoDetail {
  return createAutoDetail({ ...SCENE_DETAIL_DEFAULTS, ...options });
}
