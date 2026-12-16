/**
 * A game's lighting from its settings: styles filled in, quality per device, lamps placed by name,
 * and the places, characters and shadows handed the same lights.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  BufferAttribute,
  BufferGeometry,
  Object3D,
  PointLight,
  Scene,
  Sphere,
  SpotLight,
  Vector3,
} from 'three/webgpu';

import {
  createSceneLighting,
  LIGHTING_STYLES,
  lightingColor,
  lightingQualityPlan,
  resolveLighting,
  type LightableCharacters,
} from './lighting.js';
import type { SplatLightingRecipe } from './bakedLighting.js';
import type { SplatBaker, SplatBakeResult } from './bakeWorker.js';
import { setShadowSourcesOf, shadowSourcesOf, type SplatShadowSource } from './shadowSources.js';
import { createSplatObject, type SplatAsset } from './static.js';
import type { AnimatedGaussianSplat } from './three-fork/AnimatedGaussianSplat.js';

const computer = { coarsePointer: false, shortSide: 1080, deviceMemory: 8 };
const phone = { coarsePointer: true, shortSide: 412, deviceMemory: 4 };

/**
 * A place: an object with the two lighting calls the fork has, counted.
 *
 * @returns The place and its calls.
 */
function fakePlace(): {
  place: AnimatedGaussianSplat;
  rebuilds: unknown[];
  weights: unknown[];
} {
  const rebuilds: unknown[] = [];
  const weights: unknown[] = [];
  const object = Object.assign(new Object3D(), {
    geometry: { boundingSphere: new Sphere(new Vector3(2, 1, 0), 5) },
    setEnvironmentLighting: (options: unknown) => rebuilds.push(options),
    setLightingWeights: (options: unknown) => weights.push(options),
  });
  return { place: object as unknown as AnimatedGaussianSplat, rebuilds, weights };
}

describe('resolveLighting', () => {
  it('fills a style in, and lets what is written beside it win', () => {
    const night = resolveLighting({ style: 'night', sun: { intensity: 0.2 } }, computer);
    expect(night.sun).toEqual({ ...LIGHTING_STYLES.night.sun, intensity: 0.2 });
    expect(night.place).toEqual(LIGHTING_STYLES.night.place);
    expect(resolveLighting({ style: 'daylight', sun: false }).sun).toBeNull();
    expect(resolveLighting({ place: { captured: 0.5 } }).place).toEqual({
      captured: 0.5,
      relight: 0,
    });
    expect(resolveLighting({}).style).toBe('captured');
    expect(resolveLighting({ characters: false }).characters).toBeNull();
    // The probes hold the captured light: on where most of it stays, off where little does.
    expect(resolveLighting({ style: 'daylight' }).characters?.probes).toBe(true);
    expect(resolveLighting({ style: 'night' }).characters?.probes).toBe(false);
    expect(
      resolveLighting({ style: 'night', characters: { probes: true } }).characters?.probes,
    ).toBe(true);
    // A sun written into a style with none starts from a plain white one.
    expect(resolveLighting({ style: 'overcast', sun: { elevation: 70 } }).sun?.elevation).toBe(70);
  });

  it('takes the shadows from the quality unless they are named', () => {
    expect(resolveLighting({ quality: 'low' }).shadows).toBe('contact');
    expect(resolveLighting({ quality: 'low', shadows: { quality: 'soft' } }).shadows).toBe('soft');
  });
});

