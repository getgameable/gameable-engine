import { Euler, Matrix4, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { directionFromAngles, estimateKeyLightFromSH } from './keyLight';
import {
  bakeLightProbeGrid,
  createLightProbeGrid,
  createPlaceLightProbes,
  lightProbesOf,
  readLightProbeGrid,
  rotateLightProbeSH,
  setLightProbesOf,
  shFromPanorama,
  writeLightProbeGrid,
} from './lightProbeGrid';

/** Radiance SH (three's order, flat RGB) of an ambient level plus one directional light. */
function probe(ambient: number, light: number, dir: [number, number, number]): number[] {
  const [x, y, z] = dir;
  const basis = [
    0.282095,
    0.488603 * y,
    0.488603 * z,
    0.488603 * x,
    1.092548 * x * y,
    1.092548 * y * z,
    0.315392 * (3 * z * z - 1),
    1.092548 * x * z,
    0.546274 * (x * x - y * y),
  ];
  const out: number[] = [];
  for (let i = 0; i < 9; i += 1) {
    // Ambient is a constant radiance: only band 0, 4 pi Y00 * a... projected as a * sqrt(4 pi).
    const value = light * basis[i] + (i === 0 ? ambient * 3.5449077 : 0);
    out.push(value, value, value);
  }
  return out;
}

describe('estimateKeyLightFromSH', () => {
  it('reads the direction of a light from its first band', () => {
    const dir = directionFromAngles(-70, 40);
    const key = estimateKeyLightFromSH(probe(0.2, 3, dir));
    expect(key.azimuth).toBeCloseTo(-70, 3);
    expect(key.elevation).toBeCloseTo(40, 3);
    expect(key.keyToFill).toBeGreaterThan(1.5);
    expect(key.confidence).toBeGreaterThan(0.5);
  });

  it('takes nine RGB triples, the engine radianceSH shape, too', () => {
    const flat = probe(0.1, 2, directionFromAngles(120, 55));
    const nested = Array.from(
      { length: 9 },
      (_, i) => [flat[i * 3], flat[i * 3 + 1], flat[i * 3 + 2]] as [number, number, number],
    );
    expect(estimateKeyLightFromSH(nested).azimuth).toBeCloseTo(120, 3);
  });

  it('holds a light from below the horizon at the minimum elevation', () => {
    const key = estimateKeyLightFromSH(probe(0.2, 3, directionFromAngles(10, -30)));
    expect(key.elevation).toBeCloseTo(20, 3);
    expect(key.azimuth).toBeCloseTo(10, 3);
  });

  it('reports no key for even light', () => {
    const key = estimateKeyLightFromSH(probe(1, 0, [0, 1, 0]));
    expect(key.confidence).toBe(0);
  });

  it('rejects too few or non-finite coefficients', () => {
    expect(() => estimateKeyLightFromSH([1, 2, 3])).toThrow(RangeError);
    const bad = probe(0.2, 1, [0, 1, 0]);
    bad[4] = NaN;
    expect(() => estimateKeyLightFromSH(bad)).toThrow(RangeError);
  });
});

describe('createLightProbeGrid', () => {
  /** Two layers of 3 x 2 probes whose band 0 encodes their own position. */
  function grid(): Parameters<typeof createLightProbeGrid>[0] {
    const probes = [];
    const layerYs = [1, 2];
    for (const y of layerYs)
      for (let iz = 0; iz < 2; iz += 1)
        for (let ix = 0; ix < 3; ix += 1) {
          const sh = new Array<number>(27).fill(0);
          sh[0] = ix; // red of band 0 = x index
          sh[1] = iz; // green of band 0 = z index
          sh[2] = y; // blue of band 0 = layer height
          probes.push({ p: [ix * 2, y, iz * 2], sh });
        }
    return {
      spacing: 2,
      bounds: { min: [0, 1, 0], max: [4, 2, 2] },
      layerYs,
      dims: { nx: 3, nz: 2 },
      probes,
    };
  }

  it('blends the nearest probes within and across layers', () => {
    const sampler = createLightProbeGrid(grid());
    const out = new Float32Array(27);
    sampler.sample(3, 1.5, 1, out);
    expect(out[0]).toBeCloseTo(1.5, 5);
    expect(out[1]).toBeCloseTo(0.5, 5);
    expect(out[2]).toBeCloseTo(1.5, 5);
  });

  it('clamps outside the bounds', () => {
    const sampler = createLightProbeGrid(grid());
    const out = sampler.sample(-10, 9, 99, new Float32Array(27));
    expect(out[0]).toBeCloseTo(0, 5);
    expect(out[1]).toBeCloseTo(1, 5);
    expect(out[2]).toBeCloseTo(2, 5);
  });

  it('rejects a grid whose probes do not match its sizes', () => {
    const bad = { ...grid(), dims: { nx: 4, nz: 2 } };
    expect(() => createLightProbeGrid(bad)).toThrow(RangeError);
  });

  it("reads the proof-of-concept app's files, and writes and reads back its own", () => {
    const poc = grid();
    expect(readLightProbeGrid(JSON.stringify(poc)).dims).toEqual({ nx: 3, nz: 2 });
    const frame = new Matrix4().makeTranslation(1, 2, 3).toArray();
    const text = writeLightProbeGrid({
      ...poc,
      frame,
      probes: poc.probes.map((p) => ({ ...p, sh: Float32Array.from(p.sh) })),
    });
    const back = readLightProbeGrid(text);
    expect(back.version).toBe(1);
    expect(back.frame).toEqual(frame);
    expect(Array.from(back.probes[4].sh)).toEqual(Array.from(poc.probes[4].sh));
  });

  it('refuses a file out of place, naming where', () => {
    const poc = grid();
    expect(() => readLightProbeGrid('{')).toThrow(/not JSON/);
    expect(() => readLightProbeGrid({ ...poc, version: 2 })).toThrow(/version/);
    expect(() => readLightProbeGrid({ ...poc, spacing: 0 })).toThrow(/spacing/);
    expect(() => readLightProbeGrid({ ...poc, frame: [1, 2] })).toThrow(/frame/);
    expect(() => readLightProbeGrid({ ...poc, probes: poc.probes.slice(1) })).toThrow(/probes/);
    const broken = poc.probes.map((p, i) =>
      i === 3 ? { ...p, sh: [...Array.from(p.sh).slice(1), NaN] } : p,
    );
    expect(() => readLightProbeGrid({ ...poc, probes: broken })).toThrow(/probes\[3\]\.sh/);
  });

  it('keeps a grid on a splat object', () => {
    const object = { userData: {} as Record<string, unknown> };
    expect(lightProbesOf(object)).toBeNull();
    const data = grid();
    setLightProbesOf(object, data);
    expect(lightProbesOf(object)).toBe(data);
    setLightProbesOf(object, null);
    expect(lightProbesOf(object)).toBeNull();
  });
});

/** A panorama of `width` x `width / 2`, linear RGB, each pixel from its direction. */
function panorama(width: number, light: (x: number, y: number, z: number) => number) {
  const height = width / 2;
  const data = new Float32Array(width * height * 3);
  for (let row = 0; row < height; row += 1)
    for (let column = 0; column < width; column += 1) {
      const latitude = Math.PI / 2 - ((row + 0.5) * Math.PI) / height;
      const longitude = ((column + 0.5) / width - 0.5) * 2 * Math.PI;
      const v = light(
        Math.cos(latitude) * Math.cos(longitude),
        Math.sin(latitude),
        Math.cos(latitude) * Math.sin(longitude),
      );
      data.fill(v, (row * width + column) * 3, (row * width + column) * 3 + 3);
    }
  return { width, height, data, channels: 3 as const };
}

describe('shFromPanorama', () => {
  it('gives an even light as band 0 alone, a * sqrt(4 pi)', () => {
    const sh = shFromPanorama(panorama(128, () => 1));
    expect(sh[0]).toBeCloseTo(3.5449, 2);
    for (let i = 3; i < 27; i += 1) expect(Math.abs(sh[i])).toBeLessThan(1e-3);
  });

  it('finds a light from above, and only above', () => {
    const sh = shFromPanorama(panorama(128, (_x, y) => (y > 0 ? 1 : 0)));
    // band 1: y is coefficient 1, z 2, x 3 (red of each)
    expect(sh[3]).toBeGreaterThan(0.5);
    expect(Math.abs(sh[6])).toBeLessThan(1e-3);
    expect(Math.abs(sh[9])).toBeLessThan(1e-3);
    expect(estimateKeyLightFromSH(sh, { minElevation: 0 }).elevation).toBeCloseTo(90, 0);
  });
});

describe('createPlaceLightProbes', () => {
  /** One probe at the grid frame's origin, a light from +x. */
  const one = {
    spacing: 1,
    bounds: { min: [0, 0, 0], max: [0, 0, 0] },
    layerYs: [0],
    dims: { nx: 1, nz: 1 },
    probes: [{ sh: probe(0.2, 2, [1, 0, 0]) }],
  };

  it('reads where the place stands, the light turned with it', () => {
    // The place moved 5 along x and turned a quarter about y: +x of the grid looks along -z.
    const place = new Matrix4()
      .makeTranslation(5, 0, 0)
      .multiply(new Matrix4().makeRotationY(Math.PI / 2));
    const reader = createPlaceLightProbes(one);
    const sh = new Float32Array(27);
    expect(reader.at(place.elements, 5, 0, 0, sh)).toBe(true);
    const expected = probe(0.2, 2, [0, 0, -1]);
    for (let i = 0; i < 27; i += 1) expect(sh[i]).toBeCloseTo(expected[i], 5);
  });

  it("takes the grid's frame into the splat's space, and says no well outside it", () => {
    const frame = new Matrix4().makeTranslation(0, 0, 10).toArray();
    const reader = createPlaceLightProbes({ ...one, frame });
    const sh = new Float32Array(27);
    const identity = new Matrix4().elements;
    expect(reader.at(identity, 0, 0, 10, sh)).toBe(true);
    sh.fill(7);
    expect(reader.at(identity, 0, 0, 0, sh)).toBe(false);
    expect(sh[0]).toBe(7);
    // A spacing across, or a metre up, is still the grid's.
    expect(reader.at(identity, 0.9, 0.9, 10, sh)).toBe(true);
  });
});

describe('rotateLightProbeSH', () => {
  it('turns a light with its place: the light from d comes from R d', () => {
    const matrix = new Matrix4().makeRotationFromEuler(new Euler(0.4, -1.1, 0.7));
    const dir = directionFromAngles(30, 50);
    const turned = new Vector3(...dir).applyMatrix4(matrix);
    const rotated = rotateLightProbeSH(probe(0.3, 2, dir), matrix.elements);
    const expected = probe(0.3, 2, [turned.x, turned.y, turned.z]);
    for (let i = 0; i < 27; i += 1) expect(rotated[i]).toBeCloseTo(expected[i], 5);
  });

  it('leaves the light as it is for no turn, and takes a place scale out', () => {
    const sh = probe(0.3, 2, directionFromAngles(-80, 20));
    const scaled = new Matrix4().makeScale(3, 3, 3);
    const rotated = rotateLightProbeSH(sh, scaled.elements);
    for (let i = 0; i < 27; i += 1) expect(rotated[i]).toBeCloseTo(sh[i], 5);
  });
});

describe('bakeLightProbeGrid', () => {
  /** A square wall of gaussians across x = `at`, `size` metres, one colour. */
  function wall(at: number, size: number, value: number, positions: number[], colors: number[]) {
    for (let y = -size; y <= size; y += 0.1)
      for (let z = -size; z <= size; z += 0.1) {
        positions.push(at, y, z);
        colors.push(value, value, value, 255);
      }
  }

  it('lights each probe from the bright wall it can see, and a wall between hides it', async () => {
    const positions: number[] = [];
    const colors: number[] = [];
    wall(3, 3, 255, positions, colors);
    wall(-3, 3, 20, positions, colors);
    const open = await bakeLightProbeGrid(
      { positions, colors, colorSpace: 'linear' },
      { min: [0, 0, 0], max: [0, 0, 0], spacing: 1, layerYs: [0] },
    );
    // band 1 x (coefficient 3, red): the light comes from +x
    const openX = open.probes[0].sh[9];
    expect(openX).toBeGreaterThan(0);
    // A dark wall at x = 1.5 between the probe and the bright one.
    wall(1.5, 3, 20, positions, colors);
    const progress: number[] = [];
    const hidden = await bakeLightProbeGrid(
      { positions, colors, colorSpace: 'linear' },
      { min: [0, 0, 0], max: [0, 0, 0], spacing: 1, layerYs: [0] },
      { onProgress: (done) => progress.push(done) },
    );
    expect(Math.abs(hidden.probes[0].sh[9])).toBeLessThan(openX * 0.2);
    expect(progress).toEqual([1]);
  });

  it('lays the probes out over the box, layer by layer, and keeps the frame', async () => {
    const positions: number[] = [];
    const colors: number[] = [];
    wall(3, 1, 200, positions, colors);
    const frame = new Matrix4().makeTranslation(0, -5, 0).toArray();
    const grid = await bakeLightProbeGrid(
      { positions, colors },
      { min: [-1, 0, -1], max: [1.5, 0, 1], spacing: 1, layerYs: [2, 1] },
      { frame },
    );
    expect(grid.dims).toEqual({ nx: 3, nz: 3 });
    expect(grid.layerYs).toEqual([1, 2]);
    expect(grid.probes).toHaveLength(18);
    expect(grid.probes[0].p).toEqual([-1, 1, -1]);
    expect(grid.bounds).toEqual({ min: [-1, 1, -1], max: [1, 2, 1] });
    expect(grid.frame).toEqual(frame);
    expect(() => readLightProbeGrid(writeLightProbeGrid(grid))).not.toThrow();
  });

  it('refuses an empty layout or too many probes, and stops when told', async () => {
    const cloud = { positions: [0, 0, 0], colors: [255, 255, 255, 255] };
    await expect(
      bakeLightProbeGrid(cloud, { min: [0, 0, 0], max: [0, 0, 0], spacing: 1, layerYs: [] }),
    ).rejects.toThrow(RangeError);
    await expect(
      bakeLightProbeGrid(cloud, { min: [0, 0, 0], max: [99, 0, 99], spacing: 0.5, layerYs: [1] }),
    ).rejects.toThrow(/at most/);
    const stop = new AbortController();
    stop.abort(new Error('stopped'));
    await expect(
      bakeLightProbeGrid(
        cloud,
        { min: [0, 0, 0], max: [1, 0, 1], spacing: 1, layerYs: [1] },
        { signal: stop.signal },
      ),
    ).rejects.toThrow('stopped');
  });
});
