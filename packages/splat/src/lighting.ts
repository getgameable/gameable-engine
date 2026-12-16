/**
 * A game's lighting from its settings (`settings.json`'s `lighting`, the SDK's `LightingSettings`):
 * one set of three lights that lights the place's gaussians, the exported characters and the
 * triangle meshes alike, so the three always agree.
 *
 * A style names the look; anything written beside it overrides the style's own value. The lights
 * are made once (a sun, two side lights, a sky, the lamps) and stay: switching style, moving the
 * sun or dimming a lamp writes their numbers and rebuilds nothing. Only a change in the lamps'
 * number or kinds rebuilds the places' lighting.
 */
import { candleFlicker } from '@gameable/core';
import type {
  LightingAutoSettings,
  LightingLampSettings,
  LightingQuality,
  LightingSettings,
  LightingStyle,
} from '@gameable/sdk';
import {
  Box3,
  Color,
  DirectionalLight,
  HemisphereLight,
  Matrix4,
  PointLight,
  Sphere,
  SpotLight,
  Vector3,
} from 'three/webgpu';
import type { Object3D, StorageBufferAttribute, WebGPURenderer } from 'three/webgpu';

import { releaseStorageAttribute } from './backendBuffers.js';
import {
  DARK_RADIANCE_SH,
  type SplatLightingRecipe,
  type SplatRecipeLight,
} from './bakedLighting.js';
import { createSplatBaker, type SplatBaker } from './bakeWorker.js';
import { anglesFromDirection, strengthOf, type KeyLightEstimate } from './keyLight.js';
import { lightProbesOf, type LightProbeGridData } from './lightProbeGrid.js';
import {
  MAX_SHADOW_SOURCES,
  MAX_SHADOW_TILES,
  setShadowSourcesOf,
  shadowSourcesOf,
  shadowSourceTiles,
  type SplatShadowSource,
} from './shadowSources.js';
import { defaultShadowQuality, type ShadowDeviceHints, type ShadowQuality } from './shadows.js';
import { splatAssetOf, type SplatAsset } from './static.js';
import type { AnimatedGaussianSplat } from './three-fork/AnimatedGaussianSplat.js';

/** One far light of a style: colour, strength and where it stands in the sky, degrees. */
export interface StyleFarLight {
  readonly color: string;
  readonly intensity: number;
  readonly elevation: number;
  readonly azimuth: number;
}

/** What a style sets. */
export interface LightingStyleRecipe {
  /** The key light, or null for none. */
  readonly sun: StyleFarLight | null;
  /** Side lights beside the key (neon's two colours), at most two. */
  readonly sides: readonly StyleFarLight[];
  /** The light from all round. */
  readonly sky: { readonly color: string; readonly ground: string; readonly intensity: number };
  /** The share of the captured light kept, and how strongly the added lights light the place. */
  readonly place: { readonly captured: number; readonly relight: number };
  /** How far light wraps past a surface's edge, on the place and the characters. */
  readonly wrap: number;
  /** A lamp's colour when the lamp names none. */
  readonly lamp: string;
  /** How dark a lamp's shadow is, 0 to 1. */
  readonly lampShadow: number;
}

/** Every style, by name. */
export const LIGHTING_STYLES: Readonly<Record<LightingStyle, LightingStyleRecipe>> = {
  captured: {
    sun: null,
    sides: [],
    // Lights only the meshes (and the characters' fill): the place keeps its capture alone.
    sky: { color: '#d8dce4', ground: '#3a3834', intensity: 1.2 },
    place: { captured: 1, relight: 0 },
    wrap: 0.3,
    lamp: 'warm',
    lampShadow: 0.6,
  },
  daylight: {
    sun: { color: '#fff3e0', intensity: 2.1, elevation: 55, azimuth: 35 },
    sides: [],
    sky: { color: '#bfd4ff', ground: '#30302c', intensity: 1.4 },
    place: { captured: 0.8, relight: 0.4 },
    wrap: 0.3,
    lamp: 'warm',
    lampShadow: 0.5,
  },
  'golden-hour': {
    sun: { color: '#ff9a4a', intensity: 2.4, elevation: 9, azimuth: 70 },
    sides: [],
    sky: { color: '#8a78d8', ground: '#3a2a1e', intensity: 0.7 },
    place: { captured: 0.35, relight: 1 },
    wrap: 0.4,
    lamp: 'warm',
    lampShadow: 0.6,
  },
  overcast: {
    sun: null,
    sides: [],
    sky: { color: '#dde3ea', ground: '#4a4a46', intensity: 2 },
    place: { captured: 0.6, relight: 0.6 },
    wrap: 0.5,
    lamp: 'white',
    lampShadow: 0.4,
  },
  night: {
    sun: { color: '#9fb4ff', intensity: 0.35, elevation: 40, azimuth: -30 },
    sides: [],
    sky: { color: '#1a2340', ground: '#05060a', intensity: 0.45 },
    place: { captured: 0.12, relight: 1 },
    wrap: 0.35,
    lamp: 'warm',
    lampShadow: 0.75,
  },
  studio: {
    sun: { color: '#ffffff', intensity: 2.6, elevation: 35, azimuth: 45 },
    sides: [],
    sky: { color: '#ffffff', ground: '#808080', intensity: 1.2 },
    place: { captured: 0.5, relight: 0.7 },
    wrap: 0.3,
    lamp: 'white',
    lampShadow: 0.5,
  },
  noir: {
    sun: { color: '#ffffff', intensity: 3, elevation: 25, azimuth: 60 },
    sides: [],
    sky: { color: '#20242c', ground: '#000000', intensity: 0.15 },
    place: { captured: 0.08, relight: 1.3 },
    wrap: 0.1,
    lamp: 'white',
    lampShadow: 0.9,
  },
  neon: {
    sun: null,
    sides: [
      { color: '#ff2bd6', intensity: 1.6, elevation: 15, azimuth: 90 },
      { color: '#21e6ff', intensity: 1.6, elevation: 15, azimuth: -90 },
    ],
    sky: { color: '#2a1050', ground: '#050010', intensity: 0.3 },
    place: { captured: 0.15, relight: 1 },
    wrap: 0.3,
    lamp: 'magenta',
    lampShadow: 0.7,
  },
};