describe('lightingQualityPlan', () => {
  it('turns options on one by one for the device under auto', () => {
    expect(lightingQualityPlan('auto', computer)).toEqual({
      ...lightingQualityPlan('high'),
      bakePlace: true,
      lampSlots: true,
    });
    expect(lightingQualityPlan('auto', phone)).toEqual({
      shadows: 'simple',
      lampShadows: false,
      splatCasters: true,
      placeLamps: 8,
      bakePlace: true,
      lampSlots: true,
    });
    expect(lightingQualityPlan('auto', { ...phone, deviceMemory: 2 })).toEqual(
      lightingQualityPlan('low'),
    );
  });

  it('makes the savings under auto unless one is taken away; high makes none, low all', () => {
    expect(lightingQualityPlan('high').bakePlace).toBe(false);
    expect(lightingQualityPlan('low').bakePlace).toBe(true);
    expect(lightingQualityPlan('auto', computer, { bakePlace: false }).bakePlace).toBe(false);
    // The block counts under auto only.
    expect(lightingQualityPlan('low', {}, { bakePlace: false }).bakePlace).toBe(true);
    expect(resolveLighting({ auto: { bakePlace: false } }, computer).quality.bakePlace).toBe(false);
    expect(lightingQualityPlan('high').lampSlots).toBe(false);
    expect(lightingQualityPlan('low').lampSlots).toBe(true);
    expect(lightingQualityPlan('auto', computer, { lampSlots: false }).lampSlots).toBe(false);
  });
});

describe('createSceneLighting, lamp slots', () => {
  /**
   * The lights a scene holds, by object: what three counts when it builds a lit mesh's drawing.
   *
   * @param scene The scene.
   * @returns The lights.
   */
  const lightsIn = (scene: Scene): Object3D[] => {
    const out: Object3D[] = [];
    scene.traverse((node) => {
      if ((node as { isLight?: boolean }).isLight === true) out.push(node);
    });
    return out;
  };

  it('keeps the same lights in the scene as lamps come and go', () => {
    const scene = new Scene();
    const lighting = createSceneLighting({ scene, hints: computer, settings: { style: 'night' } });
    const before = lightsIn(scene);
    // Four bulbs and two spots from the start, dark.
    expect(before.filter((light) => light.name.includes('slot'))).toHaveLength(6);
    lighting.set({ style: 'night', lamps: [{ at: [0, 2, 0] }, { kind: 'spot', at: [1, 3, 0] }] });
    expect(lightsIn(scene)).toEqual(before);
    expect(lighting.lamps[0].intensity).toBeGreaterThan(0);
    expect(lighting.lamps[1]).toBeInstanceOf(SpotLight);
    lighting.set({ style: 'night', lamps: [] });
    expect(lightsIn(scene)).toEqual(before);
    // Every slot dark again.
    expect(
      before
        .filter((light) => light.name.includes('slot'))
        .every((light) => (light as PointLight).intensity === 0),
    ).toBe(true);
  });

  it('grows in steps when a game names more, and makes lamps of their own without the saving', () => {
    const scene = new Scene();
    const bulb = { at: [0, 2, 0] as const };
    const lighting = createSceneLighting({
      scene,
      hints: computer,
      settings: { style: 'night', lamps: [bulb, bulb, bulb, bulb, bulb] },
    });
    expect(lightsIn(scene).filter((light) => light.name.includes('bulb slot'))).toHaveLength(8);
    lighting.set({ style: 'night', auto: { lampSlots: false }, lamps: [bulb] });
    expect(lightsIn(scene).filter((light) => light.name.includes('slot'))).toHaveLength(0);
    expect(lightsIn(scene).filter((light) => light.name.startsWith('lighting: lamp'))).toHaveLength(
      1,
    );
  });

  it('hands the characters every bulb slot, so their lamp count holds too', () => {
    const set = vi.fn();
    const lighting = createSceneLighting({
      scene: new Scene(),
      hints: computer,
      settings: { style: 'night' },
    });
    lighting.lightCharacters({ lighting: { set } });
    lighting.set({ style: 'night', lamps: [{ at: [0, 2, 0] }] });
    const counts = set.mock.calls.map((call) => (call[0] as { lamps: unknown[] }).lamps.length);
    expect(new Set(counts)).toEqual(new Set([4]));
  });
});

describe('lightingColor', () => {
  it('reads names and #rrggbb, and refuses anything else', () => {
    expect(lightingColor('warm').getHexString()).toBe('ffbd78');
    expect(lightingColor('#102030').getHexString()).toBe('102030');
    expect(() => lightingColor('beige')).toThrow(RangeError);
  });
});

