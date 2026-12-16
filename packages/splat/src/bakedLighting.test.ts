import { Matrix4 } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';

import {
  BakedLightingError,
  bakedLightingMismatch,
  bakeSplatLighting,
  DARK_RADIANCE_SH,
  decodeBakedLighting,
  encodeBakedLighting,
  readBakedLighting,
  recipeToEnvironmentLighting,
  splatFingerprint,
  writeBakedLighting,
  type SplatLightingRecipe,
  type SplatRecipeLight,
} from './bakedLighting.js';
import { splat, type SplatService } from './module.js';
import { lightProbesOf, writeLightProbeGrid } from './lightProbeGrid.js';
import { GridProbeLight } from './meshLightProbes.js';
import { shadowSourcesOf, writeShadowSources } from './shadowSources.js';
import { createSplatObject, parseSplat, type SplatAsset } from './static.js';
import { AnimatedGaussianSplat } from './three-fork/AnimatedGaussianSplat.js';

/**
 * A `.splat` file of flat gaussians (a disc 0.1 across, 0.001 thick, facing +z), one at each
 * centre.
 *
 * @param centres Where they are.
 * @returns The file.
 */
function discs(centres: readonly (readonly [number, number, number])[]): ArrayBuffer {
  const bytes = new Uint8Array(32 * centres.length);
  const view = new DataView(bytes.buffer);
  for (const [i, [x, y, z]] of centres.entries()) {
    view.setFloat32(i * 32, x, true);
    view.setFloat32(i * 32 + 4, y, true);
    view.setFloat32(i * 32 + 8, z, true);
    view.setFloat32(i * 32 + 12, 0.1, true);
    view.setFloat32(i * 32 + 16, 0.1, true);
    view.setFloat32(i * 32 + 20, 0.001, true);
    bytes.set([200, 150, 100, 255], i * 32 + 24);
    bytes.set([255, 128, 128, 128], i * 32 + 28);
  }
  return bytes.buffer;
}

/**
 * One disc at (0, 0, 1), facing away from the origin.
 *
 * @returns The decoded splat.
 */
async function oneDisc(): Promise<SplatAsset> {
  return parseSplat(discs([[0, 0, 1]]), 'disc.splat');
}

const IDENTITY = new Matrix4().toArray();

/**
 * A recipe lighting by the lights alone (no captured colour, no probe), at weight 1.
 *
 * @param lights The lights.
 * @param more Anything else to change.
 * @returns The recipe.
 */
function recipe(
  lights: SplatRecipeLight[],
  more: Partial<SplatLightingRecipe> = {},
): SplatLightingRecipe {
  return {
    version: 1,
    matrixWorld: IDENTITY,
    emissionWeight: 0,
    diffuseWeight: 1,
    wrap: 0,
    twoSided: false,
    pointLightSoftness: 1e-6,
    normalOrigin: [0, 0, 0],
    radianceSH: DARK_RADIANCE_SH,
    lights,
    ...more,
  };
}

/**
 * A white far light of intensity π shining from `position` toward the origin: E = π cos.
 *
 * @param position Where it shines from.
 * @returns The light.
 */
function sun(position: readonly [number, number, number]): SplatRecipeLight {
  return { type: 'directional', color: [1, 1, 1], intensity: Math.PI, position, target: [0, 0, 0] };
}

