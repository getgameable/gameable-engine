/**
 * Hollow Reign's hero selector for a headset and a phone's room.
 *
 * The four heroes stand life-size in the stand-in hall (`hall.ts`); a headset's browser shows "Enter VR", a phone's
 * "View in your room" (the heroes on your floor, the hall hidden), a laptop neither. The game itself is untouched.
 *
 * Address words: `?level=phone|full` which copies to load (a headset or a phone takes the lighter copies by
 * default), `?readout=0` hides the test readout, `?view=tabletop` starts the headset on the table view.
 * `window.__HALL__` carries what a test reads.
 */
import { createEngine } from 'gameable/core';
import { input } from 'gameable/input';
import { splat } from 'gameable/splat';
import { createCharacterBridge, type CharacterBridge } from 'gameable/host/characters';
import {
  createAutoDetail,
  createSceneDetail,
  FILL_PRESET_NAMES,
  FILL_PRESETS,
  loadAosrigSplatBundle,
  screenHeightPx,
  setWebglSkinDefaults,
  SKIN_PRESET_NAMES,
  SKIN_PRESETS,
  type AosrigSplatBundle,
  type AutoDetail,
  type AutoDetailCharacter,
  type AutoDetailEvent,
  type AutoDetailOptions,
  type WebglFillPreset,
  type WebglSkinPreset,
} from 'gameable/character';
import {
  detectXrSupport,
  pickXrBackend,
  shownWord,
  xr,
  xrLights,
  type LeverId,
  type XrView,
} from 'gameable/xr';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Vector3 } from 'three/webgpu';

import { buildHall, HERO_X } from './hall';

/** The four heroes, in the hall's order, by the folder the page serves them under. */
const HEROES = [
  { part: 'Elara', slug: 'vesper' },
  { part: 'Mara', slug: 'ari' },
  { part: 'Alistair', slug: 'bastian' },
  { part: 'Rowan', slug: 'jomo' },
];

interface HallReport {
  backend: string;
  level: 'phone' | 'full';
  ready: number;
  failed: string[];
  support?: { vr: boolean; ar: boolean; gpuInXr: boolean; device: string };
  available?: { vr: boolean; ar: boolean };
  presenting?: () => {
    mode: string | null;
    view: string;
    eyes: number;
    fps: number;
    points: number;
  };
  enter?: (mode: 'vr' | 'ar') => Promise<void>;
  exit?: () => Promise<void>;
  /** A phone's camera view: put the heroes at the pointed spot; true when there was one. */
  place?: () => boolean;
  setView?: (view: XrView) => void;
  placed?: () => boolean;
  /** The in-headset panel's buttons and real positions. */
  panel?: () => { id: string; label: string; position: [number, number, number] }[];
  panelAngles?: () => { id: string; label: string; below: number; side: number }[];
  heroLevels?: () => Record<string, string[]>;
  detail?: () => string;
  heroLevelNow?: () => string[];
  autoState?: () => { on: boolean; state: unknown } | null;
  rememberedLater?: () => string | null;
  inForce?: () => Record<string, unknown>[];
  mismatch?: () => string[];
  orderBroken?: () => { hero: string; bins: number }[];
  counts?: () => unknown;
  sceneGovernor?: (extra: Record<string, unknown>) => void;
  levelSwaps?: () => Record<string, unknown>[];
  memory?: () => unknown;
  warmed?: () => Record<string, unknown>[] | null;
  prefetched?: () => string[];
  sizing?: () => Record<string, unknown>;
  autoTarget?: (fps: number | null) => void;
  note?: () => string;
  turnMode?: () => 'smooth' | 'steps';
  runSpeedTest?: () => Promise<unknown>;
  /** Each hero's foot joints' height above the scene floor (metres) and the rig's rest measure of them. */
  feet?: () => {
    hero: string;
    left: number | null;
    right: number | null;
    restFeetY: number | null;
  }[];
  /** The test levers: the settings in force, and a move. */
  levers?: () => Record<string, string>;
  setLever?: (id: LeverId, setting: string) => Promise<boolean>;
  /** The characters' sort statistics (the fallback skin's worker). */
  sortStats?: () => unknown;
  /** Why the safety net left the view by itself, or null. */
  leftByItself?: () => string | null;
  /** A test hook: spend this many milliseconds busy every frame (a starved frame loop). */
  slow?: (ms: number) => void;
  stats?: () => { fps: number; points: number; eyes: number; cpuMs: number; gpuMs: number | null };
  frame?: () => { updateMs: number; renderMs: number; totalMs: number };
  error?: string;
}

declare global {
  interface Window {
    __HALL__?: HallReport;
  }
}

const query = new URLSearchParams(location.search);
const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const hint = document.getElementById('hint') as HTMLElement;
const status = document.getElementById('status') as HTMLElement;

const fail = (message: string): void => {
  status.textContent = message;
  status.hidden = false;
};

