/**
 * The test furniture of the headset part, for our own test pages and scripts (`?xrtest=1` only; a published page
 * never loads this file): the levers (Detail, Drawing, Foveation, Turning, Speed-up, Lighter drawing, Points,
 * Sorting, Movement updates, Shared budget, Far characters, Both eyes at once), the frames card, the desk log
 * (`/xr-log`), the one-button speed test, the way back to the test start page, the "is the desk answering" check,
 * automatic detail (the governors), and the test rig's hooks on `window.__AOS_XR__`. Kept as it stood when it lived
 * in `templates/visit/src/main.ts`, laid over the published part (`xr.ts`).
 */
import type { Engine } from 'gameable/core';
import { type CharacterBridge } from 'gameable/host/characters';
import type { AutoDetail, WebglFillPreset, WebglSkinPreset } from 'gameable/character';
import { shownWord, type LeverId, type XrOptions, type XrService } from 'gameable/xr';
import type { XrSupport } from 'gameable/xr/support';
import { Vector3 } from 'three/webgpu';

import { CHARACTER } from './talk';
import type { VisitConfig } from './visit';
import type { DetailLevel, TalkState } from './xr';

/** What the published part lends the test furniture. */
export interface VisitXrCore {
  config: VisitConfig;
  support: XrSupport;
  levels(): readonly DetailLevel[];
  detailNow(): string;
  setDetail(level: string): Promise<void>;
  /** The level the page opened at. */
  startName: string;
  bridge(): CharacterBridge | null;
  service(): XrService | null;
  engine(): Engine | null;
  talkState: TalkState;
  micGranted(): boolean;
  capacityFor(): number;
  setLog(log: (kind: string, data?: Record<string, unknown>) => void): void;
  /** The last level swap's record, for the log. */
  lastSwap(): Record<string, unknown> | null;
}

/** What the furniture gives back: options laid over the module's, and a bind once the engine exists. */
export interface VisitXrTest {
  options: Partial<XrOptions>;
  bind(report: Record<string, unknown>): void;
}

const SCENE_BUDGET_WORD = 'automatic (scene budget)';

/**
 * The test furniture.
 *
 * @param core What the published part lends.
 * @returns The options and the bind.
 */