describe('baking a lighting on the CPU, as the vertex stage lights it', () => {
  it('lights a disc by the cosine of a far light, nothing from behind', async () => {
    const asset = await oneDisc();
    expect(bakeSplatLighting(asset, recipe([sun([0, 0, 5])]))[0]).toBeCloseTo(1, 4);
    const sixty = bakeSplatLighting(asset, recipe([sun([Math.sqrt(3), 0, 1])]));
    expect(sixty[0]).toBeCloseTo(0.5, 4);
    expect(bakeSplatLighting(asset, recipe([sun([0, 0, -5])]))[0]).toBeCloseTo(0, 6);
  });

  it('wraps and lights both sides as asked', async () => {
    const asset = await oneDisc();
    // wrap 1 at a right angle: (0 + 1) / 2.
    expect(bakeSplatLighting(asset, recipe([sun([5, 0, 0])], { wrap: 1 }))[0]).toBeCloseTo(0.5, 4);
    expect(bakeSplatLighting(asset, recipe([sun([0, 0, -5])], { twoSided: true }))[0]).toBeCloseTo(
      1,
      4,
    );
  });

  it('keeps the captured colour alone at emission 1, diffuse 0', async () => {
    const asset = await parseSplat(
      discs([
        [0, 0, 1],
        [1, 2, 3],
        [-4, 0, 2],
      ]),
      'discs.splat',
    );
    const light = bakeSplatLighting(
      asset,
      recipe([sun([0, 0, 5])], { emissionWeight: 1, diffuseWeight: 0 }),
    );
    expect([...light]).toEqual(Array.from({ length: 9 }, () => 1));
  });

  it('reads the probe, a fill and a sky as three does', async () => {
    const asset = await oneDisc();
    const white = DARK_RADIANCE_SH.map((c, i) =>
      i === 0 ? ([3.544908, 3.544908, 3.544908] as const) : c,
    );
    expect(bakeSplatLighting(asset, recipe([], { radianceSH: white }))[0]).toBeCloseTo(1, 4);
    const fill = bakeSplatLighting(
      asset,
      recipe([{ type: 'ambient', color: [1, 0.5, 0], intensity: Math.PI }]),
    );
    expect([...fill].map((v) => Number(v.toFixed(4)))).toEqual([1, 0.5, 0]);
    // A sky straight overhead the disc's face: all sky, no ground.
    const sky = bakeSplatLighting(
      asset,
      recipe([
        {
          type: 'hemisphere',
          color: [1, 1, 1],
          groundColor: [0, 0, 0],
          intensity: Math.PI,
          position: [0, 0, 1],
        },
      ]),
    );
    expect(sky[0]).toBeCloseTo(1, 4);
  });

  it('falls a lamp off with distance, and a spot outside its cone gives nothing', async () => {
    const asset = await oneDisc();
    // Two units above the disc, decay 2: a quarter.
    const lamp = bakeSplatLighting(
      asset,
      recipe([
        {
          type: 'point',
          color: [1, 1, 1],
          intensity: 4 * Math.PI,
          position: [0, 0, 3],
          distance: 0,
          decay: 2,
        },
      ]),
    );
    expect(lamp[0]).toBeCloseTo(1, 4);
    const spot = (target: [number, number, number]): number =>
      bakeSplatLighting(
        asset,
        recipe([
          {
            type: 'spot',
            color: [1, 1, 1],
            intensity: 4 * Math.PI,
            position: [0, 0, 3],
            target,
            distance: 0,
            decay: 2,
            angle: 0.3,
            penumbra: 0,
          },
        ]),
      )[0];
    expect(spot([0, 0, 0])).toBeCloseTo(1, 4);
    expect(spot([5, 0, 3])).toBe(0);
  });

  it('lights the splat where the recipe placed it', async () => {
    const asset = await oneDisc();
    // Turned over: the disc now sits at z = -1 facing -z.
    const turned = new Matrix4().makeRotationX(Math.PI).toArray();
    expect(
      bakeSplatLighting(asset, recipe([sun([0, 0, 5])], { matrixWorld: turned }))[0],
    ).toBeCloseTo(0, 6);
    expect(
      bakeSplatLighting(asset, recipe([sun([0, 0, -5])], { matrixWorld: turned }))[0],
    ).toBeCloseTo(1, 4);
  });

  it('refuses what live lighting refuses', async () => {
    const asset = await oneDisc();
    expect(() => bakeSplatLighting(asset, recipe([], { wrap: 2 }))).toThrow(RangeError);
    expect(() =>
      bakeSplatLighting(asset, recipe(Array.from({ length: 5 }, () => sun([0, 0, 1])))),
    ).toThrow(/up to 4 directional/);
  });

  it('builds live lights that say the same as the recipe', () => {
    const r = recipe([sun([0, 0, 5]), { type: 'ambient', color: [0.2, 0.2, 0.2], intensity: 1 }], {
      wrap: 0.3,
    });
    const { lighting, lights } = recipeToEnvironmentLighting(r);
    expect(lighting.directionalLights).toHaveLength(1);
    expect(lighting.ambientLights?.[0].color.r).toBeCloseTo(0.2);
    expect(lighting.wrap).toBe(0.3);
    expect(lights).toHaveLength(3); // the far light, its target, the fill
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    splat.setEnvironmentLighting(lighting);
    splat.dispose();
  });
});

