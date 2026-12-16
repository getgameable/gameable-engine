/**
 * `?light=`: a live relighting demo for the static splat.
 *
 * Four host lights (a sun, a spot, a lamp and a sky) are handed to the splat once, at load.
 * Everything after that is live and never rebuilds the shader: a light's colour, intensity and
 * on/off are three's own `Light` properties, which fork edit 13 samples into uniforms every
 * render, and the mix of captured against scene light is `setLightingWeights`. The panel and
 * its presets only ever write those.
 */
import { candleFlicker } from 'gameable/core';
import type { SplatEnvironmentLighting, SplatLightingWeights } from 'gameable/splat';
import { DirectionalLight, HemisphereLight, PointLight, SpotLight } from 'three/webgpu';
import type { Scene, Vector3 } from 'three/webgpu';

/** The presets, by the name `?light=` and the panel use. */
export const LIGHTING_PRESETS = ['captured', 'day', 'sunset', 'spot', 'lamp', 'candle'] as const;

/** One preset's name. */
export type LightingPresetName = (typeof LIGHTING_PRESETS)[number];

/** The four lights, by key. */
type LightKey = 'sun' | 'spot' | 'lamp' | 'sky';

/** One light's state in the panel. */
interface LightState {
  on: boolean;
  /** `#rrggbb`, sRGB, as a colour input gives it. */
  color: string;
  /** Multiplier on the light's base intensity, 0 to 2. */
  gain: number;
}

/** Everything the panel shows. */
interface DemoState {
  emissionWeight: number;
  diffuseWeight: number;
  wrap: number;
  /** Degrees above the horizon the sun and the spot sit at. */
  elevation: number;
  circling: boolean;
  flicker: boolean;
  lights: Record<LightKey, LightState>;
}

const off: LightState = { on: false, color: '#ffffff', gain: 1 };

/** The presets. Each is a whole state, so switching is instant and never depends on the last. */
const PRESETS: Record<LightingPresetName, DemoState> = {
  captured: {
    emissionWeight: 1,
    diffuseWeight: 0,
    wrap: 0.3,
    elevation: 50,
    circling: false,
    flicker: false,
    lights: { sun: off, spot: off, lamp: off, sky: off },
  },
  day: {
    emissionWeight: 0.15,
    diffuseWeight: 1,
    wrap: 0.3,
    elevation: 55,
    circling: true,
    flicker: false,
    lights: {
      sun: { on: true, color: '#fff3e0', gain: 1 },
      spot: off,
      lamp: off,
      sky: { on: true, color: '#bfd4ff', gain: 0.6 },
    },
  },
  sunset: {
    emissionWeight: 0.1,
    diffuseWeight: 1.2,
    wrap: 0.4,
    elevation: 8,
    circling: true,
    flicker: false,
    lights: {
      sun: { on: true, color: '#ff8a3d', gain: 1.1 },
      spot: off,
      lamp: off,
      sky: { on: true, color: '#7a5cff', gain: 0.35 },
    },
  },
  spot: {
    emissionWeight: 0.05,
    diffuseWeight: 1.2,
    wrap: 0.2,
    elevation: 40,
    circling: true,
    flicker: false,
    lights: {
      sun: off,
      spot: { on: true, color: '#ffffff', gain: 1 },
      lamp: off,
      sky: { on: true, color: '#3a4a7a', gain: 0.15 },
    },
  },
  lamp: {
    emissionWeight: 0.05,
    diffuseWeight: 1,
    wrap: 0.3,
    elevation: 30,
    circling: true,
    flicker: false,
    lights: {
      sun: off,
      spot: off,
      lamp: { on: true, color: '#ffbd78', gain: 1 },
      sky: { on: true, color: '#22304f', gain: 0.2 },
    },
  },
  candle: {
    emissionWeight: 0.03,
    diffuseWeight: 1,
    wrap: 0.4,
    elevation: 20,
    circling: false,
    flicker: true,
    lights: {
      sun: off,
      spot: off,
      lamp: { on: true, color: '#ff9a4a', gain: 0.8 },
      sky: { on: true, color: '#1a1f33', gain: 0.1 },
    },
  },
};

