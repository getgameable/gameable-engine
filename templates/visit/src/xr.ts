/**
 * A headset or a phone's room, for the published page: loaded only when the browser answered that it has such a
 * view (`detectXrSupport` in main.ts), so a computer's page weighs what it weighed before.
 *
 * What a person gets, and nothing more: on a headset's browser one button, "Enter VR"; on a phone whose browser has
 * a room view, "View in your room"; inside a headset the floating panel with the view switch (life size / table),
 * Leave, and the talk buttons; the safety net (a view that stopped drawing is left, with plain words); the phone's
 * floor hint ("Place here"); the refusal words. The detail level by device, automatic (`levelPlan` in visit.ts), the
 * lookup read again the moment a view is entered (the lighter levels arrive after Publish).
 *
 * The test furniture (levers, the frames card, the desk log, the speed test, a way back) lives in `xrTest.ts` and
 * comes along only with `?xrtest=1`, for our own test pages and scripts.
 */
import type { Engine, EngineModule } from 'gameable/core';
import { type CharacterBridge } from 'gameable/host/characters';
import type { AosrigSplatBundle } from 'gameable/character';
import type { ClientFeatureOverrides } from 'gameable/host/features';
import { rayNearStanding, xr, xrLights, type XrOptions, type XrService } from 'gameable/xr';
import {
  forgetXrEntry,
  sessionStorageOrNull,
  type XrBoot,
  type XrSupport,
} from 'gameable/xr/support';
import { Vector3 } from 'three/webgpu';

import { headsetStage } from './stage';
import { CHARACTER } from './talk';
import type { VisitUi } from './ui';
import { levelPlan, levelsAtEntry, type LevelPlan } from './levels';
import { levelNaming } from './startPackage';
import type { VisitXrCore } from './xrTest';
import type { VisitConfig } from './visit';

/** One detail level the page can show: its name, its package, its points (0 until its description is read). */
export interface DetailLevel {
  level: string;
  src: string;
  points: number;
}

/** What the page hands the headset part at its start, before the engine exists. */
export interface VisitXrInputs {
  support: XrSupport;
  /** The boot (`xrBoot`): the test furniture with `test`, the press that reloaded the page in `entering`. */
  boot: XrBoot;
  config: VisitConfig;
  /** The package the page's own plan picked (the lighter copy or the full one), for the old name rule. */
  pkg: string | null;
  ui: VisitUi;
}

/** What `bind` is handed once the engine and the character bridge exist. */
export interface VisitXrBound {
  engine: Engine;
  characters: CharacterBridge;
  /** Whether the page's place (or world) is still on its way: loading is not a stall. */
  stageLoading: () => boolean;
  /** The page has no place: the headset stage gets a floor under the character in a headset. */
  whiteWorld: boolean;
  /** The contact shadow under her feet (`stage.ts`): shown on the real floor in a phone's room view with a place. */
  shadow: { setVisible(on: boolean): void };
  /** Where the test rig reads (`window.__VISIT__`); the test furniture adds its hooks to it. */
  report: Record<string, unknown>;
  /** A status line to the game (the table at the top of `game.ts`). */
  tell: (text: string) => void;
  /** The game's HUD says the character is walking to a tapped spot. */
  walking: () => boolean;
}

/** How wide a standing character counts for a tap on it, scene metres from its axis. */
export const TAP_ON_CHARACTER_RADIUS = 0.35;
/** A tapped spot this close to where she stands is a tap on her, not a walk (scene metres). */
export const TAP_AT_FEET_RADIUS = 0.45;

/** The headset part as the page drives it. */
export interface VisitXr {
  /** The start package by the device rule, or null: the page loads as it always did. */
  start: { src: string; name: string; single: boolean } | null;
  /** The levels the page knows of, lightest first. */
  levels: () => readonly DetailLevel[];
  /** The level shown now, by name ('package' for the full one or `level`). */
  detailNow: () => string;
  /** The engine modules to register after the page's own (the lights module last: a table view's scale). */
  modules: EngineModule[];
  /** The page's bridge options with the headset part's own laid in. */
  bridgeOptions(
    base: NonNullable<ClientFeatureOverrides['characters']>,
  ): NonNullable<ClientFeatureOverrides['characters']>;
  /** Once the engine and the bridge exist. */
  bind(bound: VisitXrBound): void;
  /** Swap the character to another level's package (in place where the runtime takes it, else a fresh runtime). */
  setDetail(level: string): Promise<void>;
  /** The page is loading (a level, the place, the first character): the safety net waits. */
  busy(): boolean;
  /** The headset service, once bound. */
  service(): XrService | null;
  /** Plain words for the log (the test furniture's desk log, or nothing). */
  log: (kind: string, data?: Record<string, unknown>) => void;
}

