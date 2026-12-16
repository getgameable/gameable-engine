/**
 * A crowd's even levels (`crowdLevels.ts`): the order holds every point once, each level's first part is spread evenly
 * (more evenly than a random pick of as many), a patch never takes points from the other side of the surface, and a
 * patch's sums are the moments of the points it holds.
 */
import { describe, expect, it } from 'vitest';

import {
  CROWD_ENTRY_WORDS,
  CROWD_LEVEL_COUNT,
  CROWD_LEVEL_HEADER_WORDS,
  crowdLevelCore,
  crowdLevelKept,
  crowdLevelPoints,
  crowdLevelWords,
  type CrowdLevelPoints,
} from './crowdLevels.js';

/** A seeded random (mulberry32). */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Points on a surface: each a small flat disc facing along its normal, of the given colour and opacity.
 *
 * @param places Centres, xyz a point.
 * @param normals Normals, xyz a point.
 * @param size The discs' size (m).
 * @param colors Colour and opacity, four a point.
 * @returns The points.
 */
function surface(
  places: number[],
  normals: number[],
  size: number,
  colors: number[],
): CrowdLevelPoints {
  const count = places.length / 3;
  const covariance = new Float32Array(count * 6);
  for (let i = 0; i < count; i++) {
    const nx = normals[i * 3],
      ny = normals[i * 3 + 1],
      nz = normals[i * 3 + 2];
    // size^2 (I - n n^T) + a thousandth of it along n
    const a = size * size;
    const thin = a * 1e-3;
    covariance[i * 6] = a - (a - thin) * nx * nx;
    covariance[i * 6 + 1] = -(a - thin) * nx * ny;
    covariance[i * 6 + 2] = -(a - thin) * nx * nz;
    covariance[i * 6 + 3] = a - (a - thin) * ny * ny;
    covariance[i * 6 + 4] = -(a - thin) * ny * nz;
    covariance[i * 6 + 5] = a - (a - thin) * nz * nz;
  }
  return {
    count,
    center: Float32Array.from(places),
    covariance,
    color: Float32Array.from(colors),
    normal: Float32Array.from(normals),
    correction: new Uint8Array(count),
  };
}

/** `count` points evenly at random on a unit sphere, facing out, all white and opaque. */
function sphere(count: number, seed = 1): CrowdLevelPoints {
  const next = random(seed);
  const places: number[] = [];
  const colors: number[] = [];
  for (let i = 0; i < count; i++) {
    const z = 2 * next() - 1;
    const t = 2 * Math.PI * next();
    const r = Math.sqrt(1 - z * z);
    places.push(r * Math.cos(t), r * Math.sin(t), z);
    colors.push(1, 1, 1, 1);
  }
  return surface(places, places, 0.01, colors);
}

/** Each point's distance to its nearest other among `ids` (brute force). */
function nearestDistances(points: CrowdLevelPoints, ids: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let a = 0; a < ids.length; a++) {
    let best = Infinity;
    for (let b = 0; b < ids.length; b++) {
      if (a === b) continue;
      const i = ids[a] * 3,
        j = ids[b] * 3;
      const d = Math.hypot(
        points.center[i] - points.center[j],
        points.center[i + 1] - points.center[j + 1],
        points.center[i + 2] - points.center[j + 2],
      );
      if (d < best) best = d;
    }
    out.push(best);
  }
  return out;
}

/** The spread of values about their mean, as a share of the mean. */
function variation(values: number[]): number {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const v = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
  return Math.sqrt(v) / mean;
}