/** The colours a setting may name, as `#rrggbb` (sRGB). */
export const LIGHTING_COLORS: Readonly<Record<string, string>> = {
  white: '#ffffff',
  warm: '#ffbd78',
  cool: '#cfe0ff',
  candle: '#ff9a4a',
  moon: '#9fb4ff',
  red: '#ff3030',
  orange: '#ff8a30',
  yellow: '#ffe14a',
  green: '#3cff6a',
  cyan: '#21e6ff',
  blue: '#3a6cff',
  purple: '#9a4aff',
  pink: '#ff7ac8',
  magenta: '#ff2bd6',
};

/** What a quality turns on, decided once for the player's device. */
export interface LightingQualityPlan {
  /** The shadows' level. */
  readonly shadows: ShadowQuality;
  /** Lamps given `shadows: true` cast them. */
  readonly lampShadows: boolean;
  /** Splat props named in `shadows.casters` cast. */
  readonly splatCasters: boolean;
  /** How many lamps light the place's gaussians (the characters and the meshes take them all). */
  readonly placeLamps: number;
  /** Savings (`settings.auto`): the place's light baked in rather than lit every frame. */
  readonly bakePlace: boolean;
  /** Savings: a fixed set of lamps in the scene, so a lamp added or taken away rebuilds nothing. */
  readonly lampSlots: boolean;
}

/**
 * What a quality turns on. `high` and `low` are fixed; `auto` follows the device as the shadows'
 * own level does: a computer gets `high`, a phone the simple shadows and eight lamps on the place,
 * a phone with 2 GB of memory or less `low`. `auto` also makes every saving `settings.auto`
 * leaves on; `high` makes none and `low` makes them all.
 *
 * @param quality The setting.
 * @param hints What is known about the device; the browser is asked for anything missing.
 * @param auto The savings `auto` makes, each on unless false.
 * @returns What is on.
 *
 * @example
 * ```ts
 * import { lightingQualityPlan } from 'gameable/splat';
 *
 * console.log(lightingQualityPlan('low').placeLamps); // 4
 * ```
 */
export function lightingQualityPlan(
  quality: LightingQuality = 'auto',
  hints: ShadowDeviceHints = {},
  auto: LightingAutoSettings = {},
): LightingQualityPlan {
  const high: LightingQualityPlan = {
    shadows: 'soft',
    lampShadows: true,
    splatCasters: true,
    placeLamps: 16,
    bakePlace: false,
    lampSlots: false,
  };
  const low: LightingQualityPlan = {
    shadows: 'contact',
    lampShadows: false,
    splatCasters: false,
    placeLamps: 4,
    bakePlace: true,
    lampSlots: true,
  };
  if (quality === 'high') return high;
  if (quality === 'low') return low;
  const savings = { bakePlace: auto.bakePlace !== false, lampSlots: auto.lampSlots !== false };
  const level = defaultShadowQuality(hints);
  if (level === 'soft') return { ...high, ...savings };
  if (level === 'simple')
    return { shadows: 'simple', lampShadows: false, splatCasters: true, placeLamps: 8, ...savings };
  return { ...low, ...savings };
}

/**
 * A colour setting as a three colour (linear).
 *
 * @param value `#rrggbb` or a name of {@link LIGHTING_COLORS}.
 * @returns The colour.
 * @throws {RangeError} For anything else.
 *
 * @example
 * ```ts
 * import { lightingColor } from 'gameable/splat';
 *
 * console.log(lightingColor('warm').getHexString()); // 'ffbd78'
 * ```
 */