/** What `createLightingDemo` hands back. */
export interface LightingDemo {
  /** For the splat's `environmentLighting`: all four lights, once. */
  readonly lighting: SplatEnvironmentLighting;
  /**
   * Hand over the splat once it exists, so the panel can change its mix.
   *
   * @param target Anything with `setLightingWeights`: the fork's splat.
   */
  attach(target: { setLightingWeights(weights: SplatLightingWeights): void }): void;
  /**
   * Move and flicker the lights. Per frame; allocates nothing.
   *
   * @param elapsedSeconds Scene time.
   */
  advance(elapsedSeconds: number): void;
}

/**
 * Build the demo's lights, add them to the scene, and mount the panel.
 *
 * @param scene The engine scene; the lights join it, as a game's would.
 * @param center The splat's centre.
 * @param radius The splat's bounding radius.
 * @param preset The preset to start from.
 * @returns The lighting options, the splat hand-over and the per-frame update.
 */
export function createLightingDemo(
  scene: Scene,
  center: Vector3,
  radius: number,
  preset: LightingPresetName,
): LightingDemo {
  const reach = radius * 1.2;
  // Point and spot lights fall off with the square of distance: about 3 irradiance at the centre.
  const candela = 3 * reach * reach;
  const lights = {
    sun: new DirectionalLight(0xffffff, 3),
    spot: new SpotLight(0xffffff, candela * 1.5, 0, Math.PI / 7, 0.4, 2),
    lamp: new PointLight(0xffffff, candela, 0, 2),
    sky: new HemisphereLight(0xffffff, 0x30302c, 1.5),
  };
  const base: Record<LightKey, number> = {
    sun: 3,
    spot: candela * 1.5,
    lamp: candela,
    sky: 1.5,
  };
  lights.sun.target.position.copy(center);
  lights.spot.target.position.copy(center);
  scene.add(
    lights.sun,
    lights.sun.target,
    lights.spot,
    lights.spot.target,
    lights.lamp,
    lights.sky,
  );

  const state = clone(PRESETS[preset]);
  let splat: { setLightingWeights(weights: SplatLightingWeights): void } | null = null;
  let azimuth = 0;
  let lastSeconds = 0;

  /** Push the state into the lights and the splat. Uniform writes only. */
  function apply(): void {
    for (const key of ['sun', 'spot', 'lamp', 'sky'] as const) {
      const light = lights[key];
      const s = state.lights[key];
      light.visible = s.on;
      light.color.set(s.color);
      light.intensity = base[key] * s.gain;
    }
    splat?.setLightingWeights({
      emissionWeight: state.emissionWeight,
      diffuseWeight: state.diffuseWeight,
      wrap: state.wrap,
    });
  }

  const panel = mountPanel(
    state,
    preset,
    (name) => {
      Object.assign(state, clone(PRESETS[name]));
      panel.refresh();
      apply();
    },
    apply,
  );
  apply();

  return {
    lighting: {
      // No probe: the four lights are all the light the demo adds.
      radianceSH: Array.from({ length: 9 }, () => [0, 0, 0] as const),
      directionalLights: [lights.sun],
      spotLights: [lights.spot],
      pointLights: [lights.lamp],
      hemisphereLights: [lights.sky],
      emissionWeight: state.emissionWeight,
      diffuseWeight: state.diffuseWeight,
      wrap: state.wrap,
    },
    attach(target) {
      splat = target;
      apply();
    },
    advance(elapsedSeconds) {
      if (state.circling) azimuth += (elapsedSeconds - lastSeconds) * 0.5;
      lastSeconds = elapsedSeconds;
      const elevation = (state.elevation * Math.PI) / 180;
      const x = Math.cos(elevation) * Math.sin(azimuth);
      const y = Math.sin(elevation);
      const z = Math.cos(elevation) * Math.cos(azimuth);
      lights.sun.position.set(center.x + x * reach, center.y + y * reach, center.z + z * reach);
      // The spot and the lamp circle opposite each other, so switching between them is visible.
      lights.spot.position.copy(lights.sun.position);
      lights.lamp.position.set(center.x - x * reach, center.y + y * reach, center.z - z * reach);
      lights.lamp.intensity =
        base.lamp * state.lights.lamp.gain * (state.flicker ? candleFlicker(elapsedSeconds, 0) : 1);
    },
  };
}

/**
 * A deep copy of a preset, so editing the panel never edits the preset.
 *
 * @param s The state.
 * @returns Its copy.
 */
function clone(s: DemoState): DemoState {
  return {
    ...s,
    lights: {
      sun: { ...s.lights.sun },
      spot: { ...s.lights.spot },
      lamp: { ...s.lights.lamp },
      sky: { ...s.lights.sky },
    },
  };
}