describe("a crowd's even levels", () => {
  it('holds every point once in its order, and each level its own entries at the header’s places', async () => {
    const points = sphere(5000);
    const at = 700;
    const { words } = await crowdLevelWords(points, at);
    expect(words[0]).toBe(5000);
    expect(words[1]).toBe(CROWD_ENTRY_WORDS);
    const order = words.subarray(CROWD_LEVEL_HEADER_WORDS, CROWD_LEVEL_HEADER_WORDS + 5000);
    expect(new Set(order).size).toBe(5000);
    expect(Math.max(...order)).toBe(4999);
    let next = at + CROWD_LEVEL_HEADER_WORDS + 5000;
    for (let L = 1; L < CROWD_LEVEL_COUNT; L++) {
      expect(words[2 + L]).toBe(next);
      next += crowdLevelKept(5000, L) * CROWD_ENTRY_WORDS;
    }
    expect(words.length).toBe(next - at);
  });

  it('spreads each level’s first part evenly: its nearest-neighbour distances vary far less than a random pick’s', async () => {
    const points = sphere(8000, 3);
    const { words } = await crowdLevelWords(points);
    const order = words.subarray(CROWD_LEVEL_HEADER_WORDS, CROWD_LEVEL_HEADER_WORDS + 8000);
    const next = random(9);
    for (const L of [2, 4, 6]) {
      const n = crowdLevelKept(8000, L);
      const even = nearestDistances(points, order.subarray(0, n));
      // a random pick of as many (Fisher-Yates' first n)
      const pick = Array.from({ length: 8000 }, (_, i) => i);
      for (let i = 0; i < n; i++) {
        const j = i + Math.floor(next() * (8000 - i));
        [pick[i], pick[j]] = [pick[j], pick[i]];
      }
      const randomPick = nearestDistances(points, pick.slice(0, n));
      // a random pick's nearest distances vary by about half their mean; the even order's by under a quarter
      expect(variation(even)).toBeLessThan(0.25);
      expect(variation(even)).toBeLessThan(variation(randomPick) / 2);
      // and no two kept points sit on top of each other: the closest pair is at least a third of the mean gap
      const mean = even.reduce((a, b) => a + b, 0) / even.length;
      expect(Math.min(...even)).toBeGreaterThan(mean / 3);
    }
  });

  it('never gives a point to a patch on the other side of the surface (a thin sheet’s front and back)', async () => {
    // two sheets 2 mm apart, the front red facing +z, the back blue facing -z, each 3,000 points
    const next = random(5);
    const places: number[] = [];
    const normals: number[] = [];
    const colors: number[] = [];
    for (let side = 0; side < 2; side++)
      for (let i = 0; i < 3000; i++) {
        places.push(next() * 0.3, next() * 0.3, side === 0 ? 0.001 : -0.001);
        normals.push(0, 0, side === 0 ? 1 : -1);
        colors.push(side === 0 ? 1 : 0, 0, side === 0 ? 0 : 1, 1);
      }
    const points = surface(places, normals, 0.004, colors);
    const { words } = await crowdLevelWords(points);
    const f = new Float32Array(words.buffer);
    for (let L = 1; L < CROWD_LEVEL_COUNT; L++) {
      const base = words[2 + L];
      for (let r = 0; r < crowdLevelKept(6000, L); r++) {
        const e = base + r * CROWD_ENTRY_WORDS;
        const red = f[e + 15],
          blue = f[e + 17];
        // a patch is all red or all blue: never a mix
        expect(Math.min(red, blue)).toBeLessThan(1e-6);
        // and its centre stays on its own sheet's side
        const point = words[CROWD_LEVEL_HEADER_WORDS + r];
        const z = points.center[point * 3 + 2] + f[e + 2];
        expect(Math.sign(z)).toBe(Math.sign(points.center[point * 3 + 2]));
      }
    }
  });

  it('sums a patch as the moments of its points: the weighted centre, spread and colour', async () => {
    // three points in a row on a plane facing +z, the outer two half as opaque: one patch at the last levels
    const points = surface(
      [0, 0, 0, 0.01, 0, 0, 0.02, 0, 0],
      [0, 0, 1, 0, 0, 1, 0, 0, 1],
      0.005,
      [1, 0, 0, 0.5, 0, 1, 0, 1, 0, 0, 1, 0.5],
    );
    const { words } = await crowdLevelWords(points);
    const f = new Float32Array(words.buffer);
    const L = CROWD_LEVEL_COUNT - 1;
    expect(crowdLevelKept(3, L)).toBe(1);
    const e = words[2 + L];
    const k = words[CROWD_LEVEL_HEADER_WORDS];
    // weights: opacity (held under 0.995) times area times the share seen (all seen: nothing in front), the areas equal
    const w = [0.5, 0.995, 0.5];
    const sum = w[0] + w[1] + w[2];
    const xs = [0, 0.01, 0.02];
    const mx = xs.reduce((a, x, i) => a + w[i] * x, 0) / sum;
    expect(points.center[k * 3] + f[e]).toBeCloseTo(mx, 7);
    // spread along x: each disc's own xx plus its place's square about the centre
    const own = points.covariance[0];
    const xx = xs.reduce((a, x, i) => a + w[i] * (own + (x - mx) ** 2), 0) / sum;
    expect(f[e + 3]).toBeCloseTo(xx, 8);
    // colour: the weighted red, green and blue
    expect(f[e + 15]).toBeCloseTo(0.5 / sum, 6);
    expect(f[e + 16]).toBeCloseTo(0.995 / sum, 6);
    expect(f[e + 17]).toBeCloseTo(0.5 / sum, 6);
    // depth: -ln(1 - opacity) times area, summed
    const area = Math.sqrt(
      points.covariance[0] * points.covariance[3] -
        points.covariance[1] ** 2 +
        points.covariance[0] * points.covariance[5] -
        points.covariance[2] ** 2 +
        points.covariance[3] * points.covariance[5] -
        points.covariance[4] ** 2,
    );
    expect(f[e + 18]).toBeCloseTo(area * (2 * -Math.log(0.5) - Math.log(0.005)), 9);
  });

  it('puts the points covered from outside first out, and leaves them out of every patch (a dark layer under a sheet)', async () => {
    // a white sheet facing +z of 4,000 points, and 1,000 black points 3 mm under it facing +z too (a trained
    // character's dark points under the skin): every black point is covered, so each is eliminated before any white
    const next = random(11);
    const places: number[] = [];
    const normals: number[] = [];
    const colors: number[] = [];
    for (let i = 0; i < 5000; i++) {
      const under = i >= 4000;
      // (the dark ones well inside the sheet's edge: a point near the edge is partly seen, and counts as partly seen)
      const span = under ? 0.14 : 0.2;
      const from = under ? 0.03 : 0;
      places.push(from + next() * span, from + next() * span, under ? -0.003 : 0);
      normals.push(0, 0, 1);
      colors.push(under ? 0 : 1, under ? 0 : 1, under ? 0 : 1, 0.9);
    }
    const points = surface(places, normals, 0.004, colors);
    const { words } = await crowdLevelWords(points);
    const f = new Float32Array(words.buffer);
    const order = words.subarray(CROWD_LEVEL_HEADER_WORDS, CROWD_LEVEL_HEADER_WORDS + 5000);
    // every black point is among the last 1,000 of the order (those that go first)
    for (let r = 0; r < 4000; r++) expect(order[r]).toBeLessThan(4000);
    // and every patch is all but white: a covered point counts only by what is seen of it through the gaps of the
    // random sheet above it (a few hundredths at most), so a patch of two is at least 95 % white, of 16 or more 99.5 %
    for (let L = 1; L < CROWD_LEVEL_COUNT; L++) {
      const base = words[2 + L];
      for (let r = 0; r < crowdLevelKept(5000, L); r++)
        expect(f[base + r * CROWD_ENTRY_WORDS + 15]).toBeGreaterThan(L >= 4 ? 0.995 : 0.95);
    }
  });

  it('measures a kept point’s gaps along its surface: towards its neighbours, not through the surface', async () => {
    const points = sphere(8000, 13);
    const { words } = await crowdLevelWords(points);
    const f = new Float32Array(words.buffer);
    for (const L of [3, 6]) {
      const base = words[2 + L];
      const n = crowdLevelKept(8000, L);
      for (let r = 0; r < n; r += 7) {
        const e = base + r * CROWD_ENTRY_WORDS;
        const point = words[CROWD_LEVEL_HEADER_WORDS + r];
        const [x, y, z] = [0, 1, 2].map((c) => points.center[point * 3 + c]);
        // the gaps' spread along the sphere's normal (n G n) is small beside their spread along the surface
        const g = [f[e + 9], f[e + 10], f[e + 11], f[e + 12], f[e + 13], f[e + 14]];
        const along = g[0] * x * x + g[3] * y * y + g[5] * z * z + 2 * (g[1] * x * y + g[2] * x * z + g[4] * y * z);
        const trace = g[0] + g[3] + g[5];
        expect(trace).toBeGreaterThan(0);
        expect(along / trace).toBeLessThan(0.2);
      }
    }
  });

  it('reads the points from either record layout', () => {
    const bound = new Float32Array(2 * 36);
    bound.set([1, 2, 3, 0, 4, 5, 6, 7, 8, 9, 0, 1, 0.1, 0.2, 0.3, 0.4], 36);
    bound[36 + 27] = 0;
    bound[36 + 31] = 1;
    bound[36 + 35] = 0;
    const a = crowdLevelPoints(bound, 2, false);
    expect([...a.center.subarray(3, 6)]).toEqual([1, 2, 3]);
    expect([...a.covariance.subarray(6, 12)]).toEqual([4, 5, 6, 7, 8, 9]);
    expect(a.correction[1]).toBe(1);
    expect([...a.normal.subarray(3, 6)]).toEqual([0, 1, 0]);
    const compact = new Float32Array(24);
    compact.set([1, 2, 3, 0, 4, 5, 6, 7, 8, 9, 0, 0, 0.1, 0.2, 0.3, 0.4, 0, 0, 0, 0, 0, 0, 1, 0]);
    const b = crowdLevelPoints(compact, 1, true);
    expect([...b.normal]).toEqual([0, 0, 1]);
    expect(b.color[3]).toBeCloseTo(0.4, 6);
  });

  it('works out the same words from its own text alone, as a worker runs it', async () => {
    const points = sphere(3000, 7);
    // the worker is built from this function's text (createCrowdLevelPool): the same text, made into a function here
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call
    const alone = new Function(`return (${crowdLevelCore.toString()});`)() as typeof crowdLevelCore;
    const { words } = await crowdLevelWords(points, 40);
    expect([...alone(points, 40)]).toEqual([...words]);
  });
});