describe('the .light.bin file', () => {
  it('writes, reads and decodes within a step of the log scale', async () => {
    const asset = await parseSplat(
      discs([
        [0, 0, 1],
        [1, 0, 1],
        [0, 1, 1],
      ]),
      'discs.splat',
    );
    const multipliers = new Float32Array([0.25, 0.5, 1, 2, 4, 1.5, 0, 1, 0.75]);
    const r = recipe([sun([0, 0, 5])]);
    const bake = encodeBakedLighting(asset, multipliers, r);
    expect(bake.minStops).toBe(-16); // the black channel
    expect(bake.maxStops).toBe(2);
    const back = readBakedLighting(writeBakedLighting(bake));
    expect(back.count).toBe(3);
    expect(back.fingerprint).toBe(splatFingerprint(asset));
    expect(back.recipe).toEqual(r);
    const decoded = decodeBakedLighting(back);
    for (const [i, m] of multipliers.entries()) {
      if (m === 0) expect(decoded[i]).toBeLessThan(1e-4);
      else expect(Math.abs(Math.log2(decoded[i] / m))).toBeLessThanOrEqual((18 / 255) * 0.5 + 1e-6);
    }
  });

  it('always reaches 1 and keeps a flat bake flat', async () => {
    const asset = await oneDisc();
    const bake = encodeBakedLighting(asset, new Float32Array([2, 2, 2]));
    expect(bake.minStops).toBe(0);
    expect(bake.maxStops).toBe(1);
    expect([...decodeBakedLighting(bake)]).toEqual([2, 2, 2]);
  });

  it('refuses a file that is not a bake', () => {
    expect(() => readBakedLighting(new Uint8Array([1, 2, 3]))).toThrow(BakedLightingError);
  });

  it('refuses a bake whose range is not finite', async () => {
    const asset = await parseSplat(discs([[0, 0, 1]]), 'one.splat');
    const bake = encodeBakedLighting(asset, new Float32Array([2, 2, 2]));
    expect(() => readBakedLighting(writeBakedLighting({ ...bake, maxStops: Infinity }))).toThrow(
      BakedLightingError,
    );
    expect(() => readBakedLighting(writeBakedLighting({ ...bake, minStops: -Infinity }))).toThrow(
      BakedLightingError,
    );
  });

  it('knows a bake made for another splat', async () => {
    const asset = await parseSplat(
      discs([
        [0, 0, 1],
        [1, 0, 1],
      ]),
      'a.splat',
    );
    const bake = encodeBakedLighting(asset, new Float32Array(6).fill(1));
    expect(bakedLightingMismatch(bake, asset)).toBeUndefined();
    const moved = await parseSplat(
      discs([
        [0, 0, 1],
        [1, 0, 1.01],
      ]),
      'a.splat',
    );
    expect(bakedLightingMismatch(bake, moved)).toMatch(/another version/);
    const more = await parseSplat(
      discs([
        [0, 0, 1],
        [1, 0, 1],
        [2, 0, 1],
      ]),
      'a.splat',
    );
    expect(bakedLightingMismatch(bake, more)).toMatch(/for 2 gaussians and the splat has 3/);
  });
});