/**
 * A place whose gaussians are on the CPU (positions and covariances), so it can be baked.
 *
 * @returns The place and what it was drawn with.
 */
function bakeablePlace(): {
  place: AnimatedGaussianSplat;
  calls: string[];
  bakes: { rgb: Uint8Array }[];
} {
  const geometry = new BufferGeometry();
  // Two flat gaussians on the floor, facing up.
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0]), 3));
  geometry.setAttribute(
    'covariance',
    new BufferAttribute(new Float32Array([1, 0, 0, 0.001, 0, 1, 1, 0, 0, 0.001, 0, 1]), 6),
  );
  geometry.setAttribute('color', new BufferAttribute(new Uint8Array(8).fill(200), 4, true));
  const asset: SplatAsset = {
    geometry,
    count: 2,
    shDegree: 0,
    boundingSphere: new Sphere(new Vector3(0.5, -1, 0), 2),
    format: 'splat',
    url: 'test.splat',
  };
  const place = createSplatObject(asset, { receiveShadows: true }) as AnimatedGaussianSplat;
  const calls: string[] = [];
  const bakes: { rgb: Uint8Array }[] = [];
  Object.assign(place, {
    setEnvironmentLighting: (options: unknown) =>
      calls.push(options === null ? 'live off' : 'live'),
    setLightingWeights: () => calls.push('weights'),
    setBakedLighting: (bake: { rgb: Uint8Array } | null) => {
      calls.push(bake === null ? 'bake off' : 'bake');
      // Each bake stands for its buffer: the one replaced goes back, as the fork's does.
      const replaced = bakes.at(-1) ?? null;
      if (bake !== null) bakes.push(bake);
      return replaced;
    },
  });
  return { place, calls, bakes };
}

