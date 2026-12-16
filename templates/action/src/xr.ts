/**
 * The headset part of the action template, loaded only on the lighter path (`xrBoot` in main.ts: a headset, or a
 * person who pressed the button): the tabletop view first (the whole room on a table ahead, the natural port of
 * this game), life-size second; the content is the heroes' row while choosing and the room while playing. The test
 * fittings this template carries (GUIDE rule 13): the headset-to-desk log, the levers on the panel (Speed-up,
 * Lighter drawing, Both eyes at once, Turning), the one-button speed test, a way back to the start page.
 */
import type { Engine, EngineModule } from 'gameable/core';
import type { CharacterBridge } from 'gameable/host/characters';
import { xr, xrLights, type LeverId, type XrService, type XrView } from 'gameable/xr';
import {
  forgetXrEntry,
  sessionStorageOrNull,
  type XrBoot,
  type XrSupport,
} from 'gameable/xr/support';
import {
  FILL_PRESET_NAMES,
  FILL_PRESETS,
  SKIN_PRESET_NAMES,
  SKIN_PRESETS,
  type WebglFillPreset,
  type WebglSkinPreset,
} from 'gameable/character';
import { Vector3 } from 'three/webgpu';

import { ROOM } from './room';

/** The test rig's hooks (`window.__AOS_XR__`). */
export interface ActionXrHooks {
  presenting: () => {
    mode: string | null;
    view: string;
    eyes: number;
    fps: number;
    points: number;
    tunnelOpen: number;
  };
  enter: (mode: 'vr' | 'ar', view?: XrView) => Promise<void>;
  exit: () => Promise<void>;
  place: () => boolean;
  panel: () => { id: string; label: string; position: [number, number, number] }[];
  panelAngles: () => {
    id: string;
    label: string;
    below: number;
    side: number;
    left: number;
    right: number;
  }[];
  levers: () => Record<string, string>;
  setLever: (id: LeverId, setting: string) => Promise<boolean>;
  turnMode: () => 'smooth' | 'steps';
  runSpeedTest: () => Promise<unknown>;
  leftByItself: () => string | null;
  togglePanel: () => void;
  panelOpen: () => boolean;
  head: () => [number, number, number];
  rigYaw: () => number;
}

/** The part: its engine modules, a bind once the engine exists, and the phase's word. */
export interface ActionXr {
  modules: EngineModule[];
  /** Once the engine exists: the service, the rig's hooks. */
  bind(engine: Engine): ActionXrHooks;
  /** The game's phase changed (choosing, playing): the view follows it. */
  phaseChanged(): void;
}

/**
 * Make the part.
 *
 * @param inputs The browser's answer, the boot, the page's query, the game's phase and the character bridge
 *   (made after the engine), for the levers.
 * @returns The part.
 */