describe('drawing a bake (fork edit 42)', () => {
  it('adds one buffer and rebuilds, and null takes both away', () => {
    const splat = new AnimatedGaussianSplat({ capacity: 2 });
    const original = splat.material.vertexNode;
    const storage = splat.storageAttributes().size;
    splat.setBakedLighting({
      rgb: new Uint8Array([0, 0, 0, 255, 255, 255]),
      minStops: -1,
      maxStops: 1,
    });
    expect(splat.material.vertexNode).not.toBe(original);
    expect(splat.storageAttributes().size).toBe(storage + 1);
    const baked = splat.material.vertexNode;
    splat.setBakedLighting({ rgb: new Uint8Array([9, 9, 9]), minStops: 0, maxStops: 2 });
    expect(splat.material.vertexNode).not.toBe(baked);
    expect(splat.storageAttributes().size).toBe(storage + 1);
    splat.setBakedLighting(null);
    expect(splat.storageAttributes().size).toBe(storage);
    splat.dispose();
  });

  it('refuses a bake for more gaussians than the splat has, or a backward range', () => {
    const splat = new AnimatedGaussianSplat({ capacity: 1 });
    expect(() => {
      splat.setBakedLighting({ rgb: new Uint8Array(6), minStops: 0, maxStops: 1 });
    }).toThrow(RangeError);
    expect(() => {
      splat.setBakedLighting({ rgb: new Uint8Array(3), minStops: 1, maxStops: 0 });
    }).toThrow(RangeError);
    splat.dispose();
  });

  it("createSplatObject draws the asset's bake, and refuses one for another splat", async () => {
    const asset = await oneDisc();
    const bake = encodeBakedLighting(asset, new Float32Array([0.5, 0.5, 0.5]));
    const drawn = createSplatObject({ ...asset, bakedLighting: bake }, { colorSpace: 'linear' });
    expect(drawn).toBeInstanceOf(AnimatedGaussianSplat);
    const other = await parseSplat(discs([[0, 0, 2]]), 'other.splat');
    expect(() => createSplatObject(other, { bakedLighting: bake })).toThrow(BakedLightingError);
  });
});