/** Let a bake on its way land (the page's baker answers in a microtask). */
async function landed(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

/**
 * A baker whose bakes land only when told: to see what draws while one is on its way.
 *
 * @returns The baker, the recipes it was asked for, and `land(i)` to answer bake `i`.
 */
function heldBaker() {
  const asked: { recipe: SplatLightingRecipe; done: (value: SplatBakeResult) => void }[] = [];
  const baker: SplatBaker = {
    where: 'worker',
    bake: (_asset, recipe) =>
      new Promise((done) => {
        asked.push({ recipe, done });
      }),
    forget: vi.fn(),
    dispose: vi.fn(),
  };
  const land = async (i: number, rgb = 100): Promise<void> => {
    asked[i].done({
      bake: {
        count: 2,
        fingerprint: 0,
        rgb: new Uint8Array(6).fill(rgb),
        minStops: -1,
        maxStops: 1,
      },
      ms: 5,
    });
    await landed();
  };
  return { baker, asked, land };
}

describe('createSceneLighting, baked', () => {
  it('bakes a place once and again only when the lights change', async () => {
    const { place, calls, bakes } = bakeablePlace();
    const lighting = createSceneLighting({ scene: new Scene(), settings: { style: 'daylight' } });
    lighting.lightPlace(place);
    // On its way: the place draws as it was until the bake lands.
    expect(lighting.modeOf(place)).toBe('baking');
    expect(calls).toEqual([]);
    await landed();
    expect(lighting.modeOf(place)).toBe('baked');
    expect(calls).toEqual(['live off', 'bake']);
    lighting.relocate();
    await landed();
    expect(calls).toHaveLength(2);
    lighting.set({ style: 'night' });
    await landed();
    expect(calls).toEqual(['live off', 'bake', 'bake']);
    // Night is darker than daylight on the same gaussians.
    expect(bakes[1].rgb[0]).toBeLessThanOrEqual(bakes[0].rgb[0]);
  });

  it('draws a place live while the changes go on, and bakes once they stop', async () => {
    vi.useFakeTimers();
    try {
      const { place, calls } = bakeablePlace();
      const lighting = createSceneLighting({
        scene: new Scene(),
        settings: { style: 'daylight' },
        bakeDelayMs: 300,
      });
      lighting.lightPlace(place);
      await landed();
      expect(calls).toEqual(['live off', 'bake']);
      for (const elevation of [20, 30, 40]) lighting.set({ style: 'daylight', sun: { elevation } });
      expect(lighting.modeOf(place)).toBe('live');
      expect(calls.filter((call) => call === 'bake')).toHaveLength(1);
      vi.advanceTimersByTime(300);
      await landed();
      expect(lighting.modeOf(place)).toBe('baked');
      expect(calls.filter((call) => call === 'bake')).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps one bake on its way a place, and draws only the latest the lights want', async () => {
    const { place, calls } = bakeablePlace();
    const { baker, asked, land } = heldBaker();
    const lighting = createSceneLighting({
      scene: new Scene(),
      baker,
      settings: { style: 'daylight' },
    });
    lighting.lightPlace(place);
    lighting.set({ style: 'night' });
    lighting.set({ style: 'noir' });
    // One running; the two changes after it wait as one.
    expect(asked).toHaveLength(1);
    await land(0);
    // Daylight's bake landed after the lights moved on: not drawn, and noir's is sent.
    expect(calls).toEqual([]);
    expect(asked).toHaveLength(2);
    expect(asked[1].recipe.diffuseWeight).toBe(1.3);
    await land(1);
    expect(calls).toEqual(['live off', 'bake']);
    expect(lighting.modeOf(place)).toBe('baked');
    // Away and back while a bake is out: the bake is dropped, the place keeps what it draws.
    lighting.set({ style: 'night' });
    lighting.set({ style: 'noir' });
    expect(lighting.modeOf(place)).toBe('baked');
    await land(2);
    expect(calls).toEqual(['live off', 'bake']);
    lighting.dispose();
    // A baker the options gave is the caller's to stop.
    expect(baker.dispose).not.toHaveBeenCalled();
  });

  it('keeps a place lit by a flickering lamp live, and lights live without the saving', async () => {
    const { place, calls } = bakeablePlace();
    const lighting = createSceneLighting({ scene: new Scene(), settings: { style: 'night' } });
    lighting.lightPlace(place);
    await landed();
    lighting.set({ style: 'night', lamps: [{ at: [0, 1, 0], flicker: true }] });
    expect(lighting.modeOf(place)).toBe('live');
    expect(calls.slice(2)).toEqual(['bake off', 'live']);
    for (const settings of [{ auto: { bakePlace: false } }, { quality: 'high' as const }]) {
      const other = bakeablePlace();
      const live = createSceneLighting({ scene: new Scene(), settings, hints: computer });
      live.lightPlace(other.place);
      expect(live.modeOf(other.place)).toBe('live');
    }
    // Taken away later, the bake goes and the place is lit live.
    lighting.set({ style: 'night', auto: { bakePlace: false } });
    expect(lighting.modeOf(place)).toBe('live');
  });

  it('frees a replaced bake on the card at the next bake, and the last one at dispose', async () => {
    const { place, bakes } = bakeablePlace();
    const destroyed: unknown[] = [];
    const renderer = {
      backend: {
        get: () => ({ buffer: {} }),
        destroyAttribute: (attribute: unknown) => destroyed.push(attribute),
      },
    } as never;
    const lighting = createSceneLighting({ scene: new Scene(), renderer });
    lighting.lightPlace(place);
    await landed();
    lighting.set({ style: 'night' });
    await landed();
    // The first bake is replaced, and kept: the frame in flight may still read it.
    expect(destroyed).toEqual([]);
    lighting.set({ style: 'noir' });
    await landed();
    expect(destroyed).toEqual([bakes[0]]);
    lighting.dispose();
    expect(destroyed).toEqual([bakes[0], bakes[1]]);
  });

  it('forgets a place: its bake on the way dropped, its shadow sources given back', async () => {
    const { place, calls } = bakeablePlace();
    const own: SplatShadowSource[] = [
      { type: 'sun', direction: [0, -1, 0], strength: 0.5, softness: 0.4 },
    ];
    setShadowSourcesOf(place, own);
    const { baker, land } = heldBaker();
    const lighting = createSceneLighting({
      scene: new Scene(),
      baker,
      hints: computer,
      // auto on a computer: lamp shadows on, and the place baked.
      settings: { style: 'daylight', lamps: [{ at: [0, 2, 0], shadows: true }] },
    });
    lighting.lightPlace(place);
    expect(shadowSourcesOf(place).length).toBeGreaterThan(own.length);
    lighting.forgetPlace(place);
    expect(lighting.modeOf(place)).toBeNull();
    expect(shadowSourcesOf(place)).toEqual(own);
    expect(baker.forget).toHaveBeenCalled();
    await land(0);
    expect(calls).toEqual([]);
  });

  it('forgets a baked place with its bake taken off, so it comes back live without it', async () => {
    const { place, calls } = bakeablePlace();
    const { baker, land } = heldBaker();
    const lighting = createSceneLighting({
      scene: new Scene(),
      baker,
      hints: computer,
      settings: { style: 'daylight' },
    });
    lighting.lightPlace(place);
    await land(0);
    expect(lighting.modeOf(place)).toBe('baked');
    lighting.forgetPlace(place);
    expect(calls.at(-1)).toBe('bake off');
    lighting.set({ style: 'daylight', quality: 'high' });
    calls.length = 0;
    lighting.lightPlace(place);
    expect(lighting.modeOf(place)).toBe('live');
    expect(calls).not.toContain('bake');
  });
});

describe('createSceneLighting', () => {
  it('lights a place with the style mix, and switches style with no rebuild', () => {
    const scene = new Scene();
    const lighting = createSceneLighting({
      scene,
      settings: { style: 'daylight' },
      hints: computer,
    });
    const { place, rebuilds, weights } = fakePlace();
    lighting.lightPlace(place);
    expect(rebuilds).toHaveLength(1);
    expect(rebuilds[0]).toMatchObject({ emissionWeight: 0.8, diffuseWeight: 0.4 });
    expect(lighting.sun.intensity).toBe(2.1);
    // The sun stands above the places' middle.
    expect(lighting.sun.target.position.toArray()).toEqual([2, 1, 0]);
    expect(lighting.sun.position.y).toBeGreaterThan(1);

    // The meshes take the share of the grid's light the style keeps.
    const grid = Object.assign(new Object3D(), { isGridProbeLight: true, intensity: 1 });
    scene.add(grid);
    lighting.set({ style: 'noir' });
    expect(grid.intensity).toBe(0.08);
    expect(rebuilds).toHaveLength(1);
    expect(weights.at(-1)).toEqual({ emissionWeight: 0.08, diffuseWeight: 1.3, wrap: 0.1 });
    lighting.set({ style: 'neon' });
    expect(lighting.sun.intensity).toBe(0);
    expect(lighting.sides.map((side) => side.intensity)).toEqual([1.6, 1.6]);

    // A lamp more rebuilds once.
    lighting.set({ style: 'night', lamps: [{ at: [0, 2, 0] }] });
    expect(rebuilds).toHaveLength(2);
    expect((rebuilds[1] as { pointLights: unknown[] }).pointLights).toHaveLength(1);
    lighting.dispose();
    expect(grid.intensity).toBe(1);
    expect(scene.children).toEqual([grid]);
  });

  it('stands a lamp over a thing by name, and says what the world has when it has not', () => {
    const warn = vi.fn();
    const things = {
      find: (words: string) => (words === 'door' ? { position: { x: 4, y: 0, z: -1 } } : null),
      things: [{ label: 'door' }, { label: 'table' }],
    };
    const lighting = createSceneLighting({
      scene: new Scene(),
      settings: {
        lamps: [
          { near: 'door', height: 2 },
          { kind: 'spot', near: 'window', aim: 'door' },
        ],
      },
      things,
      warn,
    });
    lighting.lightPlace(fakePlace().place);
    expect(lighting.lamps[0].position.toArray()).toEqual([4, 2, -1]);
    expect(lighting.lamps[1]).toBeInstanceOf(SpotLight);
    expect((lighting.lamps[1] as SpotLight).target.position.toArray()).toEqual([4, 0, -1]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('it has door, table'));
    const count = warn.mock.calls.length;
    lighting.relocate();
    expect(warn.mock.calls.length).toBe(count);
  });

  it('gives a place the key light and the lamps as shadow sources, in its own space', () => {
    const { place } = fakePlace();
    place.position.set(10, 0, 0);
    const lighting = createSceneLighting({
      scene: new Scene(),
      settings: { style: 'daylight', quality: 'high', lamps: [{ at: [11, 2, 0], shadows: true }] },
    });
    lighting.lightPlace(place);
    const sources = shadowSourcesOf(place);
    expect(sources.map((source) => source.type)).toEqual(['sun', 'point']);
    const point = sources[1] as Extract<SplatShadowSource, { type: 'point' }>;
    expect(point.position).toEqual([1, 2, 0]);
    // Off at low quality.
    lighting.set({ style: 'daylight', quality: 'low', lamps: [{ at: [11, 2, 0], shadows: true }] });
    expect(shadowSourcesOf(place)).toHaveLength(0);
  });

  it('keeps each lamp shadow that still fits the atlas, after one that does not', () => {
    const { place } = fakePlace();
    const warn = vi.fn();
    const bulb = { at: [0, 2, 0] as const, shadows: true };
    const lighting = createSceneLighting({
      scene: new Scene(),
      warn,
      // The sun 1 tile, two bulbs 12, a third bulb would be 18 of 16, the spot after it 14.
      settings: {
        style: 'daylight',
        quality: 'high',
        lamps: [bulb, bulb, bulb, { ...bulb, kind: 'spot' }],
      },
    });
    lighting.lightPlace(place);
    expect(shadowSourcesOf(place).map((source) => source.type)).toEqual([
      'sun',
      'point',
      'point',
      'spot',
    ]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('only 4 of 5 shadow sources fit'));
  });

  it('lights the characters with the same lights and hands their shadows the rest', () => {
    const set = vi.fn();
    const shadows = {
      setQuality: vi.fn(),
      setKeyLight: vi.fn(),
      addCaster: vi.fn(),
      removeCaster: vi.fn(),
      addPlace: vi.fn(),
      removePlace: vi.fn(),
    };
    const characters: LightableCharacters = { lighting: { set }, shadows };
    const statue = new Object3D();
    const lighting = createSceneLighting({
      scene: new Scene(),
      settings: {
        style: 'golden-hour',
        quality: 'high',
        lamps: [{ at: [0, 2, 0] }, { kind: 'spot', at: [0, 3, 0] }],
        shadows: { casters: ['prop.statue', 'prop.missing'] },
      },
      objectsOf: (id) => (id === 'prop.statue' ? [statue] : []),
      warn: () => undefined,
    });
    lighting.lightPlace(fakePlace().place);
    lighting.lightCharacters(characters);
    const light = set.mock.calls[0][0] as { suns: unknown[]; lamps: unknown[]; wrap: number };
    expect(light.suns[0]).toBe(lighting.sun);
    // The characters take bulbs: a spot's cone is the place's and the meshes'.
    expect(light.lamps).toEqual([lighting.lamps[0]]);
    expect(light.lamps[0]).toBeInstanceOf(PointLight);
    expect(light.wrap).toBe(0.4);
    expect(shadows.setQuality).toHaveBeenCalledWith('soft');
    expect(shadows.setKeyLight.mock.calls[0][0]).toMatchObject({ confidence: 1 });
    expect(shadows.addCaster).toHaveBeenCalledWith(statue);
    expect(shadows.addPlace).toHaveBeenCalledTimes(1);

    // The captured style leaves the key light to the capture.
    lighting.set({ style: 'captured' });
    expect(shadows.setKeyLight.mock.calls.at(-1)?.[0]).toBeNull();
    expect(shadows.removeCaster).toHaveBeenCalledWith(statue);
    lighting.set({ characters: false });
    expect(set.mock.calls.at(-1)?.[0]).toBeNull();
  });
});