async function main(): Promise<void> {
  const support = await detectXrSupport();
  const onDevice = support.device !== 'computer';
  const level: 'phone' | 'full' =
    query.get('level') === 'full'
      ? 'full'
      : query.get('level') === 'phone' || onDevice
        ? 'phone'
        : 'full';
  const report: HallReport = { backend: '', level, ready: 0, failed: [], support };
  window.__HALL__ = report;
  const base = import.meta.env.BASE_URL;
  const folder = (slug: string): string =>
    `${base}characters/${level === 'phone' ? `${slug}_phone` : slug}/character.json`;
  // The heroes' detail levels: the kit's phone copy is the 512 level; `<slug>_ogs256` and `_ogs128` beside it when
  // they have been made (every hero must have a level for it to be offered).
  const levelSrc = (slug: string, lvl: string): string =>
    lvl === '512' ? folder(slug) : `${base}characters/${slug}_ogs${lvl}/character.json`;
  /** Is the level there, and how many points does it carry (its description is small). */
  const present = async (url: string): Promise<number | null> => {
    try {
      const r = await fetch(url);
      if (!r.ok) return null;
      return ((await r.json()) as { splatCount?: number }).splatCount ?? 0;
    } catch {
      return null;
    }
  };
  const heroPoints = new Map<string, Record<string, number>>(HEROES.map((h) => [h.slug, {}]));
  // Which hero has which level (they arrive one hero at a time): a level is offered when any hero has it; a hero
  // without it stays at 512.
  const heroLevels = new Map<string, Set<string>>(HEROES.map((h) => [h.slug, new Set(['512'])]));
  for (const lvl of ['512', '256', '128']) {
    const has = await Promise.all(HEROES.map((h) => present(levelSrc(h.slug, lvl))));
    has.forEach((points, i) => {
      if (points === null) return;
      heroLevels.get(HEROES[i].slug)?.add(lvl);
      const record = heroPoints.get(HEROES[i].slug);
      if (record) record[lvl] = points;
    });
  }
  // Lightest first: a Detail press steps up (128, 256, 512), never from the lightest straight to the heaviest.
  // A small headset (the browser's string says Quest 2): every hero sized for 256 (about 50 MB in all) and 512 not
  // offered; anything else (a Quest 3 and up, a desk) is sized for 512 (about 230 MB for the four with the banded
  // swap's two regions).
  const smallHeadset = onDevice && /\bQuest 2\b/i.test(navigator.userAgent);
  const detailLevels: string[] = ['128', '256', '512']
    .filter((lvl) => HEROES.some((h) => heroLevels.get(h.slug)?.has(lvl)))
    .filter((lvl) => !(smallHeadset && lvl === '512'));
  const levelFor = (slug: string, lvl: string): string =>
    heroLevels.get(slug)?.has(lvl) ? lvl : '512';
  const remembered = ((): string => {
    try {
      return (
        (JSON.parse(sessionStorage.getItem('xr-levers:hall') ?? '{}') as { detail?: string })
          .detail ?? ''
      );
    } catch {
      return '';
    }
  })();
  // On a device the hall opens at the lightest level whatever was remembered; the remembered choice (a level or
  // automatic) follows once the frames have held 90 % of the headset's rate for 5 s.
  const lowestLevel = detailLevels[0] ?? '512';
  let detailNow = onDevice ? lowestLevel : detailLevels.includes(remembered) ? remembered : '512';
  // Each hero's own level (automatic detail moves them one by one); the lever's word is their common one.
  const heroLevelNow: string[] = HEROES.map(() => detailNow);
  let autoOn = false;
  /** Which governor runs while automatic is on: by the frames (the first way) or by the scene budget. */
  let autoMode: 'none' | 'fps' | 'scene' = 'none';
  const autoWanted = !onDevice && remembered === 'automatic';
  // A headset enters at the lightest level and goes up only after the frames have held: to the remembered choice,
  // else to 256 (the next device run's default: four heroes at 256 where the frames allow it, 128 where not).
  let rememberedLater: string | null =
    onDevice &&
    (remembered === 'automatic' || (detailLevels.includes(remembered) && remembered !== detailNow))
      ? remembered
      : onDevice && detailLevels.includes('256') && detailNow !== '256' && remembered !== detailNow
        ? '256'
        : null;
  let heldFor = 0;
  let auto: AutoDetail | null = null;
  let sceneAuto: AutoDetail | null = null;
  const SCENE_BUDGET_WORD = 'automatic (scene budget)';
  const governor = (): AutoDetail | null => (autoMode === 'scene' ? sceneAuto : auto);
  let autoTargetOverride: number | null = null;
  const detailWord = (): string =>
    autoOn
      ? autoMode === 'scene'
        ? SCENE_BUDGET_WORD
        : 'automatic'
      : new Set(heroLevelNow).size === 1
        ? heroLevelNow[0]
        : 'mixed';
  const assetId = (slug: string, lvl: string): string =>
    lvl === '512' ? `char.${slug}` : `char.${slug}.${lvl}`;

  // The point-share lever reaches every hero's fallback skin; the bridge is made after the engine.
  let bridgeRef: CharacterBridge | null = null;
  // The levers' latest values, applied to every hero present and to each one as it arrives.
  // The headset-to-desk log, once the module is up.
  let xrLog: (kind: string, data?: Record<string, unknown>) => void = () => undefined;
  // Four heroes stand from the start, on a headset as on a computer (the device default).
  let heroesShown = HEROES.length;
  // Each hero's entity: a level swap loads the new level on a fresh entity while the old stays drawn, then the
  // fresh one becomes the hero's.
  const heroEntity: number[] = HEROES.map((_, i) => i + 1);
  let nextEntity = HEROES.length + 1;
  const applyHeroes = (): void => {
    HEROES.forEach((_, i) => {
      const splat = bridgeRef?.entryOf(heroEntity[i])?.splat;
      if (splat) splat.visible = i < heroesShown;
    });
  };
  let shareNow = 1;
  type SortWord = 'pose' | 'turn' | 'slow' | 'frozen';
  let sortNow: SortWord = 'pose';
  let skinNow: WebglSkinPreset = SKIN_PRESET_NAMES[0];
  let fillNow: WebglFillPreset = FILL_PRESET_NAMES[0];
  /** The fill presets on the lever: "for 72" (the cost model's) last. */
  const FILL_ON_LEVER: readonly WebglFillPreset[] = [
    ...FILL_PRESET_NAMES.filter((n) => n !== 'fill for 72'),
    'fill for 72',
  ];
  /** The speed test's "cap alone" step: a 48 px cap over the fill preset in force (null = the preset's own). */
  let capOverride: number | null = null;
  const fillWanted = (): {
    extentSigma: number;
    minContribution: number;
    drawScale: number;
    maxPointPx: number;
  } => ({ ...FILL_PRESETS[fillNow], ...(capOverride !== null ? { maxPointPx: capOverride } : {}) });
  /** Far characters: 'full' (every point the full way) or 'auto' (the disc stage under about 220 px on screen). */
  let shapeNow: 'full' | 'auto' = 'full';
  let leanNow = false;
  // Time-sliced posing (the character host's per-point work, when this build has it): every hero's own rate of
  // poses a second (0 = every frame) and the scene's shared budget of points re-posed a frame (0 = off).
  const perPoint = (await import('gameable/host/characters')) as unknown as {
    setPoseBudgetPoints?: (points: number) => void;
    poseScheduler?: () => { budgetPoints: number };
  };
  const hasPerPoint = typeof perPoint.setPoseBudgetPoints === 'function';
  let poseHzNow = 0;
  let budgetNow = 0;
  // A frame trace across a level swap: the longest frame, the frames over 20 ms and over 120 ms (a swap in place
  // should cost one long frame under about 100 ms; a fresh runtime cost 1.7 to 2.1 s on the desk).
  type FrameTrace = {
    longestMs: number;
    over20: number;
    over120: number;
    frames: number;
    ms: number;
  };
  let traceOn: {
    t0: number;
    last: number;
    longest: number;
    over20: number;
    over120: number;
    frames: number;
  } | null = null;
  const traceStart = (): void => {
    traceOn = { t0: performance.now(), last: 0, longest: 0, over20: 0, over120: 0, frames: 0 };
  };
  const traceFrame = (): void => {
    if (traceOn === null) return;
    const now = performance.now();
    if (traceOn.last > 0) {
      const dt = now - traceOn.last;
      traceOn.frames += 1;
      if (dt > traceOn.longest) traceOn.longest = dt;
      if (dt > 20) traceOn.over20 += 1;
      if (dt > 120) traceOn.over120 += 1;
    }
    traceOn.last = now;
  };
  const traceStop = (): FrameTrace => {
    const t = traceOn;
    traceOn = null;
    return t
      ? {
          longestMs: Math.round(t.longest),
          over20: t.over20,
          over120: t.over120,
          frames: t.frames,
          ms: Math.round(performance.now() - t.t0),
        }
      : { longestMs: 0, over20: 0, over120: 0, frames: 0, ms: 0 };
  };
  /** Every level swap so far: who, from, to, how (in place or a fresh runtime), the runtime's own slices and the frame trace. */
  const levelSwaps: Record<string, unknown>[] = [];
  const yieldFrame = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
  /**
   * The GPU memory the heroes shown hold: about 390 bytes a point drawn, plus about 270 bytes a point of capacity
   * for the banded level swap's second texture region (`swapBands`).
   */
  const BYTES_PER_POINT = 390;
  const BYTES_PER_CAPACITY_POINT = 270;
  /** The sink's capacity for a hero: the heaviest level the page offers on this device, a tenth over for the corrections. */
  const capacityFor = (slug: string): number => {
    const heaviest = Math.max(0, ...detailLevels.map((l) => heroPoints.get(slug)?.[l] ?? 0));
    return heaviest > 0 ? Math.round(heaviest * 1.1) + 4096 : 0;
  };
  const sizingWords = (): string =>
    smallHeadset
      ? 'small headset: every hero sized for 256, 512 not offered'
      : onDevice
        ? 'headset: every hero sized for 512'
        : 'computer: sized for the heaviest level';
  const sizing = (): Record<string, unknown> => ({
    words: sizingWords(),
    levels: [...detailLevels],
    heroes: HEROES.map((h) => ({ hero: h.part, capacity: capacityFor(h.slug) })),
    userAgent: navigator.userAgent.slice(0, 200),
  });
  let eyeLogged = false;
  const memoryBytes = (): {
    total: number;
    heroes: { hero: string; level: string; bytes: number; capacity: number }[];
  } => {
    const heroes = HEROES.filter((_, i) => i < heroesShown).map((h, i) => {
      const capacity = capacityFor(h.slug);
      return {
        hero: h.part,
        level: heroLevelNow[i],
        capacity,
        bytes:
          (heroPoints.get(h.slug)?.[levelFor(h.slug, heroLevelNow[i])] ?? 0) * BYTES_PER_POINT +
          capacity * BYTES_PER_CAPACITY_POINT,
      };
    });
    return { total: heroes.reduce((sum, h) => sum + h.bytes, 0), heroes };
  };
  // The levels' bundles fetched and unpacked ahead (the level up and the level down from each hero's own, once the
  // page is idle), so a swap's own frames carry no fetch or unpack; the loader unpacks in slices (`pause`).
  const bundleCache = new Map<string, Promise<AosrigSplatBundle>>();
  const bundleUrl = (slug: string, lvl: string): string => levelSrc(slug, levelFor(slug, lvl));
  const bundleFor = (
    slug: string,
    lvl: string,
  ): { bundle: Promise<AosrigSplatBundle>; prefetched: boolean } => {
    const url = bundleUrl(slug, lvl);
    const had = bundleCache.get(url);
    if (had) return { bundle: had, prefetched: true };
    const loading = loadAosrigSplatBundle(url, undefined, {
      sharedClips: false,
      pause: yieldFrame,
    });
    bundleCache.set(url, loading);
    loading.catch(() => bundleCache.delete(url));
    return { bundle: loading, prefetched: false };
  };
  /** Keep the bundles next to each hero's level, drop the rest, fetch the missing neighbours when idle. */
  const prefetchNeighbours = (): void => {
    const wanted = new Set<string>();
    HEROES.forEach((h, i) => {
      const at = detailLevels.indexOf(heroLevelNow[i]);
      for (const lvl of [detailLevels[at - 1], detailLevels[at + 1]])
        if (lvl !== undefined) wanted.add(bundleUrl(h.slug, lvl));
    });
    for (const url of [...bundleCache.keys()]) if (!wanted.has(url)) bundleCache.delete(url);
    const idle = (
      window as unknown as {
        requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
      }
    ).requestIdleCallback;
    const go = (): void => {
      for (const url of wanted) {
        if (bundleCache.has(url)) continue;
        const loading = loadAosrigSplatBundle(url, undefined, {
          sharedClips: false,
          pause: yieldFrame,
        });
        bundleCache.set(url, loading);
        loading.catch(() => bundleCache.delete(url));
      }
      xrLog('bundles-prefetched', {
        urls: [...wanted].map((u) => u.replace(/^.*\/characters\//, '')),
      });
    };
    if (idle) idle(go, { timeout: 4000 });
    else setTimeout(go, 1500);
  };
  report.prefetched = () => [...bundleCache.keys()].map((u) => u.replace(/^.*\/characters\//, ''));
  /** What each hero's warming compiled (the skin variants drawn once behind the loading words), or null before it. */
  let warmed: Record<string, unknown>[] | null = null;
  report.warmed = () => warmed;
  /** A skin switch that reloaded the drawing: said on the card for a few seconds, never otherwise. */
  let skinNote = '';
  const memoryWords = (): string => {
    const m = memoryBytes();
    if (m.total === 0) return '';
    const mb = (b: number): string => String(Math.round(b / 1e6));
    return `memory about ${mb(m.total)} MB on the chip (${m.heroes.map((h) => `${h.hero} ${mb(h.bytes)}`).join(', ')})`;
  };
  // Every option goes to a runtime as one whole object (a fill change never resets the skin, nor the other way).
  const applyLevers = (entity: number): void => {
    const runtime = bridgeRef?.entryOf(entity)?.runtime as
      | {
          setPointShare?: (s: number) => void;
          setSortMode?: (m: string) => void;
          setSkinOptions?: (o: Record<string, unknown>) => void;
        }
      | null
      | undefined;
    runtime?.setPointShare?.(shareNow);
    runtime?.setSortMode?.(sortNow);
    runtime?.setSkinOptions?.({
      ...SKIN_PRESETS[skinNow],
      ...fillWanted(),
      leanOrderUpload: leanNow,
      drawShape: shapeNow,
      ...(hasPerPoint ? { poseHz: poseHzNow } : {}),
    });
    if (hasPerPoint) perPoint.setPoseBudgetPoints?.(budgetNow);
  };
  const poseWords = (hz: number): string => (hz === 0 ? 'every frame' : `${String(hz)} a second`);
  const budgetWords = (points: number): string =>
    points === 0 ? 'off' : `${points.toLocaleString('en-GB')} points`;
  /** What a hero's runtime runs now, from its own stats. */
  const inForceOf = (entity: number): Record<string, unknown> | null => {
    const st = (
      bridgeRef?.entryOf(entity)?.runtime as { stats?: Record<string, unknown> } | null | undefined
    )?.stats;
    if (!st) return null;
    const o = (st.skinOptions ?? {}) as Record<string, unknown>;
    return {
      skin: o.skin,
      shBands: o.shBands,
      extentSigma: o.extentSigma,
      minContribution: o.minContribution,
      drawScale: o.drawScale,
      leanOrderUpload: o.leanOrderUpload,
      sortMode: st.sortMode,
      share: st.share,
      passes: st.passes,
      sorts: st.sorts,
      sortsPerSecond: st.sortsPerSecond ?? null,
      uploadBytesPerSecond: st.uploadBytesPerSecond ?? null,
      poseHz: o.poseHz ?? null,
      posesPerSecond: st.posesPerSecond ?? null,
      framesPerSecond: st.framesPerSecond ?? null,
      budgetPoints: hasPerPoint ? (perPoint.poseScheduler?.().budgetPoints ?? null) : null,
      // the draw order's depth bins: one means every depth fell outside the sort's range (the file's index order,
      // a see-through jumble); a right order uses hundreds
      sortBins: st.lastSortBins ?? null,
      sortRange: st.lastSortRange ?? null,
      maxPointPx: o.maxPointPx ?? null,
      // the stage asked ('full' / 'auto') and the one decided this frame ('full' / 'disc')
      drawShapeAsked: o.drawShape ?? null,
      drawShape: st.drawShape ?? null,
      // out of view: neither posed nor sorted nor drawn (the skin's own frustum test)
      inView: st.inView ?? null,
      lowRes: st.lowRes ?? null,
      screenHeightPx: st.screenHeightPx ?? null,
      counts: st.counts ?? null,
    };
  };
  /** The draw counts per hero shown and their sum (vertex work, texel fetches and blended fragments per eye). */
  const countsAll = (): {
    heroes: Record<string, unknown>[];
    sum: Record<string, number>;
    eyePx: unknown;
  } => {
    const heroes: Record<string, unknown>[] = [];
    const sum: Record<string, number> = {};
    HEROES.forEach((h, i) => {
      if (i >= heroesShown) return;
      const c = inForceOf(heroEntity[i])?.counts as Record<string, number> | null | undefined;
      if (!c) return;
      heroes.push({ hero: h.part, ...c });
      for (const [k, v] of Object.entries(c)) if (typeof v === 'number') sum[k] = (sum[k] ?? 0) + v;
    });
    const st = (
      bridgeRef?.entryOf(heroEntity[0])?.runtime as
        { stats?: { eyePx?: unknown } } | null | undefined
    )?.stats;
    return { heroes, sum, eyePx: st?.eyePx ?? null };
  };
  /** The smaller buffer asked (a fill preset under 1) but not drawn on any hero shown (it steps aside with both eyes at once). */
  const smallerBufferWaiting = (): boolean => {
    if (fillWanted().drawScale >= 1) return false;
    const shown = HEROES.filter((_, i) => i < heroesShown);
    return (
      shown.length > 0 &&
      shown.every(
        (_, i) => inForceOf(heroEntity[i]) !== null && inForceOf(heroEntity[i])?.lowRes === null,
      )
    );
  };
  /** "in view: 3 of 4", for the card (the heroes shown whose points are in the eyes' view). */
  const inViewWords = (): string => {
    const shown = HEROES.filter((_, i) => i < heroesShown);
    const seen = shown.filter((_, i) => inForceOf(heroEntity[i])?.inView !== false).length;
    return shown.length > 0 ? `in view: ${String(seen)} of ${String(shown.length)}` : '';
  };
  /** A sort range whose far end is under this (the skin's clamp floor is 0.001) belongs to a character wholly behind the eye. */
  const BEHIND_EYE_FAR = 0.01;
  /** The heroes whose draw order is broken (depth bins under 64), by name; empty when all is well. */
  const orderBroken = (): { hero: string; bins: number }[] =>
    HEROES.flatMap((h, i) => {
      if (i >= heroesShown) return [];
      const f = inForceOf(heroEntity[i]);
      // a hero out of view is neither posed nor sorted: nothing to judge
      if (f?.inView === false) return [];
      const bins = f?.sortBins;
      // 0 = no sort yet (a hero just standing): not a fault; 1 to 63 is the index order; a hero wholly behind
      // the eye draws nothing, so his bins do not count: the skin clamps a depth behind the eye to 0.001, so his
      // range's far end sits at that floor (Rowan at 0.8 m behind the head read {near 0.001, far 0.0011})
      const range = f?.sortRange as { near?: number; far?: number } | null | undefined;
      if (typeof range?.far === 'number' && range.far < BEHIND_EYE_FAR) return [];
      return typeof bins === 'number' && bins >= 1 && bins < 64 ? [{ hero: h.part, bins }] : [];
    });
  const orderWords = (): string => {
    const broken = orderBroken();
    return broken.length === 0
      ? ''
      : `drawing order broken: ${broken.map((b) => `${b.hero} (${String(b.bins)} depth bins)`).join(', ')}`;
  };
  /** The real posing rate: the slowest hero shown (null before the runtimes report one). */
  const posesPerSecond = (): number | null => {
    // the heroes shown and in view (one out of view is not posed at all)
    const rates = HEROES.map((_, i) =>
      i < heroesShown && inForceOf(heroEntity[i])?.inView !== false
        ? inForceOf(heroEntity[i])?.posesPerSecond
        : null,
    ).filter((r): r is number => typeof r === 'number');
    return rates.length > 0 ? Math.min(...rates) : null;
  };
  const inForce = (): Record<string, unknown>[] =>
    HEROES.map((h, i) => ({ hero: h.part, ...(inForceOf(heroEntity[i]) ?? {}) }));
  const mismatchOf = (entity: number): string[] => {
    const f = inForceOf(entity);
    if (!f) return [];
    const want = { ...SKIN_PRESETS[skinNow], ...fillWanted() };
    const out: string[] = [];
    if (f.skin !== want.skin || f.shBands !== want.shBands)
      out.push(`running speed-up ${String(f.skin)}, asked ${shownWord('skin', skinNow)}`);
    if (
      f.extentSigma !== want.extentSigma ||
      f.minContribution !== want.minContribution ||
      f.drawScale !== want.drawScale ||
      f.maxPointPx !== want.maxPointPx
    )
      out.push(
        `running lighter drawing sigma ${String(f.extentSigma)} min ${String(f.minContribution)} scale ${String(f.drawScale)} cap ${String(f.maxPointPx)}, asked ${shownWord('fill', fillNow)}${capOverride !== null ? ` + cap ${String(capOverride)}` : ''}`,
      );
    // the option asked must be the lever's; the stage decided from it ('auto' picks full or disc by the size) is right either way
    if (
      f.drawShapeAsked !== shapeNow ||
      (shapeNow === 'full' && f.drawShape !== 'full') ||
      (f.drawShape !== 'full' && f.drawShape !== 'disc')
    )
      out.push(
        `running far characters ${String(f.drawShapeAsked)} (${String(f.drawShape)}), asked ${shapeNow === 'full' ? 'full' : 'simple'}`,
      );
    if (f.sortMode !== sortNow) out.push(`running sorting ${String(f.sortMode)}, asked ${sortNow}`);
    if (typeof f.share === 'number' && Math.abs(f.share - shareNow) > 0.001)
      out.push(
        `running points ${String(Math.round(f.share * 100))} %, asked ${String(Math.round(shareNow * 100))} %`,
      );
    if (f.leanOrderUpload !== leanNow)
      out.push(
        `running lean order upload ${f.leanOrderUpload ? 'on' : 'off'}, asked ${leanNow ? 'on' : 'off'}`,
      );
    if (hasPerPoint) {
      const hz = typeof f.poseHz === 'number' ? f.poseHz : 0;
      if (hz !== poseHzNow)
        out.push(`running movement updates ${poseWords(hz)}, asked ${poseWords(poseHzNow)}`);
      const points = typeof f.budgetPoints === 'number' ? f.budgetPoints : 0;
      if (points !== budgetNow)
        out.push(`running shared budget ${budgetWords(points)}, asked ${budgetWords(budgetNow)}`);
    }
    return out;
  };
  const mismatch = (): string[] =>
    HEROES.flatMap((h, i) =>
      i < heroesShown ? mismatchOf(heroEntity[i]).map((w) => `${h.part}: ${w}`) : [],
    );
  let mismatchWords = '';
  let ensureRun = 0;
  /** Apply every lever to every hero's runtime and verify from their stats, re-applying while they disagree. */
  const ensureLevers = async (why: string): Promise<void> => {
    const run = ++ensureRun;
    for (const e of heroEntity) applyLevers(e);
    const t0 = performance.now();
    const passesAt = HEROES.map(
      (_, i) => (inForceOf(heroEntity[i])?.passes as number | undefined) ?? 0,
    );
    const passesSeen = HEROES.map(() => false);
    const wantsPass = SKIN_PRESETS[skinNow].skin !== 'vertex';
    while (performance.now() - t0 < 2500) {
      await new Promise((r) => setTimeout(r, 250));
      if (run !== ensureRun) return;
      HEROES.forEach((_, i) => {
        const f = inForceOf(heroEntity[i]);
        // a hero not standing yet has nothing to verify: its spawn applies the levers and asks again
        if (f === null) passesSeen[i] = true;
        // a hero out of view runs no pass (neither posed nor drawn): nothing to prove
        if (f?.inView === false) passesSeen[i] = true;
        const p = (f?.passes as number | undefined) ?? 0;
        if (p > passesAt[i]) passesSeen[i] = true;
      });
      const bad = mismatch();
      const passing = !wantsPass || HEROES.every((_, i) => i >= heroesShown || passesSeen[i]);
      if (bad.length === 0 && passing) {
        if (mismatchWords.length > 0)
          xrLog('options-in-force', { why, afterMs: Math.round(performance.now() - t0) });
        mismatchWords = '';
        return;
      }
      for (const e of heroEntity) applyLevers(e);
    }
    const bad = mismatch();
    if (wantsPass)
      HEROES.forEach((h, i) => {
        if (i < heroesShown && !passesSeen[i] && inForceOf(heroEntity[i])?.inView !== false)
          bad.push(
            `${h.part}: speed-up ${shownWord('skin', skinNow)} asked but no pass is running`,
          );
      });
    mismatchWords = bad.join('; ');
    xrLog('options-mismatch', {
      why,
      words: mismatchWords,
      inForce: inForce(),
      asked: {
        skin: skinNow,
        fill: fillNow,
        sort: sortNow,
        share: shareNow,
        lean: leanNow,
        poseHz: poseHzNow,
        budgetPoints: budgetNow,
      },
    });
  };
  const poseRate = (hz: number): void => {
    poseHzNow = hz;
    void ensureLevers('movement updates');
  };
  const poseBudget = (points: number): void => {
    budgetNow = points;
    void ensureLevers('shared budget');
  };
  const drawShape = (mode: 'full' | 'auto'): void => {
    shapeNow = mode;
    void ensureLevers('far characters');
  };
  const capAlone = (px: number | null): void => {
    capOverride = px;
    void ensureLevers('cap alone');
  };
  const fillPreset = (preset: string): void => {
    if (!(preset in FILL_PRESETS)) return;
    fillNow = preset as WebglFillPreset;
    void ensureLevers('lighter drawing');
  };
  const fillTook = (preset: string): boolean => {
    const wanted = FILL_PRESETS[preset as WebglFillPreset];
    return HEROES.every((_, i) => {
      if (i + 1 > heroesShown) return true;
      const o = (
        bridgeRef?.entryOf(heroEntity[i])?.runtime as
          | {
              stats?: {
                skinOptions?: {
                  extentSigma?: number;
                  minContribution?: number;
                  drawScale?: number;
                  maxPointPx?: number;
                };
              };
            }
          | null
          | undefined
      )?.stats?.skinOptions;
      if (!o) return true;
      return (
        o.extentSigma === wanted.extentSigma &&
        o.minContribution === wanted.minContribution &&
        o.drawScale === wanted.drawScale &&
        o.maxPointPx === wanted.maxPointPx
      );
    });
  };
  const leanUpload = (on: boolean): void => {
    leanNow = on;
    void ensureLevers('lean order upload');
  };
  const heroStats = (
    entity: number,
  ): { skinOptions?: { skin?: string; shBands?: number }; passes?: number } | undefined =>
    (
      bridgeRef?.entryOf(entity)?.runtime as
        | { stats?: { skinOptions?: { skin?: string; shBands?: number }; passes?: number } }
        | null
        | undefined
    )?.stats;
  let passesAtSwitch: number[] = [];
  const skinPreset = (preset: string): void => {
    if (!(preset in SKIN_PRESETS)) return;
    const before = skinNow;
    skinNow = preset as WebglSkinPreset;
    passesAtSwitch = HEROES.map((_, i) => heroStats(heroEntity[i])?.passes ?? 0);
    // a switch into or out of the sorted stream rebuilds the material (about 0.3 s); the others are warmed at load
    const reloads =
      SKIN_PRESETS[before].skin === 'stream' || SKIN_PRESETS[skinNow].skin === 'stream';
    const t0 = performance.now();
    traceStart();
    void (async () => {
      await ensureLevers('speed-up');
      const trace = traceStop();
      xrLog('skin-switch', {
        fromPreset: before,
        toPreset: preset,
        reloads,
        trace,
        afterMs: Math.round(performance.now() - t0),
      });
      if (reloads || trace.longestMs > 120) {
        skinNote = `the drawing reloaded for speed-up ${shownWord('skin', preset)} (longest frame ${String(trace.longestMs)} ms)`;
        setTimeout(() => {
          skinNote = '';
        }, 6000);
      }
    })();
  };
  /** Did the switch take on every hero shown: the options in force, and a pass skin's pass run since. */
  const skinTook = (preset: string): boolean => {
    const wanted = SKIN_PRESETS[preset as WebglSkinPreset];
    return HEROES.every((_, i) => {
      if (i + 1 > heroesShown) return true;
      const st = heroStats(heroEntity[i]);
      if (!st?.skinOptions) return true;
      if (st.skinOptions.skin !== wanted.skin || st.skinOptions.shBands !== wanted.shBands)
        return false;
      return wanted.skin === 'vertex' || (st.passes ?? 0) > (passesAtSwitch[i] ?? 0);
    });
  };
  const pointShare = (share: number): void => {
    shareNow = share;
    void ensureLevers('points');
  };
  const sortMode = (mode: SortWord): void => {
    sortNow = mode;
    void ensureLevers('sorting');
  };
  const sortStats = (): unknown =>
    HEROES.map((h, i) => {
      const st = (
        bridgeRef?.entryOf(heroEntity[i])?.runtime as
          { stats?: Record<string, unknown> } | null | undefined
      )?.stats;
      return st
        ? {
            hero: h.part,
            sorts: st.sorts,
            coalesced: st.sortsCoalesced,
            lastSortMs: st.lastSortMs,
            kept: st.kept,
            share: st.share,
            mode: st.sortMode,
            gate: st.lastGate,
          }
        : null;
    });
  /** Spawn every hero at the level in force (the first time, or a swap). */
  const spawnHeroes = (): Promise<void> =>
    new Promise((resolve) => {
      let left = HEROES.length;
      const timer = setTimeout(resolve, 90_000);
      HEROES.forEach((hero, i) => {
        bridgeRef?.despawn(heroEntity[i]);
        bridgeRef?.spawn({
          entity: heroEntity[i],
          bundle: engine.assets.resolve(assetId(hero.slug, levelFor(hero.slug, heroLevelNow[i]))),
          position: { x: HERO_X[i], y: 0, z: 0 },
          rotation: { x: 0, y: 0, z: 0, w: 1 },
          onAttached() {
            applyLevers(heroEntity[i]);
            applyHeroes();
            report.ready = Math.max(report.ready, i + 1);
            hint.textContent =
              report.ready < HEROES.length
                ? `${String(report.ready)} of ${String(HEROES.length)} heroes standing…`
                : xrService.available.vr
                  ? 'Put the headset on and press Enter VR'
                  : xrService.available.ar
                    ? 'Press View in your room'
                    : 'The four heroes. A headset or a phone shows the buttons.';
            left -= 1;
            if (left === 0) {
              clearTimeout(timer);
              void ensureLevers('heroes standing');
              void warmHeroes();
              resolve();
            }
          },
        });
      });
    });
  /** A hero's load that failed for good, while a level swap waits for it. */
  let loadFailure: ((bundleId: string) => void) | null = null;
  /**
   * Swap every hero to another level without emptying the hall: each new level loads on a fresh entity while the
   * old hero stays drawn; when all are drawn the fresh entities become the heroes and the old ones go. One that
   * fails (the desk not answering) keeps every hero at the old level and says so on the card.
   */
  /**
   * The skin variants the Speed-up lever switches between, drawn once by the page's own frames behind the loading
   * words, so a later switch is a change of material object (9 to 13 ms), not a compile; a switch into or out of the
   * sorted stream still rebuilds. Then the neighbouring levels' bundles are fetched ahead.
   */
  const warmHeroes = async (): Promise<void> => {
    const nextFrame = (): Promise<void> =>
      new Promise((resolve) => {
        const off = engine.events.on('engine:frame', () => {
          off();
          resolve();
        });
      });
    const t0 = performance.now();
    hint.textContent = 'Warming the drawing…';
    const results: Record<string, unknown>[] = [];
    for (let i = 0; i < HEROES.length; i += 1) {
      const rt = bridgeRef?.entryOf(heroEntity[i])?.runtime as
        | {
            warmSkinVariants?: (
              modes: readonly ('vertex' | 'pass' | 'stream')[],
              nextFrame: () => Promise<void>,
            ) => Promise<void>;
            stats?: { lastWarm?: unknown };
          }
        | null
        | undefined;
      if (!rt?.warmSkinVariants) continue;
      try {
        await rt.warmSkinVariants(['pass', 'stream'], nextFrame);
        results.push({ hero: HEROES[i].part, warm: rt.stats?.lastWarm ?? null });
      } catch (error) {
        results.push({
          hero: HEROES[i].part,
          failed: (error instanceof Error ? error.message : String(error)).slice(0, 160),
        });
      }
    }
    warmed = results;
    xrLog('skin-warm', { ms: Math.round(performance.now() - t0), heroes: results });
    hint.textContent = xrService.available.vr
      ? 'Put the headset on and press Enter VR'
      : xrService.available.ar
        ? 'Press View in your room'
        : 'The four heroes. A headset or a phone shows the buttons.';
    prefetchNeighbours();
  };
  /** Load one hero's level on a fresh entity while the old stays drawn; resolves with how it went. */
  const loadFresh = (
    i: number,
    lvl: string,
    fresh: number,
  ): Promise<'drawn' | 'failed' | 'timeout'> =>
    new Promise((resolve) => {
      const b = bridgeRef;
      if (!b) {
        resolve('failed');
        return;
      }
      const id = assetId(HEROES[i].slug, levelFor(HEROES[i].slug, lvl));
      let done = false;
      const finish = (how: 'drawn' | 'failed' | 'timeout'): void => {
        if (done) return;
        done = true;
        resolve(how);
      };
      const previous = loadFailure;
      loadFailure = (bundleId) => {
        previous?.(bundleId);
        if (bundleId === id) finish('failed');
      };
      b.spawn({
        entity: fresh,
        bundle: engine.assets.resolve(id),
        position: { x: HERO_X[i], y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
        onAttached: () => finish('drawn'),
      });
      setTimeout(() => finish('timeout'), 120_000);
    });
  /** The fresh entity becomes the hero; the old one goes. */
  const commitHero = (i: number, fresh: number, lvl: string): void => {
    bridgeRef?.despawn(heroEntity[i]);
    heroEntity[i] = fresh;
    heroLevelNow[i] = lvl;
    applyHeroes();
    void ensureLevers(`${HEROES[i].part} to ${lvl}`);
  };
  /** One hero to another level (automatic detail): the stand-in way; a failure leaves the hero as it was. */
  const swapHero = async (i: number, lvl: string): Promise<void> => {
    const b = bridgeRef;
    if (!b || !detailLevels.includes(lvl) || lvl === heroLevelNow[i]) return;
    const from = heroLevelNow[i];
    const t0 = performance.now();
    xrService.note(`Loading ${lvl} for ${HEROES[i].part}…`);
    xrLog('detail-loading', { hero: HEROES[i].part, fromLevel: from, toLevel: lvl });
    // In place first: the same runtime takes the other level (its textures, material and programs stay; the old
    // points draw until the new set's first order). A level past the runtime's capacity is refused with a
    // RangeError: then the fresh runtime below, which is sized for that level from then on.
    const rt = b.entryOf(heroEntity[i])?.runtime as
      | {
          swapLevel?: (bundle: AosrigSplatBundle, pause?: () => Promise<void>) => Promise<void>;
          stats?: { lastSwap?: unknown };
        }
      | null
      | undefined;
    if (rt?.swapLevel) {
      traceStart();
      try {
        const { bundle: loading, prefetched } = bundleFor(HEROES[i].slug, lvl);
        const bundle = await loading;
        await rt.swapLevel(bundle, yieldFrame);
        heroLevelNow[i] = lvl;
        applyLevers(heroEntity[i]);
        // the new set's first order comes 0.3 to 0.6 s later: the trace runs a second past the swap
        await new Promise((resolve) => setTimeout(resolve, 1000));
        const trace = traceStop();
        prefetchNeighbours();
        const record = {
          hero: HEROES[i].part,
          fromLevel: from,
          toLevel: lvl,
          how: 'in place',
          bundle: prefetched ? 'prefetched' : 'fetched now',
          lastSwap: rt.stats?.lastSwap ?? null,
          trace,
          afterMs: Math.round(performance.now() - t0),
          memory: memoryBytes(),
        };
        levelSwaps.push(record);
        xrLog('level-swap', record);
        xrService.note(null);
        xrLog('detail-loaded', {
          hero: HEROES[i].part,
          fromLevel: from,
          toLevel: lvl,
          how: 'in place',
          afterMs: Math.round(performance.now() - t0),
        });
        void ensureLevers(`${HEROES[i].part} to ${lvl}`);
        return;
      } catch (error) {
        traceStop();
        const message = error instanceof Error ? error.message : String(error);
        xrLog('level-swap-fresh', {
          hero: HEROES[i].part,
          fromLevel: from,
          toLevel: lvl,
          why:
            error instanceof RangeError
              ? "past the runtime's capacity: a fresh runtime, sized for this level from now on"
              : `the swap in place failed: ${message.slice(0, 160)}`,
        });
      }
    }
    traceStart();
    const fresh = nextEntity++;
    const how = await loadFresh(i, lvl, fresh);
    loadFailure = null;
    if (how !== 'drawn') {
      traceStop();
      b.despawn(fresh);
      xrService.note(
        `Could not load ${lvl} for ${HEROES[i].part} (the desk did not answer). Staying at ${from}.`,
      );
      xrLog('detail-failed', {
        hero: HEROES[i].part,
        fromLevel: from,
        toLevel: lvl,
        how,
        afterMs: Math.round(performance.now() - t0),
      });
      setTimeout(() => {
        if (heroLevelNow[i] === from) xrService.note(null);
      }, 10_000);
      return;
    }
    commitHero(i, fresh, lvl);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const trace = traceStop();
    const record = {
      hero: HEROES[i].part,
      fromLevel: from,
      toLevel: lvl,
      how: 'fresh runtime',
      lastSwap: null,
      trace,
      afterMs: Math.round(performance.now() - t0),
      memory: memoryBytes(),
    };
    levelSwaps.push(record);
    xrLog('level-swap', record);
    xrService.note(null);
    xrLog('detail-loaded', {
      hero: HEROES[i].part,
      fromLevel: from,
      toLevel: lvl,
      how: 'fresh runtime',
      afterMs: Math.round(performance.now() - t0),
    });
  };
  /**
   * Swap every hero to another level without emptying the hall: each new level loads on a fresh entity while the
   * old hero stays drawn; when all are drawn the fresh entities become the heroes and the old ones go. One that
   * fails (the desk not answering) keeps every hero at the old level and says so on the card.
   */
  const setDetail = async (lvl: string): Promise<void> => {
    const b = bridgeRef;
    if (!b || !detailLevels.includes(lvl) || heroLevelNow.every((l) => l === lvl)) return;
    const from = detailWord();
    const t0 = performance.now();
    xrLog('detail-loading', { fromLevel: from, toLevel: lvl });
    // one hero at a time, each in place where the level fits its runtime (a fresh runtime where it does not)
    for (let i = 0; i < HEROES.length; i += 1) await swapHero(i, lvl);
    const left = HEROES.filter((_, i) => heroLevelNow[i] !== lvl).map((h) => h.part);
    if (left.length > 0) {
      xrLog('detail-failed', {
        fromLevel: from,
        toLevel: lvl,
        failed: left,
        afterMs: Math.round(performance.now() - t0),
      });
      return;
    }
    detailNow = lvl;
    report.ready = HEROES.length;
    xrLog('detail-loaded', {
      fromLevel: from,
      toLevel: lvl,
      afterMs: Math.round(performance.now() - t0),
    });
  };
  // The way back: the start page this page was opened from (a test page on another port of this desk), else the
  // usual one.
  const startPage = ((): string => {
    try {
      const from = document.referrer ? new URL(document.referrer) : null;
      if (
        from &&
        from.hostname === location.hostname &&
        /^53\d\d$/.test(from.port) &&
        from.port !== location.port
      )
        return `${from.origin}/`;
    } catch {
      // no referrer
    }
    return `https://${location.hostname}:5345/`;
  })();
  // The start on a device: four heroes, Speed-up 2 and both eyes at once from the first entry,
  // Detail 128 at entry and 256 after the frames have held (above). A laptop is as before.
  let levelChangeWords = 'level change 128 -> 256';
  const startLevers: Partial<Record<LeverId, string>> | undefined = onDevice
    ? {
        points: 'all',
        draw: 'full',
        foveation: 'off',
        sort: 'when turning',
        skin: 'sorted stream',
        eyes: 'one pass',
      }
    : undefined;
  // The page's skin is picked before the heroes load (a later switch rebuilds the material, unless warmed below), and
  // the banded level swap is on: the textures hold two levels, a swap copies the new one in 1 MB bands over frames.
  setWebglSkinDefaults({
    ...(startLevers?.skin !== undefined && startLevers.skin in SKIN_PRESETS
      ? SKIN_PRESETS[startLevers.skin as WebglSkinPreset]
      : {}),
    swapBands: true,
  });
  const xrModule = xr({
    support,
    telemetry: {
      url: `${import.meta.env.BASE_URL}xr-log`,
      page: 'hall',
      extra: () => ({
        sorts: sortStats(),
        inForce: inForce(),
        mismatch: mismatchWords,
        level,
        detail: detailWord(),
        heroLevels: [...heroLevelNow],
        auto: autoOn ? (governor()?.state() ?? null) : null,
        autoMode,
        counts: countsAll(),
        inView: HEROES.map((h, i) => ({
          hero: h.part,
          inView: inForceOf(heroEntity[i])?.inView ?? null,
        })),
        memory: memoryBytes(),
        lastLevelSwap: levelSwaps[levelSwaps.length - 1] ?? null,
        sizing: sizing(),
      }),
    },
    back: { href: startPage, words: 'Back to the tests' },
    desk: `${import.meta.env.BASE_URL}desk-alive`,
    warning: orderWords,
    obstacles: () => HERO_X.slice(0, heroesShown).map((x) => [x, 0, 0] as [number, number, number]),
    speedTest: {
      steps: [
        // Near two minutes on a device. The cost model's test first, after the base (four heroes at 256, Speed-up 2,
        // both eyes at once): "for 72" with both eyes at once ON (the smaller buffer steps aside: tightest + the
        // 48 px cap run), tightest alone, the 48 px cap alone, the scene budget's automatic; then movement 30,
        // budget 60,000, foveation high; and after the next entry "for 72" whole (both eyes at once OFF) and the
        // base at Drawing 80 %.
        {
          label: '4 heroes at 128, speed-up 2',
          apply: async () => {
            await xrService.setLever('extra', '4');
            if (detailLevels.includes('128')) await setDetail('128');
            pointShare(1);
            sortMode('pose');
            capAlone(null);
            fillPreset('off');
            leanUpload(false);
            await xrService.setLever('skin', 'sorted stream');
            await xrService.setLever('pose', 'every frame');
            await xrService.setLever('budget', 'off');
            await xrService.setLever('foveation', 'off');
            await xrService.setLever('shape', 'full');
          },
        },
        // The level change itself: the row's words carry the longest frame of the swap (in place or a fresh runtime)
        {
          get label() {
            return levelChangeWords;
          },
          group: '256',
          apply: async () => {
            levelChangeWords = 'level change 128 -> 256';
            const before = levelSwaps.length;
            await setDetail(detailLevels.includes('256') ? '256' : lowestLevel);
            const swaps = levelSwaps.slice(before);
            const longest = Math.max(0, ...swaps.map((r) => (r.trace as FrameTrace).longestMs));
            const how =
              swaps.length > 0 && swaps.every((r) => r.how === 'in place')
                ? 'in place'
                : 'a fresh runtime';
            levelChangeWords = `level change 128 -> 256: longest frame ${String(longest)} ms (${how}, ${String(swaps.length)} heroes)`;
          },
        },
        {
          label: '4 heroes at 256, speed-up 2, both eyes at once',
          group: '256',
          apply: async () => {
            await setDetail(detailLevels.includes('256') ? '256' : lowestLevel);
            await xrService.setLever('skin', 'sorted stream');
            await xrService.setLever('eyes', 'one pass');
          },
        },
        {
          label:
            '4 heroes at 256, both eyes at once, lighter drawing for 72 (with both eyes truly in one pass the smaller buffer waits: tightest + the 48 px cap; each row carries lowRes)',
          group: '256',
          apply: async () => {
            await xrService.setLever('fill', 'fill for 72');
          },
        },
        {
          label: '4 heroes at 256, both eyes at once, tightest alone',
          group: '256',
          apply: async () => {
            await xrService.setLever('fill', 'tighter 1.5');
          },
        },
        {
          label: '4 heroes at 256, both eyes at once, the 48 px cap alone',
          group: '256',
          apply: async () => {
            await xrService.setLever('fill', 'off');
            capAlone(48);
          },
        },
        // The scene budget: the looked-at or nearest hero at 256, the others at 128; where each lands is logged.
        {
          label: '4 heroes, automatic (scene budget) (12 s)',
          seconds: 12,
          apply: async () => {
            capAlone(null);
            await xrService.setLever('detail', SCENE_BUDGET_WORD);
            setTimeout(() => {
              xrLog('auto-detail-settled', {
                mode: 'scene',
                heroes: HEROES.map((h, i) => ({ hero: h.part, level: heroLevelNow[i] })),
                state: sceneAuto?.state() ?? null,
              });
            }, 12_500);
          },
        },
        ...(hasPerPoint
          ? [
              {
                label: '4 heroes at 256, both eyes at once, movement updates 30 a second',
                group: '256',
                apply: async () => {
                  await xrService.setLever(
                    'detail',
                    detailLevels.includes('256') ? '256' : lowestLevel,
                  );
                  await xrService.setLever('pose', '30 a second');
                },
              },
              {
                label: '4 heroes at 256, both eyes at once, shared budget 60,000 points',
                group: '256',
                apply: async () => {
                  await xrService.setLever('pose', 'every frame');
                  await xrService.setLever('budget', '60,000 points');
                },
              },
            ]
          : []),
        {
          label: '4 heroes at 256, both eyes at once, foveation high',
          group: '256',
          apply: async () => {
            await xrService.setLever('detail', detailLevels.includes('256') ? '256' : lowestLevel);
            await xrService.setLever('budget', 'off');
            await xrService.setLever('foveation', 'high');
          },
        },
        // After the next entry: "for 72" whole needs both eyes at once OFF (the smaller buffer), then the base at
        // Drawing 80 %; the eyes and the drawing size are read when a view starts.
        {
          label: '4 heroes at 256, both eyes at once OFF, lighter drawing for 72 whole',
          needsEntry: true,
          apply: async () => {
            autoOn = false;
            autoMode = 'none';
            await xrService.setLever('foveation', 'off');
            await setDetail(detailLevels.includes('256') ? '256' : lowestLevel);
            await xrService.setLever('skin', 'sorted stream');
            await xrService.setLever('fill', 'fill for 72');
            await xrService.setLever('eyes', 'two passes');
            await xrService.setLever('draw', 'full');
          },
        },
        {
          label: '4 heroes at 256, speed-up 2, both eyes at once, drawing 80 %',
          needsEntry: true,
          apply: async () => {
            await xrService.setLever('fill', 'off');
            await xrService.setLever('eyes', 'one pass');
            await xrService.setLever('draw', '80 %');
          },
        },
      ],
      // The page back as it started (the device's start on a device, the page's own on a computer).
      reset: async () => {
        autoOn = false;
        autoMode = 'none';
        capAlone(null);
        await xrService.setLever('extra', '4');
        pointShare(1);
        sortMode('pose');
        leanUpload(false);
        await xrService.setLever('fill', FILL_PRESET_NAMES[0]);
        await xrService.setLever('skin', startLevers?.skin ?? SKIN_PRESET_NAMES[0]);
        await xrService.setLever('eyes', startLevers?.eyes ?? 'two passes');
        await xrService.setLever('foveation', startLevers?.foveation ?? 'off');
        await xrService.setLever('draw', startLevers?.draw ?? 'full');
        await xrService.setLever('pose', 'every frame');
        await xrService.setLever('budget', 'off');
        await xrService.setLever('shape', 'full');
      },
      // One plain line under the table: which step came closest to the headset's rate.
      summary: (rows) => {
        const rate = xrService.stats.rate ?? 72;
        const ran = rows.filter((r) => r.skipped !== true && r.fps > 0);
        if (ran.length === 0) return '';
        const closest = ran.reduce(
          (best, r) => (Math.abs(r.fps - rate) < Math.abs(best.fps - rate) ? r : best),
          ran[0],
        );
        const fastest = ran.reduce((best, r) => (r.fps > best.fps ? r : best), ran[0]);
        const at = (r: (typeof ran)[number]): string => `${String(Math.round(r.fps))} a second`;
        return `Closest to the headset's ${String(Math.round(rate))} a second: ${closest.label} at ${at(closest)}${fastest.label !== closest.label ? `; fastest: ${fastest.label} at ${at(fastest)}` : ''}.`;
      },
      describe: () => ({
        detail: detailWord(),
        heroLevelNow: [...heroLevelNow],
        levels: detailLevels,
        heroLevels: Object.fromEntries([...heroLevels].map(([k, v]) => [k, [...v]])),
        sorts: sortStats(),
      }),
      inForce,
    },
    levers: {
      // The panel pages at eight buttons: Sorting stays on the flat page; Turning, Speed-up and Both eyes at once
      // on the second page.
      onPanel: [
        'extra',
        'detail',
        'draw',
        'foveation',
        'points',
        'turn',
        'skin',
        'fill',
        'pose',
        'budget',
        'shape',
        'eyes',
      ],
      pointShare,
      sortMode,
      skin: { presets: SKIN_PRESET_NAMES, set: skinPreset, check: skinTook },
      fill: { presets: FILL_ON_LEVER, set: fillPreset, check: fillTook },
      // Movement updates and Shared budget: offered when this build's character host has the per-point work.
      ...(hasPerPoint ? { poseRate, poseBudget, posesPerSecond } : {}),
      drawShape,
      smallerBufferWaiting,
      inForceWords: () =>
        [
          mismatchWords,
          xrService.mode !== null ? inViewWords() : '',
          memoryWords(),
          smallHeadset ? '512 is not offered on this headset' : '',
          skinNote,
        ]
          .filter((w) => w.length > 0)
          .join(' · '),
      ...(detailLevels.length > 1
        ? {
            detail: {
              levels: [...detailLevels, 'automatic', SCENE_BUDGET_WORD],
              current: detailWord,
              card: () =>
                autoOn
                  ? `${detailWord()}: ${HEROES.map((h, i) => `${h.part} ${heroLevelNow[i]}`).join(', ')}`
                  : detailWord(),
              set: async (lvl: string) => {
                // a choice made by hand ends the wait for the remembered level after the hold
                rememberedLater = null;
                if (lvl === 'automatic' || lvl === SCENE_BUDGET_WORD) {
                  // Automatic starts from the lowest level and climbs; never from a high one.
                  const from = detailWord();
                  if (!heroLevelNow.every((l) => l === lowestLevel)) await setDetail(lowestLevel);
                  autoOn = true;
                  autoMode = lvl === SCENE_BUDGET_WORD ? 'scene' : 'fps';
                  xrLog('auto-detail', { change: 'on', fromLevel: from, toLevel: lvl });
                  return;
                }
                if (autoOn)
                  xrLog('auto-detail', { change: 'off', fromLevel: detailWord(), toLevel: lvl });
                autoOn = false;
                autoMode = 'none';
                await setDetail(lvl);
              },
            },
          }
        : {}),
      // How many heroes stand: the lightest test is one hero at full points.
      extra: {
        name: 'Heroes',
        settings: ['1', '2', '4'],
        current: () => String(heroesShown),
        set: (setting) => {
          heroesShown = Number(setting);
          applyHeroes();
        },
      },
    },
    leversStart: startLevers,
    leversRemember: 'xr-levers:hall',
    views: { vr: ['lifeSize', 'tabletop'], ar: ['lifeSize', 'tabletop'] },
    // The four stand on z = 0 between x = -2.4 and 2.4, facing +z: the viewer stands 2.6 m in front of them.
    content: () => ({ anchor: [0, 0, 0], facing: 0 }),
    numbers: { standBack: 2.6, tabletopScale: 0.12, tableHeight: 0.75 },
    arShow: 'characters',
    readout: query.get('readout') !== '0',
  });
  // The bridge is made after the engine; its update runs from a module registered now.
  let bridge: CharacterBridge | null = null;
  const hallModule = {
    id: 'hall',
    order: 10,
    init() {
      return undefined;
    },
    update(dt: number) {
      bridge?.update(dt);
    },
    dispose() {
      bridge?.dispose();
    },
  };
  const engine = await createEngine({
    canvas,
    xr: true,
    manifest: {
      version: 1,
      assets: HEROES.flatMap((h) =>
        detailLevels
          .filter((lvl) => heroLevels.get(h.slug)?.has(lvl))
          .map((lvl) => ({
            id: assetId(h.slug, lvl),
            type: 'character' as const,
            src: levelSrc(h.slug, lvl),
            tags: ['character'],
            rig: { backend: 'aosrig-splat' as const },
          })),
      ),
    },
    renderer: { backend: pickXrBackend(support), antialias: false },
    // the lights module last: on the table (a scaled rig) the hall's lamps would blaze size-squared brighter without it
    modules: [input({ target: canvas }), splat(), xrModule, hallModule, xrLights(xrModule)],
  });
  report.backend = engine.ctx.caps.webgpu ? 'webgpu' : 'webgl';
  // The engine itself, for the test rig's own looks (never for a page's logic).
  (window as unknown as { __ENGINE__?: unknown }).__ENGINE__ = engine;
  const xrService = engine.get('xr');
  report.available = xrService.available;
  report.presenting = () => ({
    mode: xrService.mode,
    view: xrService.view,
    eyes: xrService.stats.eyes,
    fps: xrService.stats.fps,
    points: xrService.stats.points,
  });
  report.enter = (mode) => xrService.enter(mode, (query.get('view') as XrView | null) ?? undefined);
  report.exit = () => xrService.exit();
  report.place = () => xrService.place();
  report.setView = (view) => {
    xrService.setView(view);
  };
  report.placed = () => xrService.placed;
  report.panel = () => xrService.panelLayout();
  report.panelAngles = () => xrService.panelAngles();
  xrLog = (kind, data) => {
    xrService.log(kind, data);
  };
  report.note = () => xrService.noteWords;
  report.turnMode = () => xrService.turnMode;
  report.heroLevels = () => Object.fromEntries([...heroLevels].map(([k, v]) => [k, [...v]]));
  report.detail = detailWord;
  report.heroLevelNow = () => [...heroLevelNow];
  report.autoState = () =>
    auto
      ? {
          on: autoOn,
          mode: autoMode,
          state: (governor() ?? auto).state(),
          budget: sceneAuto?.budget() ?? null,
        }
      : null;
  report.counts = countsAll;
  report.rememberedLater = () => rememberedLater;
  report.inForce = inForce;
  report.mismatch = mismatch;
  report.autoTarget = (fps) => {
    autoTargetOverride = fps;
  };
  /** The eye's vertical field of view (degrees) and height in pixels this frame: the XR camera's, else the canvas's. */
  const eyeView = (): { fovDeg: number; heightPx: number } => {
    const xrCam = engine.renderer.xr.getCamera();
    const first = xrCam.cameras[0] as (typeof xrCam.cameras)[number] | undefined;
    const m = (first ?? engine.camera).projectionMatrix.elements;
    const fovDeg = m[5] > 0 ? (2 * Math.atan(1 / m[5]) * 180) / Math.PI : 90;
    const viewport = (first as { viewport?: { w?: number } } | undefined)?.viewport;
    const heightPx =
      viewport?.w !== undefined && viewport.w > 0 ? viewport.w : engine.renderer.domElement.height;
    return { fovDeg, heightPx };
  };
  const eyeWorld = new Vector3();
  // Automatic detail over the four: the governor steps the heaviest hero down when the frames fall under the
  // headset's rate and the nearest up when there is room, by each hero's size on screen; a swap is the stand-in way.
  // the log line's own `from` is its sender: the governor's from / to go as fromLevel / toLevel
  auto = createAutoDetail({
    quality: engine.quality,
    targetFps: 72,
    log: (e) =>
      xrLog('auto-detail', {
        change: e.kind,
        id: e.id,
        fromLevel: e.from,
        toLevel: e.to,
        fps: e.fps,
        screenHeightPx: e.screenHeightPx,
        at: e.at,
      }),
  });
  // The scene budget's governor: the looked-at or nearest hero at 256, the others at 128, within a budget it
  // derives from the heroes' own levels (one at the next level up, the rest at their lightest: 129,744 for these
  // four); the heavier level follows a gaze that rests 1.5 s, never one that sweeps.
  const sceneLog = (e: AutoDetailEvent): void =>
    xrLog('scene-detail', {
      change: e.kind,
      id: e.id,
      fromLevel: e.from,
      toLevel: e.to,
      fps: e.fps,
      screenHeightPx: e.screenHeightPx,
      at: e.at,
    });
  const heroDescriptions: AutoDetailCharacter[] = [];
  /** The scene governor with the page's numbers, or a test's (the rig holds the budget still to watch the gaze alone). */
  const makeSceneAuto = (extra: Partial<AutoDetailOptions> = {}): AutoDetail => {
    const g = createSceneDetail({
      quality: engine.quality,
      dwellSeconds: 1.5,
      log: sceneLog,
      ...extra,
    });
    for (const d of heroDescriptions) g.add(d);
    return g;
  };
  const eyeDir = new Vector3();
  HEROES.forEach((hero, i) => {
    const description = {
      id: hero.part,
      levels: detailLevels.filter((l) => heroLevels.get(hero.slug)?.has(l)),
      current: () => heroLevelNow[i],
      points: (lvl: string) => heroPoints.get(hero.slug)?.[lvl] ?? 0,
      screenHeightPx: () => {
        if (i + 1 > heroesShown) return 0;
        engine.camera.getWorldPosition(eyeWorld);
        const { fovDeg, heightPx } = eyeView();
        return screenHeightPx(
          1.8,
          Math.hypot(eyeWorld.x - HERO_X[i], eyeWorld.z),
          heightPx,
          fovDeg,
        );
      },
      // the gaze: the angle between where the eyes look and the hero (the heroes stand on z = 0)
      viewAngleDeg: () => {
        engine.camera.getWorldPosition(eyeWorld);
        engine.camera.getWorldDirection(eyeDir);
        const dx = HERO_X[i] - eyeWorld.x;
        const dz = -eyeWorld.z;
        const len = Math.hypot(dx, dz) || 1;
        const dot = Math.max(-1, Math.min(1, (dx * eyeDir.x + dz * eyeDir.z) / len));
        return (Math.acos(dot) * 180) / Math.PI;
      },
      swap: (lvl: string) => swapHero(i, lvl),
    };
    auto?.add(description);
    heroDescriptions.push(description);
  });
  sceneAuto = makeSceneAuto();
  // the test rig's way to watch the gaze alone (the budget held still): never a button
  report.sceneGovernor = (extra) => {
    sceneAuto = makeSceneAuto(extra);
  };
  engine.events.on('engine:frame', traceFrame);
  report.levelSwaps = () => levelSwaps;
  report.memory = memoryBytes;
  report.sizing = sizing;
  // The headset's real eye size goes to every hero's stats (the counts are per eye), each frame of a view.
  engine.events.on('engine:frame', () => {
    if (xrService.mode === null) return;
    const first = engine.renderer.xr.getCamera().cameras[0] as
      { viewport?: { z?: number; w?: number } } | undefined;
    const vp = first?.viewport;
    if (!vp || !(vp.z !== undefined && vp.z > 0 && vp.w !== undefined && vp.w > 0)) return;
    for (const e of heroEntity) {
      const st = (
        bridgeRef?.entryOf(e)?.runtime as
          { stats?: { eyePx?: [number, number] } } | null | undefined
      )?.stats;
      if (st?.eyePx && (st.eyePx[0] !== vp.z || st.eyePx[1] !== vp.w)) st.eyePx = [vp.z, vp.w];
    }
    // the session's eye size once: a small eye (about 1300 px wide or under) on a device whose string did not say
    // Quest 2 is said in the log (the sizing was decided at load, from the string)
    if (!eyeLogged) {
      eyeLogged = true;
      xrLog('device-eye', {
        eyePx: [vp.z, vp.w],
        ...sizing(),
        note:
          !smallHeadset && vp.z <= 1300
            ? 'a small eye on a device not sized small: the sizing follows the browser string at load'
            : '',
      });
    }
  });
  if (autoWanted) autoOn = true;
  // A broken draw order (depth bins under 64 on any hero shown) goes to the log once when it starts and once when
  // it ends, with every hero's bins; the card carries it meanwhile (the `warning` option).
  let orderBrokenNow = false;
  engine.events.on('engine:frame', () => {
    const broken = orderBroken();
    if (broken.length > 0 === orderBrokenNow) return;
    orderBrokenNow = broken.length > 0;
    xrLog(orderBrokenNow ? 'drawing-order-broken' : 'drawing-order-restored', {
      heroes: HEROES.map((h, i) => ({
        hero: h.part,
        shown: i < heroesShown,
        bins: inForceOf(heroEntity[i])?.sortBins ?? null,
        range: inForceOf(heroEntity[i])?.sortRange ?? null,
      })),
      view: xrService.view,
      mode: xrService.mode,
    });
  });
  report.orderBroken = orderBroken;
  let lastAutoFrame = performance.now();
  engine.events.on('engine:frame', () => {
    const now = performance.now();
    const dt = Math.min(0.25, (now - lastAutoFrame) / 1000);
    lastAutoFrame = now;
    if (xrService.mode === null || xrService.stats.fps <= 0) {
      heldFor = 0;
      return;
    }
    const target = autoTargetOverride ?? xrService.stats.rate ?? 72;
    if (rememberedLater !== null) {
      heldFor = xrService.stats.fps >= 0.9 * target ? heldFor + dt : 0;
      if (heldFor >= 5) {
        const wanted = rememberedLater;
        rememberedLater = null;
        xrLog('remembered-after-hold', {
          detail: wanted,
          heldS: 5,
          fps: Math.round(xrService.stats.fps),
        });
        void xrService.setLever('detail', wanted);
      }
    }
    const g = autoOn ? governor() : null;
    if (g === null) return;
    g.setTargetFps(target);
    g.frame(xrService.stats.fps, dt);
  });
  report.runSpeedTest = () => xrService.runSpeedTest();
  report.levers = () => xrService.levers();
  report.setLever = (id, setting) => xrService.setLever(id, setting);
  report.sortStats = sortStats;
  report.leftByItself = () => xrService.leftByItself;
  let busyMs = 0;
  report.slow = (ms) => {
    busyMs = ms;
  };
  engine.events.on('engine:frame', () => {
    if (busyMs <= 0) return;
    const until = performance.now() + busyMs;
    while (performance.now() < until) {
      // a busy frame, for the safety net's proof
    }
  });
  report.stats = () => xrService.stats;
  report.frame = () => engine.ctx.frameTiming ?? { updateMs: 0, renderMs: 0, totalMs: 0 };

  buildHall(engine.scene, `${base}art/hollow-reign-backdrop.jpg`);

  // The flat page's camera: the game's own wide shot, eye height, 7 m back; a mouse or a finger orbits it.
  engine.camera.position.set(0, 1.4, 7);
  engine.camera.near = 0.05;
  engine.camera.updateProjectionMatrix();
  const orbit = new OrbitControls(engine.camera, canvas);
  orbit.target.set(0, 1.0, 0);
  orbit.enablePan = false;
  orbit.maxPolarAngle = Math.PI * 0.55;
  orbit.update();
  xrService.on('start', () => {
    orbit.enabled = false;
  });
  xrService.on('end', () => {
    orbit.enabled = true;
    orbit.update();
  });

  bridge = createCharacterBridge({
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    // Every hero's runtime is sized for the heaviest level the page offers (a tenth over, for the corrections), so
    // every level swaps in place (the banded swap holds two levels in its textures) and no swap makes a new runtime.
    webglCapacity: ({ bundleId, points }) => {
      const slug = HEROES.find((h) =>
        ['128', '256', '512'].some((lvl) => assetId(h.slug, lvl) === bundleId),
      )?.slug;
      const capacity = slug !== undefined ? capacityFor(slug) : 0;
      return capacity > 0 ? Math.max(points, capacity) : points;
    },
    extras: { mouth: false, corrective: level === 'full', mouthMesh: 'off' },
    loading: {
      fullCopies: false,
      onProgress: (progress) => {
        if (progress.total > 0 && report.ready < HEROES.length)
          hint.textContent = `Loading the heroes… ${String(Math.round((100 * progress.loaded) / progress.total))} %`;
      },
    },
    warn: (message) => console.info(`[hall] ${message}`),
    onLoadFailed: ({ bundleId, message }) => {
      report.failed.push(bundleId);
      xrLog('character-load-failed', { bundleId, message: message.slice(0, 200) });
      if (loadFailure) loadFailure(bundleId);
      else fail(`${bundleId.replace('char.', '')} could not be loaded (${message.slice(0, 80)}).`);
    },
  });
  // The characters' own ground shadow at the contact level (the fallback skin draws none).
  bridge.shadows?.setQuality('contact');
  const theBridge = bridge;
  bridgeRef = bridge;
  (window as unknown as { __BRIDGE__?: unknown }).__BRIDGE__ = bridge;
  report.feet = () =>
    HEROES.map((hero, i) => {
      const left = theBridge.jointOf(i + 1, 'LeftFoot');
      const right = theBridge.jointOf(i + 1, 'RightFoot');
      return {
        hero: hero.part,
        left: left ? left.position.y : null,
        right: right ? right.position.y : null,
        restFeetY: theBridge.entryOf(heroEntity[i])?.measures?.feetY ?? null,
      };
    });

  void spawnHeroes();

  engine.events.on('engine:frame', () => {
    if (orbit.enabled) orbit.update();
  });
  engine.start();
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  if (window.__HALL__) window.__HALL__.error = message;
  fail(message);
  console.error(error);
});