export async function createXrTest(core: VisitXrCore): Promise<VisitXrTest> {
  const { config, support } = core;
  // The character package, lazily, as the published part loads it (the first-load script stays what it was).
  const {
    createAutoDetail,
    createSceneDetail,
    FILL_PRESET_NAMES,
    FILL_PRESETS,
    poseScheduler,
    screenHeightPx,
    setPoseBudgetPoints,
    SKIN_PRESET_NAMES,
    SKIN_PRESETS,
  } = await import('gameable/character');
  const onHeadset = support.device === 'headset';
  const smallHeadset = onHeadset && /\bQuest 2\b/i.test(navigator.userAgent);
  const query = new URLSearchParams(location.search);
  let xrLog: (kind: string, data?: Record<string, unknown>) => void = () => undefined;
  const service = (): XrService | null => core.service();
  const bridge = (): CharacterBridge | null => core.bridge();

  // The levers' settings in force.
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
  let shapeNow: 'full' | 'auto' = 'full';
  let leanNow = false;
  let poseHzNow = 0;
  let budgetNow = 0;
  const poseWords = (hz: number): string => (hz === 0 ? 'every frame' : `${String(hz)} a second`);
  const budgetWords = (points: number): string =>
    points === 0 ? 'off' : `${points.toLocaleString('en-GB')} points`;
  let autoOn = false;
  let autoMode: 'none' | 'fps' | 'scene' = 'none';
  let auto: AutoDetail | null = null;
  let sceneAuto: AutoDetail | null = null;
  const governor = (): AutoDetail | null => (autoMode === 'scene' ? sceneAuto : auto);
  let autoTargetOverride: number | null = null;
  let slowMs = 0;
  let warmed: Record<string, unknown> | null = null;
  let skinNote = '';
  const rememberKey = `xr-levers:visit:${config.character ?? ''}`;

  const sizing = (): Record<string, unknown> => ({
    words: smallHeadset
      ? 'small headset: sized for 256'
      : onHeadset
        ? 'headset: sized for the levels it shows'
        : support.device === 'phone'
          ? 'phone: opens at 256'
          : 'computer: sized for the heaviest level',
    levels: core.levels().map((d) => d.level),
    capacity: core.capacityFor(),
    userAgent: navigator.userAgent.slice(0, 200),
  });
  /** The GPU memory the character holds: about 390 bytes a point drawn, plus 270 bytes a point of capacity for the banded swap's second region. */
  const memoryBytes = (): { total: number; level: string; capacity: number } => ({
    total:
      (core.levels().find((d) => d.level === core.detailNow())?.points ?? 0) * 390 +
      core.capacityFor() * 270,
    level: core.detailNow(),
    capacity: core.capacityFor(),
  });
  const memoryWords = (): string => {
    const m = memoryBytes();
    return m.total > 0 ? `memory about ${String(Math.round(m.total / 1e6))} MB on the chip` : '';
  };
  const runtimeOf = (entity: number = CHARACTER): Record<string, unknown> | null =>
    (bridge()?.entryOf(entity)?.runtime as Record<string, unknown> | null | undefined) ?? null;
  const statsOf = (): Record<string, unknown> | null =>
    (runtimeOf()?.stats as Record<string, unknown> | undefined) ?? null;
  // Every option goes to the runtime as one whole object (a fill change never resets the skin, nor the other way).
  const applyLevers = (entity: number = CHARACTER): void => {
    const runtime = runtimeOf(entity) as {
      setPointShare?: (s: number) => void;
      setSortMode?: (m: string) => void;
      setSkinOptions?: (o: Record<string, unknown>) => void;
    } | null;
    runtime?.setPointShare?.(shareNow);
    runtime?.setSortMode?.(sortNow);
    runtime?.setSkinOptions?.({
      ...SKIN_PRESETS[skinNow],
      ...FILL_PRESETS[fillNow],
      leanOrderUpload: leanNow,
      drawShape: shapeNow,
      poseHz: poseHzNow,
    });
    setPoseBudgetPoints(budgetNow);
  };
  /** What the character's runtime runs now, from its own stats. */
  const inForce = (): Record<string, unknown> | null => {
    const st = statsOf();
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
      kept: st.kept,
      passes: st.passes,
      sorts: st.sorts,
      sortsPerSecond: st.sortsPerSecond ?? null,
      uploadBytesPerSecond: st.uploadBytesPerSecond ?? null,
      lowRes: st.lowRes ?? null,
      heads: st.heads ?? null,
      lastHeadMs: st.lastHeadMs ?? null,
      poseHz: o.poseHz ?? null,
      posesPerSecond: st.posesPerSecond ?? null,
      framesPerSecond: st.framesPerSecond ?? null,
      budgetPoints: poseScheduler().budgetPoints,
      sortBins: st.lastSortBins ?? null,
      sortRange: st.lastSortRange ?? null,
      maxPointPx: o.maxPointPx ?? null,
      drawShapeAsked: o.drawShape ?? null,
      drawShape: st.drawShape ?? null,
      inView: st.inView ?? null,
      screenHeightPx: st.screenHeightPx ?? null,
      counts: st.counts ?? null,
      eyePx: st.eyePx ?? null,
    };
  };
  /** The character's draw order broken (depth bins under 64): its bins, or null when all is well. */
  const orderBroken = (): number | null => {
    const f = inForce();
    if (f?.inView === false) return null;
    const bins = f?.sortBins;
    const range = f?.sortRange as { near?: number; far?: number } | null | undefined;
    if (typeof range?.far === 'number' && range.far < 0.01) return null;
    return typeof bins === 'number' && bins >= 1 && bins < 64 ? bins : null;
  };
  const orderWords = (): string => {
    const bins = orderBroken();
    return bins === null ? '' : `drawing order broken: ${config.name} (${String(bins)} depth bins)`;
  };
  const posesPerSecond = (): number | null => {
    const f = inForce();
    if (f?.inView === false) return null;
    const rate = f?.posesPerSecond;
    return typeof rate === 'number' ? rate : null;
  };
  const skinOf = (f: Record<string, unknown>): string =>
    Object.entries(SKIN_PRESETS).find(
      ([, v]) => v.skin === f.skin && v.shBands === f.shBands,
    )?.[0] ?? `${String(f.skin)}, ${String(f.shBands)} bands`;
  const fillOf = (f: Record<string, unknown>): string =>
    Object.entries(FILL_PRESETS).find(
      ([, v]) =>
        v.extentSigma === f.extentSigma &&
        v.minContribution === f.minContribution &&
        v.drawScale === f.drawScale &&
        v.maxPointPx === f.maxPointPx,
    )?.[0] ??
    `sigma ${String(f.extentSigma)}, min ${String(f.minContribution)}, scale ${String(f.drawScale)}, cap ${String(f.maxPointPx)}`;
  /** Where the runtime disagrees with the levers: plain words, '' when all is as asked. */
  const mismatch = (): string[] => {
    const f = inForce();
    if (!f) return [];
    const want = { ...SKIN_PRESETS[skinNow], ...FILL_PRESETS[fillNow] };
    const out: string[] = [];
    if (f.skin !== want.skin || f.shBands !== want.shBands)
      out.push(
        `running speed-up ${shownWord('skin', skinOf(f))}, asked ${shownWord('skin', skinNow)}`,
      );
    if (
      f.extentSigma !== want.extentSigma ||
      f.minContribution !== want.minContribution ||
      f.drawScale !== want.drawScale ||
      f.maxPointPx !== want.maxPointPx
    )
      out.push(
        `running lighter drawing ${shownWord('fill', fillOf(f))}, asked ${shownWord('fill', fillNow)}`,
      );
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
    const hz = typeof f.poseHz === 'number' ? f.poseHz : 0;
    if (hz !== poseHzNow)
      out.push(`running movement updates ${poseWords(hz)}, asked ${poseWords(poseHzNow)}`);
    const points = typeof f.budgetPoints === 'number' ? f.budgetPoints : 0;
    if (points !== budgetNow)
      out.push(`running shared budget ${budgetWords(points)}, asked ${budgetWords(budgetNow)}`);
    return out;
  };
  let mismatchWords = '';
  let ensureRun = 0;
  /**
   * Apply every lever to the runtime and verify from its own stats, re-applying while they disagree; after 2.5 s of
   * disagreement the card says so and the log carries it. A pass skin must also be seen passing.
   */
  const ensureLevers = async (why: string): Promise<void> => {
    const run = ++ensureRun;
    applyLevers();
    const t0 = performance.now();
    let passesAt = (inForce()?.passes as number | undefined) ?? 0;
    let passesSeen = false;
    while (performance.now() - t0 < 2500) {
      await new Promise((r) => setTimeout(r, 250));
      if (run !== ensureRun) return;
      const f = inForce();
      const bad = mismatch();
      const wantsPass = SKIN_PRESETS[skinNow].skin !== 'vertex';
      if (f && wantsPass && (f.passes as number) > passesAt) passesSeen = true;
      passesAt = (f?.passes as number | undefined) ?? passesAt;
      if (bad.length === 0 && (!wantsPass || passesSeen)) {
        if (mismatchWords.length > 0)
          xrLog('options-in-force', { why, afterMs: Math.round(performance.now() - t0) });
        mismatchWords = '';
        return;
      }
      applyLevers();
    }
    const bad = mismatch();
    const wantsPass = SKIN_PRESETS[skinNow].skin !== 'vertex';
    if (wantsPass && !passesSeen && inForce()?.inView !== false)
      bad.push(`speed-up ${shownWord('skin', skinNow)} asked but no pass is running`);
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
  const smallerBufferWaiting = (): boolean => {
    if (FILL_PRESETS[fillNow].drawScale >= 1) return false;
    const f = inForce();
    return f !== null && f.lowRes === null;
  };
  const fillPreset = (preset: string): void => {
    if (!(preset in FILL_PRESETS)) return;
    fillNow = preset as WebglFillPreset;
    void ensureLevers('lighter drawing');
  };
  const fillTook = (preset: string): boolean => {
    const wanted = FILL_PRESETS[preset as WebglFillPreset];
    const o = statsOf()?.skinOptions as
      | { extentSigma?: number; minContribution?: number; drawScale?: number; maxPointPx?: number }
      | undefined;
    if (!o) return true;
    return (
      o.extentSigma === wanted.extentSigma &&
      o.minContribution === wanted.minContribution &&
      o.drawScale === wanted.drawScale &&
      o.maxPointPx === wanted.maxPointPx
    );
  };
  const leanUpload = (on: boolean): void => {
    leanNow = on;
    void ensureLevers('lean order upload');
  };
  let passesAtSwitch = 0;
  const skinPreset = (preset: string): void => {
    if (!(preset in SKIN_PRESETS)) return;
    const before = skinNow;
    skinNow = preset as WebglSkinPreset;
    passesAtSwitch = (statsOf()?.passes as number | undefined) ?? 0;
    const reloads =
      SKIN_PRESETS[before].skin === 'stream' || SKIN_PRESETS[skinNow].skin === 'stream';
    const t0 = performance.now();
    void (async () => {
      await ensureLevers('speed-up');
      xrLog('skin-switch', {
        fromPreset: before,
        toPreset: preset,
        reloads,
        afterMs: Math.round(performance.now() - t0),
      });
      if (reloads) {
        skinNote = `the drawing reloaded for speed-up ${shownWord('skin', preset)}`;
        setTimeout(() => {
          skinNote = '';
        }, 6000);
      }
    })();
  };
  const skinTook = (preset: string): boolean => {
    const wanted = SKIN_PRESETS[preset as WebglSkinPreset];
    const st = statsOf() as {
      skinOptions?: { skin?: string; shBands?: number };
      passes?: number;
    } | null;
    if (!st?.skinOptions) return true;
    if (st.skinOptions.skin !== wanted.skin || st.skinOptions.shBands !== wanted.shBands)
      return false;
    return wanted.skin === 'vertex' || (st.passes ?? 0) > passesAtSwitch;
  };
  const pointShare = (share: number): void => {
    shareNow = share;
    void ensureLevers('points');
  };
  const sortMode = (mode: SortWord): void => {
    sortNow = mode;
    void ensureLevers('sorting');
  };
  const sortStats = (): unknown => {
    const st = statsOf();
    return st
      ? {
          sorts: st.sorts,
          coalesced: st.sortsCoalesced,
          lastSortMs: st.lastSortMs,
          kept: st.kept,
          share: st.share,
          mode: st.sortMode,
          gate: st.lastGate,
          skin: st.skinOptions,
          passes: st.passes,
          lastPassMs: st.lastPassMs,
          passGpuMs: st.passGpuMs,
          mainMs: st.lastMainMs,
        }
      : null;
  };
  const setDetail = async (level: string): Promise<void> => {
    await core.setDetail(level);
    void ensureLevers(`level ${level}`);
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
  /** The sequence: the 512 level thinned 1/4 to all, the 256 level close and far, sorting live and still. */
  type Step = {
    label: string;
    apply: () => Promise<void> | void;
    seconds?: number;
    group?: string;
    needsEntry?: boolean;
  };
  const speedSteps = (): Step[] => {
    const s = service();
    const has = (l: string): boolean => core.levels().some((d) => d.level === l);
    const steps: Step[] = [];
    const baseline = async (level: '512' | '256', distance = 1.8): Promise<void> => {
      await setDetail(level);
      pointShare(1);
      sortMode('pose');
      skinPreset('as is');
      fillPreset('off');
      leanUpload(false);
      s?.setDistance(distance);
    };
    if (has('512')) {
      for (const share of [1 / 4, 1 / 2, 3 / 4, 1]) {
        steps.push({
          label: `512 at ${share === 1 ? 'all points' : `${String(Math.round(share * 4))}/4 of the points`}`,
          group: '512',
          apply: async () => {
            await baseline('512');
            pointShare(share);
          },
        });
      }
      steps.push({
        label: '512, sorting still',
        group: '512',
        apply: () => {
          sortMode('turn');
        },
      });
      steps.push({
        label: '512, sorting frozen',
        group: '512',
        apply: () => {
          sortMode('frozen');
        },
      });
      for (const preset of ['sorted stream', 'one pass', 'one pass, colour 1 band'] as const) {
        steps.push({
          label: `512, speed-up ${shownWord('skin', preset)}`,
          group: '512',
          apply: async () => {
            sortMode('pose');
            await s?.setLever('skin', preset);
          },
        });
      }
      for (const preset of [
        'tighter 1.7',
        'tighter 1.5',
        'faint dropped',
        'smaller buffer 0.7',
      ] as const) {
        steps.push({
          label: `512, lighter drawing ${shownWord('fill', preset)}`,
          group: '512',
          apply: async () => {
            skinPreset('as is');
            await s?.setLever('fill', preset);
          },
        });
      }
      steps.push({
        label: '512, sorting live, lean order upload on',
        group: '512',
        apply: () => {
          fillPreset('off');
          sortMode('pose');
          leanUpload(true);
        },
      });
      steps.push({
        label: '512, sorting live, lean order upload off',
        group: '512',
        apply: () => {
          leanUpload(false);
        },
      });
    }
    if (has('256')) {
      steps.push({ label: '256 close up (1 m)', group: '256', apply: () => baseline('256', 1.0) });
      steps.push({
        label: '256 at 4 m',
        group: '256',
        apply: () => {
          s?.setDistance(4);
        },
      });
      for (const preset of ['sorted stream', 'one pass'] as const) {
        steps.push({
          label: `256 at 1.8 m, speed-up ${shownWord('skin', preset)}`,
          group: '256',
          apply: async () => {
            s?.setDistance(1.8);
            await s?.setLever('skin', preset);
          },
        });
      }
      for (const preset of [
        'tighter 1.7',
        'tighter 1.5',
        'faint dropped',
        'smaller buffer 0.7',
      ] as const) {
        steps.push({
          label: `256, lighter drawing ${shownWord('fill', preset)}`,
          group: '256',
          apply: async () => {
            skinPreset('as is');
            await s?.setLever('fill', preset);
          },
        });
      }
    }
    if (has('128')) {
      steps.push({
        label: '128 at 1.8 m',
        apply: async () => {
          fillPreset('off');
          await setDetail('128');
          s?.setDistance(1.8);
        },
      });
    }
    for (const level of ['256', '512'] as const) {
      if (!has(level)) continue;
      steps.push({
        label: `${level}, both eyes at once on`,
        group: level,
        needsEntry: true,
        apply: async () => {
          await setDetail(level);
          s?.setDistance(1.8);
          await s?.setLever('eyes', 'one pass');
        },
      });
    }
    return steps;
  };

  const options: Partial<XrOptions> = {
    telemetry: {
      url: '/xr-log',
      page: 'visit',
      extra: () => ({
        sorts: sortStats(),
        inForce: inForce(),
        mismatch: mismatchWords,
        detail: core.detailNow(),
        auto: autoOn ? (governor()?.state() ?? null) : null,
        autoMode,
        memory: memoryBytes(),
        lastLevelSwap: core.lastSwap(),
        sizing: sizing(),
        character: config.character,
        talk: { ...core.talkState },
        micGranted: core.micGranted(),
      }),
    },
    back: { href: startPage, words: 'Back to the tests' },
    desk: '/desk-alive',
    warning: orderWords,
    // The card is on while the headset work is proven on devices; `?readout=0` hides it.
    readout: query.get('readout') !== '0',
    speedTest: {
      steps: speedSteps,
      reset: async () => {
        autoOn = false;
        await setDetail(core.startName);
        pointShare(1);
        sortMode('pose');
        skinPreset(SKIN_PRESET_NAMES[0]);
        fillPreset(FILL_PRESET_NAMES[0]);
        leanUpload(false);
        await service()?.setLever('eyes', 'two passes');
        service()?.setDistance(1.8);
      },
      describe: () => ({
        detail: core.detailNow(),
        levels: core.levels().map((d) => d.level),
        sorts: sortStats(),
      }),
      inForce,
    },
    leversRemember: rememberKey,
    leversStart: onHeadset ? { skin: 'one pass', fill: 'tighter 1.7' } : undefined,
    levers: {
      onPanel: [
        'detail',
        'draw',
        'foveation',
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
      poseRate,
      poseBudget,
      posesPerSecond,
      drawShape,
      smallerBufferWaiting,
      inForceWords: () =>
        [
          mismatchWords,
          service()?.mode !== null && inForce()?.inView === false ? 'out of view' : '',
          memoryWords(),
          smallHeadset ? '512 is not offered on this headset' : '',
          skinNote,
        ]
          .filter((w) => w.length > 0)
          .join(' · '),
      ...(core.levels().length > 1
        ? {
            detail: {
              levels: [...core.levels().map((d) => d.level), 'automatic', SCENE_BUDGET_WORD],
              current: () =>
                autoOn
                  ? autoMode === 'scene'
                    ? SCENE_BUDGET_WORD
                    : 'automatic'
                  : core.detailNow(),
              card: () =>
                autoOn
                  ? `${autoMode === 'scene' ? SCENE_BUDGET_WORD : 'automatic'}: ${config.name} ${core.detailNow()}`
                  : core.detailNow(),
              set: async (level: string) => {
                if (level === 'automatic' || level === SCENE_BUDGET_WORD) {
                  const lowest = core.levels()[0]?.level;
                  if (lowest !== undefined && core.detailNow() !== lowest) await setDetail(lowest);
                  autoOn = true;
                  autoMode = level === SCENE_BUDGET_WORD ? 'scene' : 'fps';
                  xrLog('auto-detail', {
                    change: 'on',
                    id: config.name,
                    fromLevel: core.detailNow(),
                    toLevel: level,
                  });
                  return;
                }
                if (autoOn)
                  xrLog('auto-detail', {
                    change: 'off',
                    id: config.name,
                    fromLevel: autoMode === 'scene' ? SCENE_BUDGET_WORD : 'automatic',
                    toLevel: level,
                  });
                autoOn = false;
                autoMode = 'none';
                await setDetail(level);
              },
            },
          }
        : {}),
    },
  };

  return {
    options,
    bind(report) {
      const engine = core.engine();
      const xrService = service();
      const characters = bridge();
      if (!engine || !xrService || !characters) return;
      xrLog = (kind, data) => {
        xrService.log(kind, data);
      };
      core.setLog(xrLog);
      // The engine itself, for the test rig's own looks (never for the page's logic).
      (window as unknown as { __ENGINE__?: unknown }).__ENGINE__ = engine;
      /** The eye's vertical field of view (degrees) and height in pixels this frame: the XR camera's, else the canvas's. */
      const eyeView = (): { fovDeg: number; heightPx: number } => {
        const xrCam = engine.renderer.xr.getCamera();
        const first = xrCam.cameras[0] as (typeof xrCam.cameras)[number] | undefined;
        const m = (first ?? engine.camera).projectionMatrix.elements;
        const fovDeg = m[5] > 0 ? (2 * Math.atan(1 / m[5]) * 180) / Math.PI : 90;
        const viewport = (first as { viewport?: { w?: number } } | undefined)?.viewport;
        const heightPx =
          viewport?.w !== undefined && viewport.w > 0
            ? viewport.w
            : engine.renderer.domElement.height;
        return { fovDeg, heightPx };
      };
      const eyeWorld = new Vector3();
      const eyeDir = new Vector3();
      // Automatic detail: the governor picks the level from the character's size on screen and the frames a second
      // against the headset's own rate; the scene budget's governor holds the heavier level while it is looked at.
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
      sceneAuto = createSceneDetail({
        quality: engine.quality,
        dwellSeconds: 1.5,
        log: (e) =>
          xrLog('scene-detail', {
            change: e.kind,
            id: e.id,
            fromLevel: e.from,
            toLevel: e.to,
            fps: e.fps,
            screenHeightPx: e.screenHeightPx,
            at: e.at,
          }),
      });
      const description = {
        id: config.name,
        levels: core.levels().map((d) => d.level),
        current: () => core.detailNow(),
        points: (level: string) => core.levels().find((d) => d.level === level)?.points ?? 0,
        screenHeightPx: () => {
          engine.camera.getWorldPosition(eyeWorld);
          const { fovDeg, heightPx } = eyeView();
          return screenHeightPx(1.75, Math.hypot(eyeWorld.x, eyeWorld.z), heightPx, fovDeg);
        },
        viewAngleDeg: () => {
          engine.camera.getWorldPosition(eyeWorld);
          engine.camera.getWorldDirection(eyeDir);
          const dx = -eyeWorld.x;
          const dz = -eyeWorld.z;
          const len = Math.hypot(dx, dz) || 1;
          const dot = Math.max(-1, Math.min(1, (dx * eyeDir.x + dz * eyeDir.z) / len));
          return (Math.acos(dot) * 180) / Math.PI;
        },
        swap: (level: string) => setDetail(level),
      };
      auto.add(description);
      sceneAuto.add(description);
      // The headset's real eye size goes to the character's stats (the counts are per eye), each frame of a view.
      let eyeLogged = false;
      engine.events.on('engine:frame', () => {
        if (xrService.mode === null) return;
        const first = engine.renderer.xr.getCamera().cameras[0] as
          { viewport?: { z?: number; w?: number } } | undefined;
        const vp = first?.viewport;
        if (!vp || !(vp.z !== undefined && vp.z > 0 && vp.w !== undefined && vp.w > 0)) return;
        const st = statsOf() as { eyePx?: [number, number] } | null;
        if (st?.eyePx && (st.eyePx[0] !== vp.z || st.eyePx[1] !== vp.w)) st.eyePx = [vp.z, vp.w];
        if (!eyeLogged) {
          eyeLogged = true;
          xrLog('device-eye', { eyePx: [vp.z, vp.w], ...sizing() });
        }
      });
      // A broken draw order goes to the log once when it starts and once when it ends; the card carries it meanwhile.
      let orderBrokenNow = false;
      engine.events.on('engine:frame', () => {
        const bins = orderBroken();
        if ((bins !== null) === orderBrokenNow) return;
        orderBrokenNow = bins !== null;
        xrLog(orderBrokenNow ? 'drawing-order-broken' : 'drawing-order-restored', {
          character: config.name,
          bins: inForce()?.sortBins ?? null,
          range: inForce()?.sortRange ?? null,
          view: xrService.view,
          mode: xrService.mode,
        });
      });
      let lastAutoFrame = performance.now();
      engine.events.on('engine:frame', () => {
        const now = performance.now();
        const dt = Math.min(0.25, (now - lastAutoFrame) / 1000);
        lastAutoFrame = now;
        if (slowMs > 0) {
          const until = now + slowMs;
          while (performance.now() < until) {
            // a busy frame, for the automatic detail's proof
          }
        }
        if (xrService.mode === null || xrService.stats.fps <= 0) return;
        const g = autoOn ? governor() : null;
        if (g === null) return;
        g.setTargetFps(autoTargetOverride ?? xrService.stats.rate ?? 72);
        g.frame(xrService.stats.fps, dt);
      });
      // Once the character stands: the levers applied, the skin variants drawn once by the page's own frames (a later
      // Speed-up switch is a change of material, not a compile; into or out of the sorted stream still rebuilds).
      let warmedOnce = false;
      engine.events.on('engine:frame', () => {
        if (warmedOnce || characters.entryOf(CHARACTER)?.ready !== true) return;
        warmedOnce = true;
        applyLevers();
        void (async () => {
          const nextFrame = (): Promise<void> =>
            new Promise((resolve) => {
              const off = engine.events.on('engine:frame', () => {
                off();
                resolve();
              });
            });
          const rt = runtimeOf() as {
            warmSkinVariants?: (
              modes: readonly ('vertex' | 'pass' | 'stream')[],
              nextFrame: () => Promise<void>,
            ) => Promise<void>;
            stats?: { lastWarm?: unknown };
          } | null;
          const t0 = performance.now();
          if (rt?.warmSkinVariants) {
            try {
              await rt.warmSkinVariants(['pass', 'stream'], nextFrame);
              warmed = { character: config.name, warm: rt.stats?.lastWarm ?? null };
            } catch (error) {
              warmed = {
                character: config.name,
                failed: (error instanceof Error ? error.message : String(error)).slice(0, 160),
              };
            }
            xrLog('skin-warm', { ms: Math.round(performance.now() - t0), ...warmed });
          }
        })();
      });
      const xrReport = (report.xr ?? {}) as Record<string, unknown>;
      Object.assign(xrReport, {
        runSpeedTest: () => xrService.runSpeedTest(),
        levers: () => xrService.levers(),
        setLever: (id: LeverId, setting: string) => xrService.setLever(id, setting),
        autoState: () =>
          auto ? { on: autoOn, mode: autoMode, state: (governor() ?? auto).state() } : null,
        orderBroken,
        memory: memoryBytes,
        warmed: () => warmed,
        sizing,
        inForce,
        mismatch,
        setDistance: (metres: number) => {
          xrService.setDistance(metres);
        },
        autoTarget: (fps: number | null) => {
          autoTargetOverride = fps;
        },
        slow: (ms: number) => {
          slowMs = ms;
        },
        turnMode: () => xrService.turnMode,
        sortStats,
      });
      report.xr = xrReport;
      (window as unknown as { __AOS_XR__?: unknown }).__AOS_XR__ = xrReport;
    },
  };
}