describe("the splat module reads an entry's bakedLighting", () => {
  /**
   * The module's loader, over a fake engine context.
   *
   * @returns The loader and the service.
   */
  function loader(options: Parameters<typeof splat>[0] = {}) {
    let registered: ((url: string, entry: object, ctx: object) => Promise<SplatAsset>) | undefined;
    const module = splat(options);
    // What went in the scene; a renderer whose node library learns a light type.
    const inScene: object[] = [];
    const service = module.init({
      scene: { add: (object: object) => inScene.push(object) },
      camera: {},
      renderer: { library: { addLight: () => undefined } },
      assets: { registerLoader: (_type: string, fn: typeof registered) => (registered = fn) },
    } as never) as SplatService;
    const ctx = { registry: { urlFor: (_id: string, path: string) => `/assets/${path}` } };
    return {
      load: (entry: object) => registered!('/assets/arena.splat', entry, ctx),
      service,
      inScene,
    };
  }

  it('draws the bake beside the splat, and warns and draws unbaked when it is for another', async () => {
    const file = discs([[0, 0, 1]]);
    const asset = await parseSplat(file, 'arena.splat');
    const good = writeBakedLighting(encodeBakedLighting(asset, new Float32Array([2, 2, 2])));
    const stale = writeBakedLighting(
      encodeBakedLighting(
        await parseSplat(discs([[0, 0, 3]]), 'x.splat'),
        new Float32Array(3).fill(1),
      ),
    );
    const files: Partial<Record<string, BodyInit>> = {
      '/assets/arena.splat': file,
      '/assets/arena.light.bin': good as Uint8Array<ArrayBuffer>,
      '/assets/stale.light.bin': stale as Uint8Array<ArrayBuffer>,
    };
    const fetch = vi.fn((url: string) =>
      Promise.resolve(
        files[url] === undefined ? new Response(null, { status: 404 }) : new Response(files[url]),
      ),
    );
    vi.stubGlobal('fetch', fetch);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { load } = loader();
      const baked = await load({
        id: 'arena',
        type: 'splat',
        src: 'arena.splat',
        bakedLighting: 'arena.light.bin',
      });
      expect(baked.bakedLighting?.count).toBe(1);
      expect(warn).not.toHaveBeenCalled();

      const unbaked = await load({
        id: 'arena',
        type: 'splat',
        src: 'arena.splat',
        bakedLighting: 'stale.light.bin',
      });
      expect(unbaked.bakedLighting).toBeUndefined();
      expect(warn).toHaveBeenLastCalledWith(
        expect.stringMatching(/"arena" is drawn unbaked: .*another version/),
      );

      const missing = await load({
        id: 'arena',
        type: 'splat',
        src: 'arena.splat',
        bakedLighting: 'gone.light.bin',
      });
      expect(missing.bakedLighting).toBeUndefined();
      expect(warn).toHaveBeenLastCalledWith(expect.stringMatching(/404/));
    } finally {
      warn.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('reads the shadow sources beside the splat onto its objects, and warns past a bad file', async () => {
    const spot = {
      type: 'spot',
      position: [0, 3, 0],
      direction: [0, -1, 0],
      angle: 0.5,
      range: 6,
      softness: 0.2,
      strength: 0.6,
    } as const;
    const files: Partial<Record<string, BodyInit>> = {
      '/assets/arena.splat': discs([[0, 0, 1]]),
      '/assets/arena.shadows.json': writeShadowSources([spot]),
      '/assets/bad.shadows.json': JSON.stringify({ version: 1, sources: [{ type: 'area' }] }),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          files[url] === undefined ? new Response(null, { status: 404 }) : new Response(files[url]),
        ),
      ),
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { load, service } = loader();
      const asset = await load({
        id: 'arena',
        type: 'splat',
        src: 'arena.splat',
        shadowSources: 'arena.shadows.json',
      });
      expect(asset.shadowSources).toEqual([spot]);
      expect(shadowSourcesOf(service.add(asset))).toEqual([spot]);
      expect(warn).not.toHaveBeenCalled();

      const without = await load({
        id: 'arena',
        type: 'splat',
        src: 'arena.splat',
        shadowSources: 'bad.shadows.json',
      });
      expect(without.shadowSources).toBeUndefined();
      expect(shadowSourcesOf(service.add(without))).toEqual([]);
      expect(warn).toHaveBeenLastCalledWith(
        expect.stringMatching(/"arena" has no shadow sources: .*sources\[0\]/),
      );
    } finally {
      warn.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('reads the light probe grid beside the splat onto its objects, and warns past a bad file', async () => {
    const grid = {
      spacing: 1,
      bounds: { min: [0, 1, 0], max: [0, 1, 0] },
      layerYs: [1],
      dims: { nx: 1, nz: 1 },
      probes: [{ sh: Array.from({ length: 27 }, (_, i) => i / 10) }],
    };
    const files: Partial<Record<string, BodyInit>> = {
      '/assets/arena.splat': discs([[0, 0, 1]]),
      '/assets/arena.probes.json': writeLightProbeGrid(grid),
      '/assets/bad.probes.json': JSON.stringify({ ...grid, probes: [] }),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          files[url] === undefined ? new Response(null, { status: 404 }) : new Response(files[url]),
        ),
      ),
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { load, service, inScene } = loader();
      const asset = await load({
        id: 'arena',
        type: 'splat',
        src: 'arena.splat',
        lightProbes: 'arena.probes.json',
      });
      expect(asset.lightProbes?.probes[0].sh).toEqual(grid.probes[0].sh);
      expect(lightProbesOf(service.add(asset))).toBe(asset.lightProbes);
      expect(warn).not.toHaveBeenCalled();
      // The place's grid lights the scene's meshes: the light came in with it.
      expect(inScene.filter((o) => o instanceof GridProbeLight)).toHaveLength(1);
      // And a game that says no gets none.
      const off = loader({ meshLightProbes: false });
      off.service.add(
        await off.load({
          id: 'arena',
          type: 'splat',
          src: 'arena.splat',
          lightProbes: 'arena.probes.json',
        }),
      );
      expect(off.inScene.some((o) => o instanceof GridProbeLight)).toBe(false);

      const without = await load({
        id: 'arena',
        type: 'splat',
        src: 'arena.splat',
        lightProbes: 'bad.probes.json',
      });
      expect(without.lightProbes).toBeUndefined();
      expect(lightProbesOf(service.add(without))).toBeNull();
      expect(warn).toHaveBeenLastCalledWith(
        expect.stringMatching(/"arena" has no light probes: .*probes/),
      );
    } finally {
      warn.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});
