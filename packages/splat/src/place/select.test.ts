/**
 * The streaming place's index and its level choice, on a small octree made here: a row of leaves
 * along z, five levels each halving the gaussians, the way `splat-transform` writes a bundle.
 */
import { describe, expect, it } from 'vitest';

import { readPlaceIndex, type LodMetaJson } from './placeIndex.js';
import {
  buildLodTable,
  chooseLevels,
  createLodHeap,
  fovScaleOf,
  leafCoverage,
  type LodView,
} from './select.js';

const LEVELS = 5;

/**
 * A bundle of `leaves` leaves one metre apart along z, level 0 holding `finest` gaussians per leaf
 * and each coarser level half; one file per level.
 *
 * @param leaves Leaves.
 * @param finest Gaussians per leaf at level 0.
 * @returns The `lod-meta.json`.
 */
function bundle(leaves: number, finest: number): LodMetaJson {
  const children = Array.from({ length: leaves }, (_, n) => {
    const lods: Record<string, { file: number; offset: number; count: number }> = {};
    for (let level = 0; level < LEVELS; level += 1) {
      const count = Math.max(1, Math.round(finest / 2 ** level));
      lods[String(level)] = { file: level, offset: n * count, count };
    }
    return { bound: { min: [-0.5, -0.5, n - 0.5], max: [0.5, 0.5, n + 0.5] }, lods };
  });
  return {
    version: 1,
    lodLevels: LEVELS,
    filenames: Array.from({ length: LEVELS }, (_, level) => `${String(level)}_0/meta.json`),
    // a two-level tree: the reader must find the leaves under inner nodes
    tree: {
      bound: { min: [-1, -1, -1], max: [1, 1, leaves] },
      children: [{ children: children.slice(0, 3) }, { children: children.slice(3) }],
    },
  };
}

/**
 * The camera at z = `z`, looking down +z (or -z).
 *
 * @param z Position along the row.
 * @param forward 1 to look down +z, -1 for -z.
 * @returns The view.
 */
function view(z: number, forward = 1): LodView {
  return { x: 0, y: 0, z, fx: 0, fy: 0, fz: forward, fovScale: 1, behindPenalty: 5, scale: 1 };
}

describe('readPlaceIndex', () => {
  it('flattens the leaves, their slices and the files', () => {
    const index = readPlaceIndex(bundle(8, 1000), 'http://cdn.test/street/lod-meta.json');
    expect(index.levels).toBe(LEVELS);
    expect(index.leafCount).toBe(8);
    expect(index.files.map((f) => f.metaUrl)[2]).toBe('http://cdn.test/street/2_0/meta.json');
    expect(index.files.map((f) => f.level)).toEqual([0, 1, 2, 3, 4]);
    expect(index.files[0]?.count).toBe(8000);
    expect(index.levelCounts).toEqual([8000, 4000, 2000, 1000, 504]);
    // leaf 5, level 1: file 1, offset 5 * 500
    expect(index.sliceFile[5 * LEVELS + 1]).toBe(1);
    expect(index.sliceOffset[5 * LEVELS + 1]).toBe(2500);
    expect(index.sliceCount[5 * LEVELS + 1]).toBe(500);
    expect(index.box.min[2]).toBeCloseTo(-0.5);
    expect(index.box.max[2]).toBeCloseTo(7.5);
  });

  it('refuses what is not a bundle index', () => {
    expect(() => readPlaceIndex({ lodLevels: 0, filenames: [], tree: {} }, 'http://x/')).toThrow(
      /lodLevels/,
    );
    const bad = bundle(2, 10);
    const leaf = (bad.tree.children?.[0]?.children?.[0] ?? {}) as {
      lods: Record<string, { file: number; count: number }>;
    };
    leaf.lods['0'] = { file: 9, count: 5 };
    expect(() => readPlaceIndex(bad, 'http://x/')).toThrow(/not listed/);
  });
});