export function lightingColor(value: string): Color {
  const hex = LIGHTING_COLORS[value] ?? value;
  if (!/^#[0-9a-fA-F]{6}$/.test(hex))
    throw new RangeError(`"${value}" is not a lighting colour: #rrggbb or a name`);
  return new Color(hex);
}

/** The settings with the style filled in: every number the lights take. */
export interface ResolvedLighting {
  readonly style: LightingStyle;
  readonly quality: LightingQualityPlan;
  readonly sun: StyleFarLight | null;
  readonly sides: readonly StyleFarLight[];
  readonly sky: {
    readonly color: string;
    readonly ground: string;
    readonly intensity: number;
  } | null;
  readonly place: { readonly captured: number; readonly relight: number };
  readonly wrap: number;
  readonly characters: {
    readonly wrap: number;
    readonly stored: number;
    readonly probes: boolean;
  } | null;
  readonly lamps: readonly LightingLampSettings[];
  readonly lampColor: string;
  readonly lampShadow: number;
  readonly shadows: ShadowQuality;
  readonly casters: readonly string[];
  readonly meshProbes: boolean;
}

/**
 * Fill the settings in from their style and quality.
 *
 * @param settings The `lighting` block, or nothing for the `captured` style.
 * @param hints The device, for `auto`.
 * @returns Every number the lights take.
 *
 * @example
 * ```ts
 * import { resolveLighting } from 'gameable/splat';
 *
 * const resolved = resolveLighting({ style: 'night', sun: { intensity: 0.2 } });
 * console.log(resolved.sun?.color, resolved.sun?.intensity); // '#9fb4ff' 0.2
 * ```
 */
export function resolveLighting(
  settings: LightingSettings = {},
  hints: ShadowDeviceHints = {},
): ResolvedLighting {
  const style = settings.style ?? 'captured';
  const recipe = LIGHTING_STYLES[style];
  const quality = lightingQualityPlan(settings.quality, hints, settings.auto);
  const sunBase = recipe.sun ?? { color: '#ffffff', intensity: 2, elevation: 50, azimuth: 35 };
  const sun =
    settings.sun === false
      ? null
      : settings.sun === undefined
        ? recipe.sun
        : { ...sunBase, ...settings.sun };
  const sky =
    settings.sky === false
      ? null
      : { ...recipe.sky, ...(settings.sky === undefined ? {} : settings.sky) };
  const wrap = recipe.wrap;
  const shadowSetting = settings.shadows?.quality ?? 'auto';
  const place = { ...recipe.place, ...settings.place };
  return {
    style,
    quality,
    sun,
    sides: recipe.sides,
    sky,
    place,
    wrap,
    characters:
      settings.characters === false
        ? null
        : {
            wrap,
            stored: 0,
            // The grid holds the captured light at full strength: a style that keeps less than
            // half of it (night, noir) would light the characters brighter than the place.
            probes: place.captured >= 0.5,
            ...settings.characters,
          },
    lamps: settings.lamps ?? [],
    lampColor: recipe.lamp,
    lampShadow: recipe.lampShadow,
    shadows: shadowSetting === 'auto' ? quality.shadows : shadowSetting,
    casters: settings.shadows?.casters ?? [],
    meshProbes: settings.meshProbes ?? true,
  };
}

/** The world's things, as `engine.get('world')` gives them: what `near` and `aim` look up. */
export interface LightingThings {
  /**
   * The thing some words name, or null.
   *
   * @param words What the setting says.
   */
  find(words: string): { readonly position: { x: number; y: number; z: number } } | null;
  /** Every thing, for the warning that lists what could have been meant. */
  readonly things?: readonly { readonly label?: string }[];
}

/** What {@link SceneLighting.lightCharacters} drives: the character bridge, or its two parts. */
export interface LightableCharacters {
  readonly lighting?: {
    set(
      light: {
        readonly suns?: readonly DirectionalLight[];
        readonly lamps?: readonly PointLight[];
        readonly ambient?: readonly [number, number, number];
        readonly wrap?: number;
        readonly stored?: number;
        readonly probes?: boolean;
      } | null,
    ): void;
  } | null;
  readonly shadows?: {
    setQuality(quality: ShadowQuality | 'auto'): void;
    setKeyLight(light: KeyLightEstimate | null): void;
    addCaster(object: Object3D): void;
    removeCaster(object: Object3D): void;
    addPlace(
      splat: AnimatedGaussianSplat,
      place?: {
        readonly sources?: readonly SplatShadowSource[];
        readonly lightProbes?: LightProbeGridData | null;
      },
    ): void;
    removePlace(splat: AnimatedGaussianSplat): void;
  } | null;
}

/** What {@link createSceneLighting} takes. */
export interface SceneLightingOptions {
  /** Where the lights go: the engine's scene. */
  readonly scene: Object3D;
  /** The `lighting` block. */
  readonly settings?: LightingSettings;
  /** The world's things, for lamps placed `near` one. */
  readonly things?: LightingThings | null;
  /**
   * The splat props by asset id, for `shadows.casters`: the objects drawn from that asset.
   *
   * @param id The asset id.
   */
  readonly objectsOf?: (id: string) => readonly Object3D[];
  /** The device, for `auto`. */
  readonly hints?: ShadowDeviceHints;
  /** Where a setting that cannot be followed is said. Defaults to `console.warn`. */
  readonly warn?: (message: string) => void;
  /**
   * The renderer, to free a replaced bake's graphics memory (`settings.auto.bakePlace`). Without
   * it each bake after the first keeps the last one's buffer on the card (4 bytes a gaussian).
   */
  readonly renderer?: WebGPURenderer;
  /**
   * Milliseconds to wait after a change before baking again, drawing the place live meanwhile:
   * for a page whose controls change the lighting many times a second (a bake of a million and a
   * half gaussians takes about half a second). 0, the default, bakes at once.
   */
  readonly bakeDelayMs?: number;
  /**
   * Where the bakes run. Defaults to a worker of its own when the page can start one
   * (`createSplatBaker`), else the page's thread; pass one to share it, and dispose it yourself.
   */
  readonly baker?: SplatBaker;
}

/** How a place is drawn now: its lights baked in, or lit every frame. */
export type PlaceLightingMode = 'baked' | 'live' | 'baking';

/** The lighting in force. */
export interface SceneLighting {
  /** The `lighting` block in force, as it was given (`set` changes it). */
  readonly settings: LightingSettings;
  /** The settings, filled in from the style. */
  readonly resolved: ResolvedLighting;
  /** The key light (intensity 0 when the style has none). */
  readonly sun: DirectionalLight;
  /** The side lights. */
  readonly sides: readonly DirectionalLight[];
  /** The sky. */
  readonly sky: HemisphereLight;
  /** The lamps, in the settings' order. */
  readonly lamps: readonly (PointLight | SpotLight)[];
  /**
   * Light a place's gaussians with these lights (its captured light mixed as the settings say).
   * A place drawn with a bake (`bakedLighting`) is someone's hand-lit prop: leave it out.
   *
   * @param place The place.
   */
  lightPlace(place: AnimatedGaussianSplat): void;
  /**
   * Stop lighting a place (it left the scene): its waiting bake dropped, its replaced bake
   * freed, its shadow sources given back as its own file had them. It keeps what it draws now.
   *
   * @param place A place given to `lightPlace`.
   */
  forgetPlace(place: AnimatedGaussianSplat): void;
  /**
   * How a place is drawn now.
   *
   * @param place A place given to `lightPlace`.
   * @returns `baked`, `live`, `baking` (a bake on its way; it draws as before until it
   * lands), or null for a place not lit here.
   */
  modeOf(place: AnimatedGaussianSplat): PlaceLightingMode | null;
  /** Milliseconds the last bake took (0 before the first). */
  readonly bakeMs: number;
  /**
   * Light the exported characters, aim their shadows and hand over the casters.
   *
   * @param characters The character bridge.
   */
  lightCharacters(characters: LightableCharacters): void;
  /**
   * Change the lighting live. The same lamps (number and kinds) write numbers only; other lamps
   * rebuild the places' lighting once.
   *
   * @param settings The new `lighting` block.
   */
  set(settings: LightingSettings): void;
  /** Look the lamps' `near` and `aim` up again: call it once the world's things are in. */
  relocate(): void;
  /**
   * Flicker the lamps that flicker. Per frame; allocates nothing.
   *
   * @param seconds Scene time.
   */
  update(seconds: number): void;
  /** Take the lights out of the scene and leave the places and characters as they were. */
  dispose(): void;
}

/**
 * A lamp's candela for a setting's `intensity`: the given irradiance (3 at 1) at half its range.
 *
 * @param intensity
 * @param range
 */
const candela = (intensity: number, range: number): number => 0.75 * intensity * range * range;

/** Metres a far light stands from what it lights (its direction is all that counts). */
const FAR = 50;

/**
 * Light a scene from a game's `lighting` settings.
 *
 * @param options The scene, the settings and what `near` looks up.
 * @returns The lighting, to light the places and the characters with.
 *
 * @example
 * ```ts
 * import { createSceneLighting } from 'gameable/splat';
 *
 * const lighting = createSceneLighting({ scene: engine.scene, settings: { style: 'golden-hour' } });
 * lighting.lightPlace(engine.get('splat').add('env.arena') as never);
 * if (characters) lighting.lightCharacters(characters);
 * ```
 */
export function createSceneLighting(options: SceneLightingOptions): SceneLighting {
  const say =
    options.warn ??
    ((message: string) => {
      console.warn(message);
    });
  // Each message once: a style switched ten times names the same missing door once.
  const said = new Set<string>();
  const warn = (message: string): void => {
    if (said.has(message)) return;
    said.add(message);
    say(message);
  };
  const scene = options.scene;
  let settings: LightingSettings = options.settings ?? {};
  let resolved = resolveLighting(settings, options.hints);

  const sun = new DirectionalLight(0xffffff, 0);
  sun.name = 'lighting: sun';
  const sides = [new DirectionalLight(0xffffff, 0), new DirectionalLight(0xffffff, 0)];
  sides.forEach((side, i) => (side.name = `lighting: side ${String(i + 1)}`));
  const sky = new HemisphereLight(0xffffff, 0x000000, 0);
  sky.name = 'lighting: sky';
  scene.add(sun, sun.target, sky, ...sides, ...sides.map((side) => side.target));

  let lamps: (PointLight | SpotLight)[] = [];
  /**
   * With `lampSlots`: every lamp kept in the scene, the settings' lamps taken from these in
   * order and the rest dark. They grow in steps and never shrink while the lighting lives.
   */
  let bulbSlots: PointLight[] = [];
  let spotSlots: SpotLight[] = [];
  /** Each lamp's own intensity before a flicker. */
  let lampBase: number[] = [];
  const places: AnimatedGaussianSplat[] = [];
  const modes = new Map<AnimatedGaussianSplat, PlaceLightingMode>();
  /** The recipe each baked place was baked from, as JSON: the same recipe is not baked twice. */
  const bakedFrom = new Map<AnimatedGaussianSplat, string>();
  /** A bake waiting for the changes to stop (`bakeDelayMs`). */
  const waiting = new Map<AnimatedGaussianSplat, ReturnType<typeof setTimeout>>();
  /**
   * Each place's replaced bake, freed at its next bake or at `dispose`: by then no frame reads it
   * (the frame in flight when it was replaced might).
   */
  const replacedBakes = new Map<AnimatedGaussianSplat, StorageBufferAttribute>();
  /**
   * The bake each place wants next, by its recipe's key: the latest wins. A place has at most one
   * bake running (`running`); a newer want sends one more when it lands.
   */
  const wanted = new Map<
    AnimatedGaussianSplat,
    { key: string; recipe: SplatLightingRecipe; asset: SplatAsset }
  >();
  const running = new Set<AnimatedGaussianSplat>();
  /** Made on the first bake, unless the options gave one. */
  let baker: SplatBaker | null = options.baker ?? null;
  let disposed = false;
  let bakeMs = 0;
  /** A place's own shadow sources (its `.shadows.json`), before any lamp's were added. */
  const ownSources = new WeakMap<AnimatedGaussianSplat, readonly SplatShadowSource[]>();
  let characters: LightableCharacters | null = null;
  let casters: Object3D[] = [];

  /**
   * A place's bounds in its own space: its asset's (the gaussians' centres), else its geometry's.
   *
   * @param place The place.
   * @returns The sphere, or null.
   */
  const sphereOf = (place: AnimatedGaussianSplat): Sphere | null =>
    splatAssetOf(place)?.boundingSphere ??
    (place.geometry as { boundingSphere?: Sphere | null } | undefined)?.boundingSphere ??
    null;

  /** The places' middle, for far lights and `near: 'centre'`. */
  const centre = (): Vector3 => {
    const box = new Box3();
    const sphere = new Sphere();
    for (const place of places) {
      const bounds = sphereOf(place);
      if (bounds === null) continue;
      place.updateWorldMatrix(true, false);
      sphere.copy(bounds).applyMatrix4(place.matrixWorld);
      box.expandByPoint(sphere.center);
    }
    return box.isEmpty() ? new Vector3() : box.getCenter(new Vector3());
  };

  /**
   * A world point for a lamp's `near` or `aim` words.
   *
   * @param words The setting.
   * @param path Where it is in the settings, for the warning.
   * @returns The point, or null when nothing has that name.
   */
  const pointOf = (words: string, path: string): Vector3 | null => {
    if (words === 'centre' || words === 'center') return centre();
    const thing = options.things?.find(words) ?? null;
    if (thing !== null) return new Vector3(thing.position.x, thing.position.y, thing.position.z);
    const names = (options.things?.things ?? [])
      .map((one) => one.label)
      .filter((label): label is string => typeof label === 'string' && label.length > 0);
    warn(
      options.things === undefined || options.things === null || names.length === 0
        ? `@gameable/splat: ${path} names "${words}", but this world has no named things; the lamp stands at the place's centre (use "at" or "near": "centre")`
        : `@gameable/splat: ${path} names "${words}", which this world has not; it has ${names.join(', ')}. The lamp stands at the place's centre`,
    );
    return null;
  };

  /**
   * Put a far light at its angles round the places' middle.
   *
   * @param light The light.
   * @param far Its colour, strength and angles, or null for off.
   * @param middle The places' middle.
   */
  const placeFar = (light: DirectionalLight, far: StyleFarLight | null, middle: Vector3): void => {
    if (far === null) {
      light.intensity = 0;
      return;
    }
    const elevation = (far.elevation * Math.PI) / 180;
    const azimuth = (far.azimuth * Math.PI) / 180;
    light.color.copy(lightingColor(far.color));
    light.intensity = far.intensity;
    light.target.position.copy(middle);
    light.position.set(
      middle.x + FAR * Math.cos(elevation) * Math.sin(azimuth),
      middle.y + FAR * Math.sin(elevation),
      middle.z - FAR * Math.cos(elevation) * Math.cos(azimuth),
    );
    light.target.updateMatrixWorld();
  };

  /**
   * A new lamp in the scene, dark.
   *
   * @param kind Bulb or spot.
   * @param name What it is called.
   * @returns The lamp.
   */
  const newLamp = (kind: 'bulb' | 'spot', name: string): PointLight | SpotLight => {
    const lamp = kind === 'spot' ? new SpotLight(0xffffff, 0) : new PointLight(0xffffff, 0);
    lamp.name = name;
    scene.add(lamp);
    if (lamp instanceof SpotLight) scene.add(lamp.target);
    return lamp;
  };

  /**
   * Take a lamp out of the scene.
   *
   * @param lamp The lamp.
   */
  const dropLamp = (lamp: PointLight | SpotLight): void => {
    lamp.removeFromParent();
    if (lamp instanceof SpotLight) lamp.target.removeFromParent();
    lamp.dispose();
  };

  /**
   * How many slots hold `wanted` lamps: a whole number of steps, at least one.
   *
   * @param wanted How many the settings name.
   * @param step The size of a step.
   * @returns The slots.
   */
  const slotsFor = (wanted: number, step: number): number =>
    Math.max(step, Math.ceil(wanted / step) * step);

  /** Make the lamps the settings name (their kinds), in the scene: from the slots, or anew. */
  const makeLamps = (): void => {
    const slotted = resolved.quality.lampSlots;
    // Lamps of their own go; with slots they are the slots, which stay.
    if (!slotted || lamps.some((lamp) => !isSlot(lamp)))
      for (const lamp of lamps) if (!isSlot(lamp)) dropLamp(lamp);
    if (!slotted) {
      for (const lamp of [...bulbSlots, ...spotSlots]) dropLamp(lamp);
      bulbSlots = [];
      spotSlots = [];
      lamps = resolved.lamps.map((setting, i) =>
        newLamp(setting.kind === 'spot' ? 'spot' : 'bulb', `lighting: lamp ${String(i + 1)}`),
      );
    } else {
      const spots = resolved.lamps.filter((setting) => setting.kind === 'spot').length;
      // Four bulbs and two spots from the start; more in steps when a game names more (that
      // step rebuilds the meshes' drawing once).
      while (bulbSlots.length < slotsFor(resolved.lamps.length - spots, 4))
        bulbSlots.push(
          newLamp('bulb', `lighting: bulb slot ${String(bulbSlots.length + 1)}`) as PointLight,
        );
      while (spotSlots.length < slotsFor(spots, 2))
        spotSlots.push(
          newLamp('spot', `lighting: spot slot ${String(spotSlots.length + 1)}`) as SpotLight,
        );
      let bulb = 0;
      let spot = 0;
      lamps = resolved.lamps.map((setting) =>
        setting.kind === 'spot' ? spotSlots[spot++] : bulbSlots[bulb++],
      );
      // The slots no lamp took stay in the scene, dark.
      for (const lamp of [...bulbSlots, ...spotSlots])
        if (!lamps.includes(lamp)) lamp.intensity = 0;
    }
    lampBase = lamps.map(() => 0);
  };

  /**
   * A lamp is one of the slots.
   *
   * @param lamp The lamp.
   * @returns Whether it is.
   */
  function isSlot(lamp: PointLight | SpotLight): boolean {
    return lamp instanceof SpotLight ? spotSlots.includes(lamp) : bulbSlots.includes(lamp);
  }

  /**
   * The meshes' light from the places' grids (the splat module's, made with the first place that
   * has one), or null.
   *
   * @returns The light.
   */
  const meshProbeLight = (): (Object3D & { intensity: number }) | null => {
    let found = null as (Object3D & { intensity: number }) | null;
    scene.traverse((node) => {
      if ((node as { isGridProbeLight?: boolean }).isGridProbeLight === true)
        found = node as Object3D & { intensity: number };
    });
    return found;
  };

  /** Write every light's numbers from `resolved`. */
  const writeLights = (): void => {
    // The grids hold the captured light whole; a style that keeps a share of it gives the meshes
    // that share of the grid and the rest from its sky.
    const probes = meshProbeLight();
    if (probes !== null) probes.intensity = resolved.place.captured;
    const middle = centre();
    placeFar(sun, resolved.sun, middle);
    sides.forEach((side, i) => {
      placeFar(side, resolved.sides[i] ?? null, middle);
    });
    if (resolved.sky === null) sky.intensity = 0;
    else {
      sky.color.copy(lightingColor(resolved.sky.color));
      sky.groundColor.copy(lightingColor(resolved.sky.ground));
      sky.intensity = resolved.sky.intensity;
    }
    resolved.lamps.forEach((setting, i) => {
      const lamp = lamps[i];
      const path = `lighting.lamps[${String(i)}]`;
      const range = setting.range ?? 4;
      lamp.color.copy(lightingColor(setting.color ?? resolved.lampColor));
      lampBase[i] = candela(setting.intensity ?? 1, range);
      lamp.intensity = lampBase[i];
      lamp.distance = range;
      lamp.decay = 2;
      if (setting.at !== undefined) lamp.position.set(...setting.at);
      else {
        const point = pointOf(setting.near ?? 'centre', `${path}.near`) ?? centre();
        lamp.position.copy(point).add(new Vector3(0, setting.height ?? 1, 0));
      }
      if (lamp instanceof SpotLight) {
        lamp.angle = ((setting.cone ?? 30) * Math.PI) / 180;
        lamp.penumbra = 0.4;
        const aim = setting.aim;
        const target =
          aim === undefined
            ? lamp.position.clone().add(new Vector3(0, -1, 0))
            : typeof aim === 'string'
              ? (pointOf(aim, `${path}.aim`) ?? lamp.position.clone().add(new Vector3(0, -1, 0)))
              : new Vector3(...aim);
        lamp.target.position.copy(target);
        lamp.target.updateMatrixWorld();
      }
    });
  };

  /** The far lights the places and the characters take, the key first. */
  const farLights = (): DirectionalLight[] => [sun, ...sides];

  /**
   * The key light for the shadows: the strongest far light, or null to read it from the capture.
   *
   * @returns The key light, world space.
   */
  const keyLight = (): KeyLightEstimate | null => {
    const strongest = farLights().reduce((a, b) => (b.intensity > a.intensity ? b : a));
    if (strongest.intensity <= 0) return null;
    const direction = strongest.position.clone().sub(strongest.target.position).normalize();
    const [azimuth, elevation] = anglesFromDirection(direction.toArray());
    const fill = Math.max(sky.intensity, 0.05);
    const keyToFill = (strongest.intensity + fill) / fill;
    return {
      direction: [direction.x, direction.y, direction.z],
      azimuth,
      elevation,
      keyToFill,
      shadowStrength: strengthOf(keyToFill),
      confidence: 1,
    };
  };

  /**
   * A place's shadow sources: its own, then the key light's and the lamps' that cast, in its own
   * space, as many as the depth maps hold.
   *
   * @param place The place.
   * @returns The sources.
   */
  const sourcesFor = (place: AnimatedGaussianSplat): SplatShadowSource[] => {
    const own = ownSources.get(place) ?? [];
    const casting = resolved.quality.lampShadows
      ? resolved.lamps.map((setting, i) => [setting, lamps[i]] as const).filter(([s]) => s.shadows)
      : [];
    if (casting.length === 0) return [...own];
    place.updateWorldMatrix(true, false);
    const toPlace = new Matrix4().copy(place.matrixWorld).invert();
    const scale = place.matrixWorld.getMaxScaleOnAxis();
    const sources: SplatShadowSource[] = [...own];
    // A place with sources of its own keeps them; one without would lose the key light's shadow
    // to the lamps', so the key light comes too.
    const key = keyLight();
    if (own.length === 0 && key !== null) {
      const down = new Vector3(...key.direction).negate().transformDirection(toPlace);
      sources.push({
        type: 'sun',
        direction: [down.x, down.y, down.z],
        softness: 0.4,
        strength: key.shadowStrength,
      });
    }
    for (const [setting, lamp] of casting) {
      const at = lamp.position.clone().applyMatrix4(toPlace);
      const range = (setting.range ?? 4) / scale;
      const strength = resolved.lampShadow;
      if (lamp instanceof SpotLight) {
        const way = lamp.target.position.clone().sub(lamp.position).transformDirection(toPlace);
        sources.push({
          type: 'spot',
          position: [at.x, at.y, at.z],
          direction: [way.x, way.y, way.z],
          angle: Math.min(lamp.angle, 1.48),
          range,
          softness: 0.5,
          strength,
        });
      } else
        sources.push({
          type: 'point',
          position: [at.x, at.y, at.z],
          range,
          softness: 0.5,
          strength,
        });
    }
    // In order, each that still fits: a bulb too many for the atlas leaves room for a later spot.
    let tiles = 0;
    const kept = sources.filter((source) => {
      const needs = shadowSourceTiles(source);
      if (tiles + needs > MAX_SHADOW_TILES) return false;
      tiles += needs;
      return true;
    });
    if (kept.length < sources.length || kept.length > MAX_SHADOW_SOURCES)
      warn(
        `@gameable/splat: lighting: only ${String(Math.min(kept.length, MAX_SHADOW_SOURCES))} of ${String(sources.length)} shadow sources fit (a bulb takes 6 of ${String(MAX_SHADOW_TILES)} depth-map tiles, a spot or the sun 1)`,
      );
    return kept.slice(0, MAX_SHADOW_SOURCES);
  };

  /**
   * Give a place its shadow sources, and the shadows the place again if they have it.
   *
   * @param place The place.
   */
  const shadePlace = (place: AnimatedGaussianSplat): void => {
    const sources = sourcesFor(place);
    setShadowSourcesOf(place, sources);
    const shadows = characters?.shadows;
    if (!shadows) return;
    shadows.removePlace(place);
    shadows.addPlace(place, {
      ...(sources.length > 0 ? { sources } : {}),
      lightProbes: lightProbesOf(place),
    });
  };

  /**
   * Light one place with the lights as they are now (a rebuild of its drawing).
   *
   * @param place The place.
   */
  const relightPlace = (place: AnimatedGaussianSplat): void => {
    const { bulbs, spots } = placeLamps();
    const { softness, inside } = shapeOf(place);
    place.setEnvironmentLighting({
      // No probe: the added lights and the captured light are the place's light.
      radianceSH: DARK_RADIANCE_SH,
      directionalLights: farLights(),
      hemisphereLights: [sky],
      pointLights: bulbs,
      spotLights: spots,
      emissionWeight: resolved.place.captured,
      diffuseWeight: resolved.place.relight,
      wrap: resolved.wrap,
      pointLightSoftness: softness,
      interiorPoint: inside,
    });
  };

  /**
   * The lamps that light the places, as many as the quality lets: the spots first (at most four),
   * then the bulbs.
   *
   * @returns The bulbs and the spots.
   */
  function placeLamps(): { bulbs: PointLight[]; spots: SpotLight[] } {
    const lit = resolved.quality.placeLamps;
    const spots = lamps
      .filter((lamp): lamp is SpotLight => lamp instanceof SpotLight)
      .slice(0, Math.min(4, lit));
    const bulbs = lamps
      .filter((lamp): lamp is PointLight => !(lamp instanceof SpotLight))
      .slice(0, Math.max(0, Math.min(16, lit - spots.length)));
    return { bulbs, spots };
  }

  /**
   * A place's lamp softening (a twentieth of its size, as the bake editor's) and the point inside
   * it its surface directions face away from, both the same live and baked.
   *
   * @param place The place.
   * @returns Its softening, world units, and the point, its own space.
   */
  function shapeOf(place: AnimatedGaussianSplat): {
    softness: number;
    inside: [number, number, number];
  } {
    const sphere = sphereOf(place);
    const radius = sphere?.radius ?? 1;
    const scale = place.matrixWorld.getMaxScaleOnAxis();
    return {
      softness: Math.max(0.01, radius * scale * 0.05),
      inside: sphere === null ? [0, 0, 0] : [sphere.center.x, sphere.center.y, sphere.center.z],
    };
  }

  /**
   * The lights as a bake's recipe, for one place.
   *
   * @param place The place.
   * @returns The recipe.
   */
  function recipeFor(place: AnimatedGaussianSplat): SplatLightingRecipe {
    place.updateWorldMatrix(true, false);
    const rgb = (light: { color: Color }): [number, number, number] => [
      light.color.r,
      light.color.g,
      light.color.b,
    ];
    const at = (object: Object3D): [number, number, number] => [
      object.position.x,
      object.position.y,
      object.position.z,
    ];
    const lights: SplatRecipeLight[] = [];
    for (const far of farLights())
      if (far.intensity > 0)
        lights.push({
          type: 'directional',
          color: rgb(far),
          intensity: far.intensity,
          position: at(far),
          target: at(far.target),
        });
    if (sky.intensity > 0)
      lights.push({
        type: 'hemisphere',
        color: rgb(sky),
        groundColor: [sky.groundColor.r, sky.groundColor.g, sky.groundColor.b],
        intensity: sky.intensity,
        position: at(sky),
      });
    const { bulbs, spots } = placeLamps();
    for (const bulb of bulbs)
      if (bulb.intensity > 0)
        lights.push({
          type: 'point',
          color: rgb(bulb),
          intensity: bulb.intensity,
          position: at(bulb),
          distance: bulb.distance,
          decay: bulb.decay,
        });
    for (const spot of spots)
      if (spot.intensity > 0)
        lights.push({
          type: 'spot',
          color: rgb(spot),
          intensity: spot.intensity,
          position: at(spot),
          target: at(spot.target),
          distance: spot.distance,
          decay: spot.decay,
          angle: spot.angle,
          penumbra: spot.penumbra,
        });
    const { softness, inside } = shapeOf(place);
    return {
      version: 1,
      matrixWorld: place.matrixWorld.toArray(),
      emissionWeight: resolved.place.captured,
      diffuseWeight: resolved.place.relight,
      wrap: resolved.wrap,
      twoSided: false,
      pointLightSoftness: softness,
      normalOrigin: inside,
      radianceSH: DARK_RADIANCE_SH,
      lights,
    };
  }

  /**
   * The gaussians a bake reads, when the place has them on the CPU.
   *
   * @param place The place.
   * @returns Its geometry and count, or null.
   */
  function bakeable(place: AnimatedGaussianSplat): SplatAsset | null {
    const asset = splatAssetOf(place);
    if (asset === null) return null;
    const covariance = asset.geometry.getAttribute('covariance') as { array: unknown } | undefined;
    const position = asset.geometry.getAttribute('position') as { array: unknown } | undefined;
    return covariance !== undefined && position?.array instanceof Float32Array ? asset : null;
  }

  /**
   * Draw a place with the lights as they are now: baked when it can be, else live.
   *
   * @param place The place.
   * @param rebuild The lights' number or kinds changed (a live place must be lit again).
   * @param now Bake at once, whatever `bakeDelayMs` says.
   */
  function drawPlace(place: AnimatedGaussianSplat, rebuild: boolean, now = false): void {
    const asset = resolved.quality.bakePlace ? bakeable(place) : null;
    const { bulbs, spots } = placeLamps();
    const flickers = [...bulbs, ...spots].some(
      (lamp) => resolved.lamps[lamps.indexOf(lamp)]?.flicker === true,
    );
    if (asset !== null && !flickers) {
      const recipe = recipeFor(place);
      const key = JSON.stringify(recipe);
      if (bakedFrom.get(place) === key) {
        // Back to what it draws: a bake on its way for other lights is no longer wanted.
        wanted.delete(place);
        return;
      }
      const delay = options.bakeDelayMs ?? 0;
      if (!now && delay > 0) {
        // Live until the changes stop, then one bake (none from before lands meanwhile).
        wanted.delete(place);
        clearTimeout(waiting.get(place));
        waiting.set(
          place,
          setTimeout(() => {
            waiting.delete(place);
            drawPlace(place, false, true);
          }, delay),
        );
        drawLive(place, rebuild);
        return;
      }
      if (wanted.get(place)?.key === key) return;
      // Until the bake lands the place draws as it is; a live one still takes the new weights.
      if (modes.get(place) === 'live' && !rebuild) drawLive(place, false);
      wanted.set(place, { key, recipe, asset });
      if (!running.has(place)) startBake(place);
      return;
    }
    wanted.delete(place);
    drawLive(place, rebuild);
  }

  /**
   * Send a place's wanted bake to the baker, and draw it when it lands (if it is still wanted).
   *
   * @param place The place.
   */
  function startBake(place: AnimatedGaussianSplat): void {
    const want = wanted.get(place);
    if (want === undefined) return;
    running.add(place);
    baker ??= createSplatBaker();
    baker.bake(want.asset, want.recipe).then(
      ({ bake, ms }) => {
        running.delete(place);
        if (disposed || !places.includes(place)) return;
        const now = wanted.get(place);
        if (now?.key === want.key) {
          wanted.delete(place);
          bakeMs = ms;
          if (modes.get(place) !== 'baked') place.setEnvironmentLighting(null);
          keepReplaced(place, place.setBakedLighting(bake));
          bakedFrom.set(place, want.key);
          modes.set(place, 'baked');
        } else if (now !== undefined) startBake(place);
      },
      (error: unknown) => {
        running.delete(place);
        if (disposed || !places.includes(place)) return;
        // The bake failed (a worker that died, a recipe refused): light the place live instead.
        warn(`@gameable/splat: lighting: a bake failed, the place is lit live: ${String(error)}`);
        wanted.delete(place);
        drawLive(place, true);
      },
    );
  }

  /**
   * Free a place's earlier replaced bake and keep this one until the next.
   *
   * @param place The place.
   * @param replaced What `setBakedLighting` handed back.
   */
  function keepReplaced(
    place: AnimatedGaussianSplat,
    replaced: StorageBufferAttribute | null,
  ): void {
    freeReplaced(place);
    if (replaced) replacedBakes.set(place, replaced);
  }

  /**
   * Free a place's replaced bake on the card, when there is one and a renderer to free it with.
   *
   * @param place The place.
   */
  function freeReplaced(place: AnimatedGaussianSplat): void {
    const old = replacedBakes.get(place);
    if (old === undefined) return;
    replacedBakes.delete(place);
    if (options.renderer) releaseStorageAttribute(options.renderer, old);
  }

  /**
   * Draw a place lit every frame.
   *
   * @param place The place.
   * @param rebuild The lights' number or kinds changed.
   */
  function drawLive(place: AnimatedGaussianSplat, rebuild: boolean): void {
    if (modes.get(place) === 'baked') {
      keepReplaced(place, place.setBakedLighting(null));
      bakedFrom.delete(place);
      relightPlace(place);
    } else if (rebuild || modes.get(place) !== 'live') relightPlace(place);
    else
      place.setLightingWeights({
        emissionWeight: resolved.place.captured,
        diffuseWeight: resolved.place.relight,
        wrap: resolved.wrap,
      });
    modes.set(place, 'live');
  }

  /** Light the characters and hand their shadows the key light, the level and the casters. */
  const writeCharacters = (): void => {
    if (characters === null) return;
    const people = resolved.characters;
    if (people === null) characters.lighting?.set(null);
    else {
      const fill: [number, number, number] =
        resolved.sky === null
          ? [0.05, 0.05, 0.05]
          : (() => {
              const top = lightingColor(resolved.sky.color);
              const bottom = lightingColor(resolved.sky.ground);
              const k = 0.3 * resolved.sky.intensity;
              return [(top.r + bottom.r) * k, (top.g + bottom.g) * k, (top.b + bottom.b) * k];
            })();
      characters.lighting?.set({
        suns: farLights(),
        // With slots, every bulb slot (the dark ones too): the count a character is drawn with
        // holds as lamps come and go.
        lamps: resolved.quality.lampSlots
          ? bulbSlots
          : lamps.filter((lamp): lamp is PointLight => !(lamp instanceof SpotLight)),
        ambient: fill,
        wrap: people.wrap,
        stored: people.stored,
        probes: people.probes,
      });
    }
    const shadows = characters.shadows;
    if (!shadows) return;
    shadows.setQuality(resolved.shadows);
    shadows.setKeyLight(keyLight());
    for (const object of casters) shadows.removeCaster(object);
    casters = [];
    if (resolved.casters.length > 0 && !resolved.quality.splatCasters)
      warn('@gameable/splat: lighting: shadows.casters are off at this quality');
    else
      for (const id of resolved.casters) {
        const objects = options.objectsOf?.(id) ?? [];
        if (objects.length === 0)
          warn(
            `@gameable/splat: lighting.shadows.casters names "${id}", which is not in the scene`,
          );
        for (const object of objects) {
          shadows.addCaster(object);
          casters.push(object);
        }
      }
  };

  makeLamps();
  writeLights();

  return {
    get settings() {
      return settings;
    },
    get resolved() {
      return resolved;
    },
    sun,
    sides,
    sky,
    get lamps() {
      return lamps;
    },
    lightPlace(place) {
      if (!places.includes(place)) {
        places.push(place);
        ownSources.set(place, shadowSourcesOf(place));
      }
      // The far lights stand round the places' middle, which this place may move.
      writeLights();
      drawPlace(place, true, true);
      shadePlace(place);
    },
    forgetPlace(place) {
      const at = places.indexOf(place);
      if (at < 0) return;
      places.splice(at, 1);
      clearTimeout(waiting.get(place));
      waiting.delete(place);
      wanted.delete(place);
      freeReplaced(place);
      // Take its bake off too: a place added back later draws live without it (drawLive only
      // clears a bake it remembers placing).
      if (modes.get(place) === 'baked') {
        const bake = place.setBakedLighting(null);
        if (bake && options.renderer) releaseStorageAttribute(options.renderer, bake);
      }
      const asset = splatAssetOf(place);
      if (asset !== null) baker?.forget(asset);
      setShadowSourcesOf(place, ownSources.get(place) ?? []);
      characters?.shadows?.removePlace(place);
      modes.delete(place);
      bakedFrom.delete(place);
    },
    modeOf(place) {
      if (wanted.has(place)) return 'baking';
      return modes.get(place) ?? null;
    },
    get bakeMs() {
      return bakeMs;
    },
    lightCharacters(bridge) {
      characters = bridge;
      writeCharacters();
      for (const place of places) shadePlace(place);
    },
    set(next) {
      const before = resolved;
      settings = next;
      resolved = resolveLighting(settings, options.hints);
      const sameLamps =
        before.lamps.length === resolved.lamps.length &&
        before.lamps.every(
          (lamp, i) => (lamp.kind ?? 'bulb') === (resolved.lamps[i].kind ?? 'bulb'),
        ) &&
        before.quality.placeLamps === resolved.quality.placeLamps &&
        before.quality.lampSlots === resolved.quality.lampSlots;
      if (!sameLamps) makeLamps();
      writeLights();
      for (const place of places) {
        drawPlace(place, !sameLamps);
        shadePlace(place);
      }
      writeCharacters();
    },
    relocate() {
      writeLights();
      for (const place of places) {
        drawPlace(place, false);
        shadePlace(place);
      }
    },
    update(seconds) {
      for (let i = 0; i < lamps.length; i += 1)
        if (resolved.lamps[i]?.flicker === true)
          lamps[i].intensity = lampBase[i] * candleFlicker(seconds, i);
    },
    dispose() {
      disposed = true;
      for (const timer of waiting.values()) clearTimeout(timer);
      waiting.clear();
      wanted.clear();
      // A baker the options gave belongs to the caller.
      if (options.baker === undefined) baker?.dispose();
      for (const place of [...replacedBakes.keys()]) freeReplaced(place);
      const probes = meshProbeLight();
      if (probes !== null) probes.intensity = 1;
      for (const light of [sun, sky, ...sides, ...lamps, ...bulbSlots, ...spotSlots]) {
        light.removeFromParent();
        light.dispose();
      }
      sun.target.removeFromParent();
      for (const side of sides) side.target.removeFromParent();
      for (const lamp of [...lamps, ...spotSlots])
        if (lamp instanceof SpotLight) lamp.target.removeFromParent();
      for (const place of places) setShadowSourcesOf(place, ownSources.get(place) ?? []);
    },
  };
}