/** The talk's state as the page's own controls see it, for the caption by the character. */
export interface TalkState {
  connection: string;
  mic: string;
  speaking: boolean;
  heard: string;
  said: string;
  error: string;
}

/**
 * A fetch that asks twice more when the server does not answer (a network error, a 5xx, 408, 429), a second and
 * then two seconds later; never on an abort. For the lighter path alone.
 *
 * @param base The fetch to wrap (the host's own, or the global one).
 * @returns The wrapped fetch.
 */
export function retryingFetch(
  base?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
): (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> {
  const inner = base ?? ((input, init) => fetch(input, init));
  return async (input, init) => {
    let response: Response | null = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        response = await inner(input, init);
        if (
          response.ok ||
          (response.status < 500 && response.status !== 408 && response.status !== 429)
        )
          return response;
      } catch (error) {
        if (init?.signal?.aborted === true || attempt === 2) throw error;
        response = null;
      }
      if (attempt < 2) await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
    const name = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (response === null) throw new Error(`${name}: no answer`);
    return response;
  };
}

/** The levels' names in the order a lever offers them. */
export const LEVEL_ORDER = ['128', '256', '512'] as const;

const yieldFrame = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * The package's own description (small): how many points the level carries, for the sink's capacity.
 *
 * @param src The level's `character.json`.
 * @returns Its point count, or 0 when it could not be read.
 */
async function pointsOf(src: string): Promise<number> {
  try {
    const r = await fetch(src);
    if (!r.ok) return 0;
    const described = (await r.json()) as { splatCount?: number };
    return typeof described.splatCount === 'number' ? described.splatCount : 0;
  } catch {
    return 0;
  }
}

/**
 * The levels a page can show, from the lookup's map, or (a test page with no lookup) from the old name rule
 * (`levelNaming`). Each level's description is read for its points; a level that is not there is left out.
 *
 * @param levels The lookup's map (`VisitConfig.levels`), by name.
 * @param pkg The page's package, for the name rule when the map is empty.
 * @param want The names worth reading now (the ones this device may show); the rest get 0 points.
 * @returns The levels, lightest first.
 */
export async function discoverLevels(
  levels: Record<string, string>,
  pkg: string | null,
  want: readonly string[],
): Promise<DetailLevel[]> {
  const found: DetailLevel[] = [];
  if (Object.keys(levels).length > 0) {
    for (const level of LEVEL_ORDER) {
      const src = levels[level];
      if (src === undefined) continue;
      found.push({ level, src, points: want.includes(level) ? await pointsOf(src) : 0 });
    }
    return found;
  }
  const naming = levelNaming(pkg);
  if (!naming || !pkg) return found;
  const probed = await Promise.all(
    LEVEL_ORDER.map(async (level): Promise<DetailLevel | null> => {
      const src = level === naming.own ? pkg : `${naming.stem}${level}${naming.tail}`;
      try {
        const r = await fetch(src);
        if (!r.ok) return null;
        const described = (await r.json()) as { splatCount?: number };
        return { level, src, points: described.splatCount ?? 0 };
      } catch {
        return level === naming.own ? { level, src, points: 0 } : null;
      }
    }),
  );
  for (const p of probed) if (p) found.push(p);
  return found;
}

/**
 * The headset part of the talk page, in its published form.
 *
 * @param inputs The browser's answer, the page's inputs and its controls.
 * @returns The part, to register and bind.
 */