describe('choosing levels', () => {
  const index = readPlaceIndex(bundle(40, 10_000), 'http://x/lod-meta.json');
  const table = buildLodTable(index, 0, LEVELS - 1);
  const coverage = new Float32Array(index.leafCount);
  const chosen = new Int16Array(index.leafCount);
  const heap = createLodHeap(index.leafCount);

  it('starts every leaf at its coarsest level and knows the two ends', () => {
    expect([...table.startLod].every((lod) => lod === LEVELS - 1)).toBe(true);
    expect(table.totalStartCount).toBe(40 * 625);
    expect(table.totalFinestCount).toBe(40 * 10_000);
  });

  it('shows everything at its finest when it fits, and only the coarsest when nothing more does', () => {
    leafCoverage(index, view(0), coverage);
    expect(chooseLevels(table, coverage, 10_000_000, chosen, heap)).toBe(400_000);
    expect([...chosen].every((lod) => lod === 0)).toBe(true);
    expect(chooseLevels(table, coverage, 1000, chosen, heap)).toBe(25_000);
    expect([...chosen].every((lod) => lod === LEVELS - 1)).toBe(true);
  });

  it('spends the budget near the camera: finest close, coarser far, never over', () => {
    leafCoverage(index, view(0), coverage);
    const spent = chooseLevels(table, coverage, 100_000, chosen, heap);
    expect(spent).toBeLessThanOrEqual(100_000);
    expect(spent).toBeGreaterThan(90_000);
    expect(chosen[0]).toBe(0);
    // a far leaf's coarse step is worth a lot (its error weighs 9x per level), so it may get one step finer
    expect(chosen[39]).toBeGreaterThanOrEqual(LEVELS - 2);
    // levels never get finer with distance
    for (let n = 1; n < index.leafCount; n += 1)
      expect(chosen[n]).toBeGreaterThanOrEqual(chosen[n - 1]);
  });

  it('follows the camera', () => {
    leafCoverage(index, view(39, -1), coverage);
    chooseLevels(table, coverage, 100_000, chosen, heap);
    expect(chosen[39]).toBe(0);
    expect(chosen[0]).toBeGreaterThanOrEqual(LEVELS - 2);
    for (let n = 1; n < index.leafCount; n += 1)
      expect(chosen[n]).toBeLessThanOrEqual(chosen[n - 1]);
  });

  it('counts a leaf behind the camera as further than one ahead', () => {
    const ahead = new Float32Array(index.leafCount);
    const behind = new Float32Array(index.leafCount);
    leafCoverage(index, view(20, 1), ahead);
    leafCoverage(index, view(20, -1), behind);
    // leaf 25 is 5 m ahead in the first view and 5 m behind in the second: 5 times as far, 1/25 the coverage
    expect(behind[25] / ahead[25]).toBeCloseTo(1 / 25, 3);
    expect(leafCoverage(index, { ...view(20, 1), behindPenalty: 1 }, behind)[15]).toBeCloseTo(
      ahead[25],
      6,
    );
  });

  it('a wider view counts as further', () => {
    expect(fovScaleOf(45, 1)).toBeCloseTo(1, 6);
    expect(fovScaleOf(90, 16 / 9)).toBeGreaterThan(2);
    // a portrait phone: the narrower, horizontal half-angle decides
    expect(fovScaleOf(60, 0.5)).toBeCloseTo(
      (Math.tan(Math.PI / 6) * 0.5) / Math.tan(Math.PI / 8),
      6,
    );
  });

  it('a coarsest-only table starts and ends at the coarsest level', () => {
    const coarse = buildLodTable(index, LEVELS - 1, LEVELS - 1);
    leafCoverage(index, view(0), coverage);
    expect(chooseLevels(coarse, coverage, 10_000_000, chosen, heap)).toBe(25_000);
    expect([...chosen].every((lod) => lod === LEVELS - 1)).toBe(true);
  });
});

describe('a single SOG as a place', () => {
  it('is one level cut into pieces with the file box, and starts and ends at that level', async () => {
    const { singleSogIndex } = await import('./place.js');
    const count = 600_000;
    const index = singleSogIndex(
      {
        version: 2,
        count,
        means: { mins: [-1, -2, -3], maxs: [1, 2, 3], files: ['means_l.webp', 'means_u.webp'] },
        scales: { codebook: [], files: ['scales.webp'] },
        quats: { files: ['quats.webp'] },
        sh0: { codebook: [], files: ['sh0.webp'] },
      },
      'http://x/room/meta.json',
      'meta.json',
    );
    expect(index.levels).toBe(1);
    expect(index.leafCount).toBe(3);
    expect([...index.sliceCount]).toEqual([262_144, 262_144, count - 2 * 262_144]);
    expect([...index.sliceOffset]).toEqual([0, 262_144, 2 * 262_144]);
    // log-space means: the box is sign(v) * (exp(|v|) - 1)
    expect(index.box.max[1]).toBeCloseTo(Math.exp(2) - 1, 5);
    expect(index.box.min[2]).toBeCloseTo(-(Math.exp(3) - 1), 5);
    const table = buildLodTable(index, 0, 0);
    expect(table.totalStartCount).toBe(count);
    expect(table.totalFinestCount).toBe(count);
  });
});