/**
 * The panel: presets, the mix, and each light. Writes into `state` and calls `onChange`.
 *
 * @param state The live state.
 * @param initial The preset `state` started as, shown selected.
 * @param onPreset Called with a preset's name.
 * @param onChange Called after any control changes `state`.
 * @returns `refresh`, which redraws the controls from `state` after a preset.
 */
function mountPanel(
  state: DemoState,
  initial: LightingPresetName,
  onPreset: (name: LightingPresetName) => void,
  onChange: () => void,
): { refresh(): void } {
  const root = document.createElement('div');
  root.id = 'lighting';
  root.className = 'gm-card glass';
  document.body.append(root);
  const refreshers: (() => void)[] = [];

  const caps = (text: string): void => {
    const el = document.createElement('div');
    el.className = 'caps';
    el.textContent = text;
    root.append(el);
  };

  caps('Presets');
  const presets = document.createElement('div');
  presets.className = 'chips';
  const presetChips = LIGHTING_PRESETS.map((name) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = name === initial ? 'gm-chip on' : 'gm-chip';
    chip.textContent = name.charAt(0).toUpperCase() + name.slice(1);
    chip.addEventListener('click', () => {
      for (const c of presetChips) c.classList.toggle('on', c === chip);
      onPreset(name);
    });
    presets.append(chip);
    return chip;
  });
  root.append(presets);

  caps('Mix');
  const slider = (
    label: string,
    min: number,
    max: number,
    get: () => number,
    set: (v: number) => void,
    parent: HTMLElement = root,
  ): void => {
    const row = document.createElement('label');
    row.className = 'row';
    const name = document.createElement('span');
    name.textContent = label;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = '0.01';
    const value = document.createElement('output');
    const show = (): void => {
      input.value = String(get());
      value.textContent = get().toFixed(2);
    };
    input.addEventListener('input', () => {
      set(Number(input.value));
      value.textContent = Number(input.value).toFixed(2);
      onChange();
    });
    row.append(name, input, value);
    parent.append(row);
    refreshers.push(show);
    show();
  };
  slider(
    'Captured light',
    0,
    1,
    () => state.emissionWeight,
    (v) => (state.emissionWeight = v),
  );
  slider(
    'Scene lights',
    0,
    2,
    () => state.diffuseWeight,
    (v) => (state.diffuseWeight = v),
  );
  slider(
    'Wrap',
    0,
    1,
    () => state.wrap,
    (v) => (state.wrap = v),
  );
  slider(
    'Elevation',
    0,
    90,
    () => state.elevation,
    (v) => (state.elevation = v),
  );

  const toggle = (
    label: string,
    get: () => boolean,
    set: (v: boolean) => void,
    parent: HTMLElement,
  ): void => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'gm-chip';
    chip.textContent = label;
    const show = (): void => {
      chip.classList.toggle('on', get());
    };
    chip.addEventListener('click', () => {
      set(!get());
      show();
      onChange();
    });
    parent.append(chip);
    refreshers.push(show);
    show();
  };
  const motion = document.createElement('div');
  motion.className = 'chips';
  toggle(
    'Circling',
    () => state.circling,
    (v) => (state.circling = v),
    motion,
  );
  toggle(
    'Flicker',
    () => state.flicker,
    (v) => (state.flicker = v),
    motion,
  );
  root.append(motion);

  const names: Record<LightKey, string> = { sun: 'Sun', spot: 'Spot', lamp: 'Lamp', sky: 'Sky' };
  for (const key of ['sun', 'spot', 'lamp', 'sky'] as const) {
    caps(names[key]);
    const head = document.createElement('div');
    head.className = 'chips';
    toggle(
      'On',
      () => state.lights[key].on,
      (v) => (state.lights[key].on = v),
      head,
    );
    const color = document.createElement('input');
    color.type = 'color';
    color.addEventListener('input', () => {
      state.lights[key].color = color.value;
      onChange();
    });
    refreshers.push(() => {
      color.value = state.lights[key].color;
    });
    color.value = state.lights[key].color;
    head.append(color);
    root.append(head);
    slider(
      'Intensity',
      0,
      2,
      () => state.lights[key].gain,
      (v) => (state.lights[key].gain = v),
    );
  }

  return {
    refresh() {
      for (const r of refreshers) r();
    },
  };
}