export async function createVisitXr(inputs: VisitXrInputs): Promise<VisitXr> {
  const { support, config, pkg, ui } = inputs;
  // The character package as the bridge loads it: a dynamic import, so this part shares its chunk and the page's
  // first-load script stays small (a static import here hoists 250 KB into it).
  const { FILL_PRESETS, loadAosrigSplatBundle, setWebglSkinDefaults, SKIN_PRESETS } =
    await import('gameable/character');
  const device = support.device;
  const onHeadset = device === 'headset';
  const plan: LevelPlan = levelPlan(device, config);
  // What this device may show: the headset's lightest two, the phone's 256, else the one package it has.
  const wanted = onHeadset ? ['128', '256'] : device === 'phone' ? ['256'] : [];
  let detailLevels = await discoverLevels(config.levels, pkg, wanted);
  // A test page's levels by name (no lookup): the same rule applies to them.
  const planned =
    Object.keys(config.levels).length === 0 && detailLevels.length > 0
      ? levelPlan(device, {
          ...config,
          levels: Object.fromEntries(detailLevels.map((d) => [d.level, d.src])),
        })
      : plan;
  let start: VisitXr['start'] = null;
  if (planned.start !== null && device !== 'computer') {
    start = { src: planned.start, name: planned.startName, single: planned.single };
  }
  let detailNow = start?.name ?? 'package';
  let stepUpTo: string | null = planned.stepUp;
  let log: VisitXr['log'] = () => undefined;

  // The talk's states as the page's own controls see them (each method kept, watched): the caption by the
  // character inside a headset, and the log.
  const talkState: TalkState = {
    connection: 'closed',
    mic: '',
    speaking: false,
    heard: '',
    said: '',
    error: '',
  };
  const watch = <K extends 'connection' | 'mic' | 'speaking' | 'message' | 'error'>(
    key: K,
    after: (...args: Parameters<VisitUi[K]>) => void,
  ): void => {
    const original = ui[key] as (...args: Parameters<VisitUi[K]>) => void;
    (ui as unknown as Record<string, unknown>)[key] = function (
      this: unknown,
      ...args: Parameters<VisitUi[K]>
    ) {
      original.apply(this, args);
      after(...args);
    };
  };
  watch('connection', (state) => {
    talkState.connection = state;
    log('talk-connection', { state });
  });
  watch('mic', (state) => {
    talkState.mic = state;
    log('talk-mic', { state });
  });
  watch('speaking', (value) => {
    talkState.speaking = value;
    log('talk-speaking', { speaking: value });
  });
  watch('message', (speaker, text) => {
    if (speaker === 'You') talkState.heard = text;
    else talkState.said = text;
    log('talk-line', { speaker, text: text.slice(0, 200) });
  });
  watch('error', (message) => {
    talkState.error = message;
    if (message) log('talk-error', { message });
  });
  // A headset asks for the microphone at the first press of the talk button (`prepareTalk`), once; remembered for the
  // tab.
  let micGranted = ((): boolean => {
    try {
      return sessionStorage.getItem('visit-mic-granted') === '1';
    } catch {
      return false;
    }
  })();
  /** The caption's lines: the state in plain words, then the words heard or said. */
  const captionLines = (): string[] | null => {
    if (!ui.offersTalk) return null;
    if (talkState.error) return ['Something is wrong', talkState.error];
    const c = talkState.connection;
    if (c === 'closed') return ['Press Talk'];
    const state = talkState.speaking
      ? `${config.name} is talking`
      : c === 'thinking'
        ? `${config.name} is thinking`
        : c === 'ready'
          ? talkState.mic === 'LISTENING' || talkState.mic === 'RUNNING'
            ? 'Listening'
            : 'Ready'
          : c === 'connecting' || c === 'opening'
            ? 'Connecting…'
            : c;
    const line2 =
      talkState.speaking && talkState.said
        ? talkState.said
        : talkState.heard
          ? `You: ${talkState.heard}`
          : '';
    return [state, line2];
  };

  // The skin picked before the character loads (a later switch rebuilds the material): a headset starts light
  // (the pass skin, the square cut at 1.7 sigma, from a Quest 2's numbers), lighter still with one package alone
  // (the cost model's preset); the banded level swap is on (the textures hold two levels; a swap copies the new one
  // in bands over frames, no stall).
  if (onHeadset) {
    setWebglSkinDefaults({
      ...SKIN_PRESETS['one pass'],
      ...FILL_PRESETS[start?.single === true ? 'fill for 72' : 'tighter 1.7'],
      swapBands: true,
    });
  } else {
    setWebglSkinDefaults({ swapBands: true });
  }

  let bound: VisitXrBound | null = null;
  let xrService: XrService | null = null;
  let swapping = false;
  let characterReady = false;
  let lastSwap: Record<string, unknown> | null = null;
  const busy = (): boolean => swapping || !characterReady || (bound?.stageLoading() ?? false);
  const bundleCache = new Map<string, Promise<AosrigSplatBundle>>();
  const bundleFor = (url: string): Promise<AosrigSplatBundle> => {
    const had = bundleCache.get(url);
    if (had) return had;
    const loading = loadAosrigSplatBundle(url, undefined, {
      sharedClips: false,
      pause: yieldFrame,
    });
    bundleCache.set(url, loading);
    loading.catch(() => bundleCache.delete(url));
    return loading;
  };

  /**
   * Swap the character to another level: in place first (the same runtime takes the other level, no new material;
   * the old points draw until the new set's first order); a level past the runtime's capacity, or a runtime without
   * the swap, takes the bridge's own upgrade (a fresh runtime, the swap between two frames). The old level stays
   * drawn throughout; a download that fails leaves it where it is and says so.
   */
  const setDetail = async (level: string): Promise<void> => {
    const b = bound;
    const target = detailLevels.find((d) => d.level === level);
    if (!b || !target || level === detailNow || swapping) return;
    const from = detailNow;
    const t0 = performance.now();
    swapping = true;
    xrService?.note(`Loading ${level}…`);
    log('detail-loading', { fromLevel: from, toLevel: level });
    try {
      const rt = b.characters.entryOf(CHARACTER)?.runtime as
        | {
            swapLevel?: (bundle: AosrigSplatBundle, pause?: () => Promise<void>) => Promise<void>;
            stats?: { lastSwap?: unknown };
          }
        | null
        | undefined;
      let how = 'in place';
      if (rt?.swapLevel) {
        try {
          await rt.swapLevel(await bundleFor(target.src), yieldFrame);
        } catch (error) {
          how = 'fresh runtime';
          log('level-swap-fresh', {
            fromLevel: from,
            toLevel: level,
            why:
              error instanceof RangeError
                ? "past the runtime's capacity"
                : (error instanceof Error ? error.message : String(error)).slice(0, 160),
          });
          await b.characters.upgrade?.(CHARACTER, target.src, { fadeMs: 0 });
        }
      } else {
        how = 'fresh runtime';
        await b.characters.upgrade?.(CHARACTER, target.src, { fadeMs: 0 });
      }
      detailNow = level;
      xrService?.note(null);
      lastSwap = {
        character: config.name,
        fromLevel: from,
        toLevel: level,
        how,
        afterMs: Math.round(performance.now() - t0),
      };
      log('level-swap', lastSwap);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      xrService?.note(`Could not load ${level}. Staying at ${from}.`);
      log('detail-failed', { fromLevel: from, toLevel: level, message: message.slice(0, 200) });
      setTimeout(() => {
        if (detailNow === from) xrService?.note(null);
      }, 10_000);
    } finally {
      swapping = false;
    }
  };

  /** The level the device should show now, the lookup read again this moment; the swap starts, the view does not wait. */
  const settleAtEntry = async (): Promise<void> => {
    const entry = await levelsAtEntry(device, config);
    if (entry.refreshed) {
      const fresh = await discoverLevels(entry.levels, pkg, wanted);
      if (fresh.length > 0) detailLevels = fresh;
      log('levels-at-entry', { levels: detailLevels.map((d) => d.level), refreshed: true });
    }
    const now =
      Object.keys(config.levels).length === 0 && entry.refreshed === false
        ? planned
        : levelPlan(device, { ...config, levels: entry.levels });
    stepUpTo = now.stepUp;
    if (
      now.start !== null &&
      now.startName !== 'package' &&
      now.startName !== detailNow &&
      detailLevels.some((d) => d.level === now.startName)
    ) {
      void setDetail(now.startName);
    }
  };

  /** The sink's capacity: the heaviest level this device shows by itself, a tenth over for the corrections. */
  const capacityFor = (): number => {
    const shown = detailLevels.filter(
      (d) => d.level === detailNow || d.src === stepUpTo || d.level === start?.name,
    );
    const heaviest = Math.max(0, ...shown.map((d) => d.points));
    return heaviest > 0 ? Math.round(heaviest * 1.1) + 4096 : 0;
  };

  // The test furniture (`?xrtest=1`): levers, the frames card, the desk log, the speed test, a way back; never on a
  // published page.
  const core: VisitXrCore = {
    config,
    support,
    levels: () => detailLevels,
    detailNow: () => detailNow,
    setDetail: (level) => setDetail(level),
    startName: detailNow,
    bridge: () => bound?.characters ?? null,
    service: () => xrService,
    engine: () => bound?.engine ?? null,
    talkState,
    micGranted: () => micGranted,
    capacityFor,
    setLog: (next) => {
      log = next;
    },
    lastSwap: () => lastSwap,
  };
  const test = inputs.boot.test ? await (await import('./xrTest')).createXrTest(core) : null;
  const published: XrOptions = {
    support,
    views: { vr: ['lifeSize', 'tabletop'], ar: ['lifeSize', 'tabletop'] },
    content: () => ({ anchor: [0, 0, 0], facing: 0 }),
    numbers: { standBack: 1.8, tabletopScale: 0.15 },
    arShow: 'characters',
    overlay: document.body,
    buttons: { container: inputs.ui.roomSlot },
    obstacles: () => [[0, 0, 0]],
    caption: captionLines,
    // No settings on a published page (the test furniture lays its levers over this with ?xrtest=1).
    levers: false,
    busy,
    // The sound resumed on the Enter VR press (no prompt: a permission prompt on this press eats the press on a
    // Quest, and the view never starts); the lookup read again for the levels it names now.
    beforeEnter: async () => {
      const audioService = bound?.engine.get('audio');
      if (audioService) {
        try {
          // never the button held up by the sound: a resume that does not answer within 1.5 s finishes by itself
          await Promise.race([
            audioService.context.resume(),
            new Promise<void>((resolve) => setTimeout(resolve, 1500)),
          ]);
          log('audio-output', { state: audioService.context.state });
        } catch (e) {
          log('audio-output', {
            state: 'failed',
            message: e instanceof Error ? e.message : String(e),
          });
        }
      }
      void settleAtEntry();
    },
    // Inside the headset the page is unseen: its talk button goes on the floating panel ("Talk", "Stop" while the
    // conversation is open), the one press the page has; Leave is the module's own.
    panel: ui.offersTalk
      ? [
          {
            id: 'talk',
            label: () => ui.talkWords(),
            primary: true,
            disabled: () => !ui.talkEnabled(),
            onPress: () => {
              ui.pressTalk();
            },
          },
        ]
      : [],
  };
  const xrModule = xr({ ...published, ...(test?.options ?? {}) });
  const modules: EngineModule[] = [xrModule, xrLights(xrModule)];

  const part: VisitXr = {
    start,
    levels: () => detailLevels,
    detailNow: () => detailNow,
    modules,
    bridgeOptions(base) {
      const onLoadFailed = base.onLoadFailed;
      return {
        ...base,
        // On this path a server that does not answer is asked twice more (a second, then two seconds later): a
        // headset page's files come from a desk or a store that may be slow to wake. The base's page asks once.
        fetch: retryingFetch(base.fetch),
        // The runtime is sized for the heaviest level the page shows on this device, so a level swaps in place.
        webglCapacity: ({ points }) => {
          const capacity = capacityFor();
          return capacity > 0 ? Math.max(points, capacity) : points;
        },
        onLoadFailed: (info) => {
          log('character-load-failed', {
            entity: info.entity,
            bundleId: info.bundleId,
            message: info.message.slice(0, 200),
          });
          onLoadFailed?.(info);
        },
      };
    },
    bind(b) {
      bound = b;
      xrService = b.engine.get('xr');
      const service = xrService;
      // A page reloaded into this path on a press: the button is ready, and leaving puts the ordinary page back
      // (the base's drawing path, the mouth's inside, the 512 on a phone).
      const entering = inputs.boot.entering;
      if (entering !== null) {
        const returnToVisit = (): void => {
          forgetXrEntry(sessionStorageOrNull());
          location.reload();
        };
        // The room button itself turns mint and breathes (the stylesheet's `xr-ready`), and one clear prompt
        // covers the page: a browser needs a fresh tap after the reload to open the camera or a headset session
        // (otherwise the cube icon has to be hit twice with nothing to say why), so a tap anywhere is that tap: it
        // presses the room button for them.
        document.documentElement.classList.add('xr-ready');
        const prompt = document.createElement('button');
        prompt.type = 'button';
        prompt.className = 'page-enter';
        prompt.innerHTML =
          entering === 'ar'
            ? 'Tap to open your camera<small>She will stand in your room</small>'
            : 'Tap to enter VR<small>Put the headset on</small>';
        prompt.addEventListener('click', () => {
          // The tap is the user's gesture the browser wants: the view is asked for in it, as the room button asks.
          prompt.disabled = true;
          service.enter(entering).catch(() => {
            prompt.remove();
            // This reload skipped the ordinary place. Put it back if the camera view could not start.
            if (entering === 'ar') returnToVisit();
          });
        });
        document.body.append(prompt);
        service.on('start', () => {
          document.documentElement.classList.remove('xr-ready');
          prompt.remove();
        });
        service.on('end', returnToVisit);
      }
      // The module's buttons shaped by what they say (the room button round, Leave the close); the chip "Tap the
      // floor and she walks there" from her placing until her first walk; with a place, the contact shadow on the
      // real floor from her placing until the view ends (the studio's stage shows it from the start).
      ui.tagButtons();
      service.on('ready', () => {
        ui.tagButtons();
      });
      service.on('start', () => {
        ui.tagButtons();
      });
      service.on('placed', ({ view }) => {
        ui.tagButtons();
        if (service.mode === 'ar' && (view === 'lifeSize' || view === 'tabletop')) {
          ui.chip('Tap the floor and she walks there');
          b.shadow.setVisible(true);
        }
      });
      service.on('end', () => {
        ui.chip(null);
        ui.tagButtons();
        b.shadow.setVisible(b.whiteWorld);
      });
      // In a headset a page with no place gets a floor under the character (stage.ts).
      if (b.whiteWorld) {
        const made = headsetStage(b.engine);
        service.on('start', ({ mode }) => {
          made.setVisible(mode === 'vr');
        });
        service.on('end', () => {
          made.setVisible(false);
        });
      }
      // A headset asks for the microphone at the first press of the talk button, before the conversation opens (a
      // permission asked inside the view ends the view on a Quest: the person presses Enter VR again, once). A
      // phone's or a computer's page asks as the base's does, when the microphone starts.
      if (onHeadset)
        ui.prepareTalk(async () => {
          if (micGranted) return;
          if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
            log('mic-permission', { result: 'no secure page' });
            return;
          }
          try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            for (const track of stream.getTracks()) track.stop();
            micGranted = true;
            try {
              sessionStorage.setItem('visit-mic-granted', '1');
            } catch {
              // no storage
            }
            log('mic-permission', { result: 'granted', how: 'first press' });
          } catch (e: unknown) {
            const name = e instanceof Error ? e.name : String(e);
            log('mic-permission', { result: 'refused', name, how: 'first press' });
            ui.error(
              name === 'NotAllowedError'
                ? 'The microphone was refused. Allow it in the browser for this page, then press again. You can still type.'
                : `The microphone could not start (${name}). You can still type.`,
            );
          }
        });
      // The walk rule of the room and table views: once she stands in the room, a tap on the floor (a phone's ring,
      // a headset's trigger on the floor) sends her walking there through the engine's movement system, the same
      // road as the flat page's `tapSends: 'character'` (`sent.ts`); she arrives facing the person. A tap on her
      // moves nothing, and nor does a tap at her feet. The module's ring marks where she is going until she stops.
      /** Where she stands (her root joint over the floor) and how tall she is, scene metres; null before she stands. */
      const standing = (): { feet: [number, number, number]; height: number } | null => {
        const root = b.characters.jointOf(CHARACTER, 'root');
        if (root === null) return null;
        const head = b.characters.jointOf(CHARACTER, 'head');
        return {
          feet: [root.position.x, 0, root.position.z],
          height: (head ? head.position.y : 1.6) + 0.15,
        };
      };
      let marked = false;
      let markedAt = 0;
      service.on('press', (press) => {
        const s = standing();
        if (s === null) return;
        if (
          rayNearStanding(press.origin, press.direction, s.feet, s.height, TAP_ON_CHARACTER_RADIUS)
        ) {
          press.handled = true;
          log('tap-on-character', {});
        }
      });
      service.on('floor', (floor) => {
        floor.handled = true;
        const s = standing();
        if (
          s !== null &&
          Math.hypot(floor.point[0] - s.feet[0], floor.point[2] - s.feet[2]) < TAP_AT_FEET_RADIUS
        ) {
          log('tap-at-feet', {});
          return;
        }
        b.tell(
          `walkto:${floor.point[0].toFixed(3)},${floor.point[2].toFixed(3)},${floor.head[0].toFixed(3)},${floor.head[2].toFixed(3)}`,
        );
        service.mark(floor.point);
        marked = true;
        markedAt = performance.now();
        ui.chip(null);
        log('walk-sent', { to: [floor.point[0], floor.point[2]], from: s?.feet ?? null });
      });
      service.on('end', () => {
        marked = false;
      });
      // The first character standing: the safety net may count from here; a headset steps up to 256 once its frames
      // have held 90 % of the headset's rate for 5 s (never above 256 by itself).
      let heldFor = 0;
      let lastFrame = performance.now();
      b.engine.events.on('engine:frame', () => {
        const now = performance.now();
        const dt = Math.min(0.25, (now - lastFrame) / 1000);
        lastFrame = now;
        if (!characterReady && b.characters.entryOf(CHARACTER)?.ready === true)
          characterReady = true;
        // The goal ring goes when the walk has ended (the HUD's word, read once the game has had the line).
        if (marked && now - markedAt > 700 && !b.walking()) {
          marked = false;
          service.mark(null);
          log('walk-ended', { feet: standing()?.feet ?? null });
        }
        if (service.mode === null || service.stats.fps <= 0 || stepUpTo === null || swapping) {
          heldFor = 0;
          return;
        }
        const target = service.stats.rate ?? 72;
        heldFor = service.stats.fps >= 0.9 * target ? heldFor + dt : 0;
        if (heldFor >= 5) {
          const to = detailLevels.find((d) => d.src === stepUpTo);
          stepUpTo = null;
          if (to && to.level !== detailNow) {
            log('remembered-after-hold', {
              detail: to.level,
              heldS: 5,
              fps: Math.round(service.stats.fps),
            });
            void setDetail(to.level);
          }
        }
      });
      b.report.xr = {
        support,
        available: service.available,
        presenting: () => ({
          mode: service.mode,
          view: service.view,
          eyes: service.stats.eyes,
          fps: service.stats.fps,
          points: service.stats.points,
          tunnelOpen: service.tunnelOpen,
        }),
        enter: (mode: 'vr' | 'ar', view?: Parameters<XrService['enter']>[1]) =>
          service.enter(mode, view),
        exit: () => service.exit(),
        place: () => service.place(),
        // A tap on the ring's spot as a finger's is taken (the emulator has no finger): place, or send her walking.
        tap: () => service.tap(),
        walking: () => b.walking(),
        standing: () => standing(),
        // For a clean still: the rings' and the controllers' lasers' materials made invisible (the frame loop only
        // toggles `visible`).
        hideRings: () => {
          service.rig.traverse((object) => {
            const o = object as { name: string; material?: { visible: boolean } };
            if (['xr-reticle', 'xr-goal', 'xr-laser'].includes(o.name) && o.material)
              o.material.visible = false;
          });
        },
        // The walk halo as drawn now (shown, how strong), for a test.
        halo: () => {
          let found: { visible: boolean; opacity: number } | null = null;
          service.rig.traverse((object) => {
            const o = object as { name: string; visible: boolean; material?: { opacity: number } };
            if (o.name === 'xr-goal')
              found = { visible: o.visible, opacity: o.material?.opacity ?? 1 };
          });
          return found;
        },
        // The emulated controllers' lasers alone (a phone has none); the rings stay.
        hideLasers: () => {
          service.rig.traverse((object) => {
            const o = object as { name: string; material?: { visible: boolean } };
            if (o.name === 'xr-laser' && o.material) o.material.visible = false;
          });
        },
        panel: () => service.panelLayout(),
        panelAngles: () => service.panelAngles(),
        togglePanel: () => {
          service.togglePanel();
        },
        panelOpen: () => service.panelOpen,
        detail: () => detailNow,
        levels: () => detailLevels.map((d) => d.level),
        leftByItself: () => service.leftByItself,
        note: () => service.noteWords,
        busy,
        stats: () => service.stats,
        frame: () => b.engine.ctx.frameTiming,
        head: () => b.engine.camera.getWorldPosition(new Vector3()).toArray(),
        rigYaw: () => (service.rig.rotation.y * 180) / Math.PI,
      };
      // The same hooks under one name on every template, for the emulator rig (tools/xr-emu).
      (window as unknown as { __AOS_XR__?: unknown }).__AOS_XR__ = b.report.xr;
      test?.bind(b.report);
    },
    setDetail,
    busy,
    service: () => xrService,
    get log() {
      return log;
    },
    set log(next) {
      log = next;
    },
  };
  return part;
}

export { type TalkState as VisitTalkState };