export function createActionXr(inputs: {
  support: XrSupport;
  boot: XrBoot;
  query: URLSearchParams;
  phase: () => string;
  characters: () => CharacterBridge | null;
}): ActionXr {
  const { support, query } = inputs;
  let xrService: XrService | null = null;
  // The Speed-up lever (the fallback skin's presets) reaches every character present through the bridge, made
  // after the engine; a switch that did not take (the options not in force) falls back to 'as is' by the lever's
  // own guard.
  const ENTITIES_FOR_XR = Array.from({ length: 16 }, (_, i) => i + 1);
  let skinNow: WebglSkinPreset = SKIN_PRESET_NAMES[0];
  let fillNow: WebglFillPreset = FILL_PRESET_NAMES[0];
  const skinOptions = (): Record<string, unknown> => ({
    ...SKIN_PRESETS[skinNow],
    ...FILL_PRESETS[fillNow],
  });
  const skinPreset = (preset: string): void => {
    if (!(preset in SKIN_PRESETS)) return;
    skinNow = preset as WebglSkinPreset;
    for (const entity of ENTITIES_FOR_XR)
      inputs.characters()?.entryOf(entity)?.runtime?.setSkinOptions?.(skinOptions());
  };
  const skinTook = (preset: string): boolean => {
    const wanted = SKIN_PRESETS[preset as WebglSkinPreset];
    for (const entity of ENTITIES_FOR_XR) {
      const st = (
        inputs.characters()?.entryOf(entity)?.runtime as
          { stats?: { skinOptions?: { skin?: string; shBands?: number } } } | null | undefined
      )?.stats;
      if (
        st?.skinOptions &&
        (st.skinOptions.skin !== wanted.skin || st.skinOptions.shBands !== wanted.shBands)
      )
        return false;
    }
    return true;
  };
  // The Lighter drawing lever (the fallback skin's fill presets), with the Speed-up preset on every character.
  const fillPreset = (preset: string): void => {
    if (!(preset in FILL_PRESETS)) return;
    fillNow = preset as WebglFillPreset;
    skinPreset(skinNow);
  };
  const fillTook = (preset: string): boolean => {
    const wanted = FILL_PRESETS[preset as WebglFillPreset];
    for (const entity of ENTITIES_FOR_XR) {
      const st = (
        inputs.characters()?.entryOf(entity)?.runtime as
          | {
              stats?: {
                skinOptions?: {
                  extentSigma?: number;
                  minContribution?: number;
                  drawScale?: number;
                };
              };
            }
          | null
          | undefined
      )?.stats;
      if (!st?.skinOptions) continue;
      const o = st.skinOptions;
      if (
        o.extentSigma !== wanted.extentSigma ||
        o.minContribution !== wanted.minContribution ||
        o.drawScale !== wanted.drawScale
      )
        return false;
    }
    return true;
  };
  /** The way back: the test start page this page was opened from (another port of this desk), else the usual one. */
  const startPage = (): string => {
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
  };
  const service = (): XrService => {
    if (xrService === null) throw new Error('the headset part is not bound yet');
    return xrService;
  };
  const xrModule = xr({
    support,
    views: { vr: ['tabletop', 'lifeSize'], ar: ['tabletop', 'lifeSize'] },
    content: () =>
      inputs.phase() === 'play'
        ? { anchor: [0, 0, (ROOM.near + ROOM.far) / 2], facing: 0 }
        : { anchor: [0, 0, 0], facing: 0 },
    numbers: { standBack: 1.4, tabletopScale: 0.03, tableHeight: 0.75 },
    telemetry: { url: `${import.meta.env.BASE_URL}xr-log`, page: 'action' },
    back: { href: startPage(), words: 'Back to the tests' },
    leversRemember: 'xr-levers:action',
    // The headset's start (from the Quest 2's numbers): Speed-up 1 and Lighter drawing tighter; the tab's own
    // choices win.
    leversStart:
      support.device === 'headset' ? { skin: 'one pass', fill: 'tighter 1.7' } : undefined,
    levers: {
      onPanel: ['draw', 'foveation', 'turn', 'skin', 'fill', 'eyes'],
      skin: { presets: SKIN_PRESET_NAMES, set: skinPreset, check: skinTook },
      fill: { presets: FILL_PRESET_NAMES, set: fillPreset, check: fillTook },
    },
    speedTest: {
      steps: [
        {
          label: 'Speed-up off',
          apply: () =>
            service()
              .setLever('skin', 'as is')
              .then(() => undefined),
        },
        {
          label: 'Speed-up 1',
          apply: () =>
            service()
              .setLever('skin', 'one pass')
              .then(() => undefined),
        },
        {
          label: 'Speed-up 2',
          apply: () =>
            service()
              .setLever('skin', 'sorted stream')
              .then(() => undefined),
        },
        {
          label: 'Lighter drawing tighter',
          apply: async () => {
            await service().setLever('skin', 'as is');
            await service().setLever('fill', FILL_PRESET_NAMES[1] ?? FILL_PRESET_NAMES[0]);
          },
        },
        {
          label: 'Both eyes at once on',
          apply: () =>
            service()
              .setLever('eyes', 'one pass')
              .then(() => undefined),
        },
      ],
      reset: async () => {
        skinPreset(SKIN_PRESET_NAMES[0]);
        fillPreset(FILL_PRESET_NAMES[0]);
        await service().setLever('eyes', 'two passes');
      },
    },
    arShow: 'all',
    // The frames card is on while the headset work is proven on devices; `?readout=0` hides it.
    readout: query.get('readout') !== '0',
  });
  return {
    // The lights module after the game's own: a table view's scale would brighten every point light.
    modules: [xrModule, xrLights(xrModule)],
    bind(engine) {
      const s = engine.get('xr');
      xrService = s;
      // A page reloaded into this path on a press: the button is ready, and leaving puts the ordinary page back.
      if (inputs.boot.entering !== null) {
        s.note(`Ready. Press ${inputs.boot.entering === 'vr' ? 'Enter VR' : 'View in your room'}.`);
        s.on('start', () => {
          s.note(null);
        });
        s.on('end', () => {
          forgetXrEntry(sessionStorageOrNull());
          location.reload();
        });
      }
      return {
        presenting: () => ({
          mode: s.mode,
          view: s.view,
          eyes: s.stats.eyes,
          fps: s.stats.fps,
          points: s.stats.points,
          tunnelOpen: s.tunnelOpen,
        }),
        enter: (mode, view) => s.enter(mode, view),
        exit: () => s.exit(),
        place: () => s.place(),
        panel: () => s.panelLayout(),
        panelAngles: () => s.panelAngles(),
        levers: () => s.levers(),
        setLever: (id, setting) => s.setLever(id, setting),
        turnMode: () => s.turnMode,
        runSpeedTest: () => s.runSpeedTest(),
        leftByItself: () => s.leftByItself,
        togglePanel: () => {
          s.togglePanel();
        },
        panelOpen: () => s.panelOpen,
        head: () => engine.camera.getWorldPosition(new Vector3()).toArray(),
        rigYaw: () => (s.rig.rotation.y * 180) / Math.PI,
      };
    },
    phaseChanged() {
      // The headset or room view follows the phase: the heroes' row, then the room on the table.
      if (xrService?.presenting) xrService.setView(xrService.view);
    },
  };
}
