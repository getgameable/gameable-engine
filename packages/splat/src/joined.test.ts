/**
 * Several layers of points as one splat: the pure parts. A layer's file unpacked as three's own
 * loader unpacks it, a gaussian put through a matrix, the room a layer takes, and when a move of
 * the view asks for a sort. The object itself runs on a graphics card and is looked at in the
 * world-walk example.
 */
import { gzipSync } from 'node:zlib';

import { Matrix3, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { decodeSpzGaussians, moveNeedsSort, placeGaussians, takeSlotRuns } from './joined.js';
import { createSlotAllocator } from './slots.js';
import { parseSplat } from './static.js';

/** A small generator, so a test's "any" gaussians are the same every run. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

/**
 * The bytes of an `.spz` file before gzip: `count` gaussians with every field different.
 *
 * @param count How many gaussians.
 * @param version 2 (three bytes a turn) or 3 (the smallest three of four, packed).
 * @param degree The spherical-harmonics degree the file says it holds (its bytes are zeros).
 * @returns The bytes.
 */
function spzBytes(count: number, version: 2 | 3, degree = 0): Uint8Array {
  const random = seeded(42 + count + version);
  const header = new Uint8Array(16);
  const view = new DataView(header.buffer);
  view.setUint32(0, 0x5053474e, true);
  view.setUint32(4, version, true);
  view.setUint32(8, count, true);
  header[12] = degree;
  header[13] = 12;
  const byte = (): number => Math.floor(random() * 256);
  const positions = new Uint8Array(count * 9);
  for (let i = 0; i < count * 3; i += 1) {
    // Up to 60 m either way, 12 fractional bits, negative ones too.
    const value = Math.round((random() - 0.5) * 120 * 4096) & 0xffffff;
    positions[i * 3] = value & 0xff;
    positions[i * 3 + 1] = (value >> 8) & 0xff;
    positions[i * 3 + 2] = (value >> 16) & 0xff;
  }
  const alphas = Uint8Array.from({ length: count }, byte);
  const colours = Uint8Array.from({ length: count * 3 }, byte);
  // Sizes from a millimetre to a few metres.
  const scales = Uint8Array.from({ length: count * 3 }, () => 50 + Math.floor(random() * 130));
  const rotations =
    version === 3
      ? Uint8Array.from({ length: count * 4 }, byte)
      : Uint8Array.from({ length: count * 3 }, byte);
  const harmonics = new Uint8Array(count * ([0, 3, 8, 15][degree] ?? 0) * 3);
  const parts = [header, positions, alphas, colours, scales, rotations, harmonics];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/**
 * The same bytes as three's own loader reads them.
 *
 * @param bytes The file before gzip.
 * @returns The loader's centres, covariances and colours.
 */
async function byTheLoader(
  bytes: Uint8Array,
): Promise<{ position: Float32Array; covariance: Float32Array; color: Uint8ClampedArray }> {
  const gz = gzipSync(bytes);
  const file = new ArrayBuffer(gz.byteLength);
  new Uint8Array(file).set(gz);
  const { geometry } = await parseSplat(file, 'layer.spz');
  return {
    position: geometry.getAttribute('position').array as Float32Array,
    covariance: geometry.getAttribute('covariance').array as Float32Array,
    color: geometry.getAttribute('color').array as Uint8ClampedArray,
  };
}

describe('a layer unpacked for the joined splat', () => {
  for (const version of [2, 3] as const) {
    it(`is what three's own loader reads, gaussian for gaussian (version ${String(version)})`, async () => {
      const bytes = spzBytes(500, version);
      const loaded = await byTheLoader(bytes);
      const layer = decodeSpzGaussians(bytes, null);
      expect(layer.count).toBe(500);
      for (let i = 0; i < 500; i += 1) {
        for (let axis = 0; axis < 3; axis += 1) {
          expect(layer.center[i * 4 + axis]).toBe(loaded.position[i * 3 + axis]);
        }
        expect(layer.center[i * 4 + 3]).toBe(1);
        const mine = [
          layer.covA[i * 4],
          layer.covA[i * 4 + 1],
          layer.covA[i * 4 + 2],
          layer.covA[i * 4 + 3],
          layer.covB[i * 4],
          layer.covB[i * 4 + 1],
        ];
        // The same sums in another order: equal to a few parts in ten million of the largest.
        const largest = Math.max(...mine.map(Math.abs), 1e-30);
        for (let k = 0; k < 6; k += 1) {
          expect(Math.abs(mine[k] - loaded.covariance[i * 6 + k]) / largest).toBeLessThan(2e-6);
        }
        expect(layer.covB[i * 4 + 2]).toBe(0);
        expect(layer.covB[i * 4 + 3]).toBe(0);
        // The colour word is the loader's four bytes, red lowest.
        const word = layer.color[i];
        expect(word & 255).toBe(loaded.color[i * 4]);
        expect((word >>> 8) & 255).toBe(loaded.color[i * 4 + 1]);
        expect((word >>> 16) & 255).toBe(loaded.color[i * 4 + 2]);
        expect(word >>> 24).toBe(loaded.color[i * 4 + 3]);
      }
    });
  }

  it('skips view-dependent colour a file carries', async () => {
    const bytes = spzBytes(20, 2, 1);
    const loaded = await byTheLoader(bytes);
    const layer = decodeSpzGaussians(bytes, null);
    expect(layer.count).toBe(20);
    expect(layer.center[4]).toBe(loaded.position[3]);
  });

  it('says the box of its centres', () => {
    const layer = decodeSpzGaussians(spzBytes(300, 2), null);
    for (let axis = 0; axis < 3; axis += 1) {
      let low = Infinity;
      let high = -Infinity;
      for (let i = 0; i < 300; i += 1) {
        low = Math.min(low, layer.center[i * 4 + axis]);
        high = Math.max(high, layer.center[i * 4 + axis]);
      }
      expect(layer.min[axis]).toBe(low);
      expect(layer.max[axis]).toBe(high);
    }
  });

  it('refuses what is not an spz of version 2 or 3', () => {
    expect(() => decodeSpzGaussians(new Uint8Array(4), null)).toThrow(/shorter than its header/);
    expect(() => decodeSpzGaussians(new Uint8Array(32), null)).toThrow(/not an spz file/);
    const four = spzBytes(1, 2);
    new DataView(four.buffer).setUint32(4, 4, true);
    expect(() => decodeSpzGaussians(four, null)).toThrow(/version 4 is not read here/);
    expect(() => decodeSpzGaussians(spzBytes(3, 2).subarray(0, 40), null)).toThrow(
      /not as long as it says/,
    );
  });

  it('puts each gaussian through the matrix on the way, as placeGaussians does after', async () => {
    const bytes = spzBytes(400, 2);
    // A layer's own kind of matrix: turned over, turned about up, a little lean, scaled, moved.
    const matrix = new Matrix4()
      .compose(
        new Vector3(56.9, 0.585 + 1.35, 85.2),
        new Quaternion()
          .setFromAxisAngle(new Vector3(0, 1, 0), (-170 * Math.PI) / 180)
          .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.016))
          .multiply(new Quaternion(1, 0, 0, 0)),
        new Vector3(2.4435692, 2.4435692, 2.4435692),
      )
      .toArray();
    const direct = decodeSpzGaussians(bytes, matrix);
    const loaded = await byTheLoader(bytes);
    const after = placeGaussians(loaded.position, loaded.covariance, loaded.color, matrix);
    expect(after.count).toBe(direct.count);
    for (let i = 0; i < direct.count * 4; i += 1) {
      expect(direct.center[i]).toBeCloseTo(after.center[i], 3);
      expect(Math.abs(direct.covA[i] - after.covA[i])).toBeLessThan(
        2e-5 * Math.max(1e-12, Math.abs(direct.covA[i]), Math.abs(direct.covA[(i >> 2) * 4])),
      );
    }
    expect([...direct.color]).toEqual([...after.color]);
    for (let axis = 0; axis < 3; axis += 1) {
      expect(direct.min[axis]).toBeCloseTo(after.min[axis], 3);
      expect(direct.max[axis]).toBeCloseTo(after.max[axis], 3);
    }
  });
});

describe('a gaussian put through a matrix', () => {
  /** One gaussian: a centre, a covariance (six numbers) and a colour. */
  const one = {
    position: [1, 2, 3],
    // Long along x (1 m), thin along y (1 cm), 10 cm along z.
    covariance: [1, 0, 0, 0.0001, 0, 0.01],
    color: [10, 20, 30, 200],
  };

  it('is left as it is by no matrix', () => {
    const out = placeGaussians(one.position, one.covariance, one.color, null);
    expect([...out.center]).toEqual([1, 2, 3, 1]);
    const cov = [...out.covA, ...out.covB].map((n) => Math.fround(n));
    expect(cov).toEqual([1, 0, 0, 0.0001, 0, 0.01, 0, 0].map((n) => Math.fround(n)));
    expect(out.color[0]).toBe((10 | (20 << 8) | (30 << 16) | (200 << 24)) >>> 0);
    expect(out.min).toEqual([1, 2, 3]);
    expect(out.max).toEqual([1, 2, 3]);
  });

  it('grows with the square of a scale, and moves with the matrix', () => {
    const matrix = new Matrix4().makeScale(3, 3, 3).setPosition(10, 20, 30).toArray();
    const out = placeGaussians(one.position, one.covariance, one.color, matrix);
    expect([...out.center]).toEqual([13, 26, 39, 1]);
    expect(out.covA[0]).toBeCloseTo(9, 5);
    expect(out.covA[3]).toBeCloseTo(0.0009, 8);
    expect(out.covB[1]).toBeCloseTo(0.09, 6);
  });

  it('turns with a turn: long along x becomes long along z', () => {
    // A quarter turn about y takes +x to -z.
    const matrix = new Matrix4().makeRotationY(Math.PI / 2).toArray();
    const out = placeGaussians(one.position, one.covariance, one.color, matrix);
    expect(out.covA[0]).toBeCloseTo(0.01, 6); // c00: what was along z
    expect(out.covA[3]).toBeCloseTo(0.0001, 8); // c11: up is up
    expect(out.covB[1]).toBeCloseTo(1, 6); // c22: what was along x
    expect(out.covA[1]).toBeCloseTo(0, 8);
    expect(out.covA[2]).toBeCloseTo(0, 6);
    expect(out.covB[0]).toBeCloseTo(0, 8);
  });

  it('is M S M^T for any matrix, and stays symmetric', () => {
    const random = seeded(7);
    for (let round = 0; round < 50; round += 1) {
      const axis = new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
      const scale = 0.2 + random() * 4;
      const matrix = new Matrix4().compose(
        new Vector3(random() * 100, random() * 10, random() * 100),
        new Quaternion().setFromAxisAngle(axis, random() * Math.PI * 2),
        new Vector3(scale, scale, scale),
      );
      // Any covariance: B B^T of any 3 x 3.
      const b = Array.from({ length: 9 }, () => random() - 0.5);
      const s = new Matrix3()
        .set(b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8])
        .multiply(new Matrix3().set(b[0], b[3], b[6], b[1], b[4], b[7], b[2], b[5], b[8]));
      const e = s.elements; // column by column
      const covariance = [e[0], e[3], e[6], e[4], e[7], e[8]];
      const out = placeGaussians([0, 0, 0], covariance, [0, 0, 0, 0], matrix.toArray());
      const m = new Matrix3().setFromMatrix4(matrix);
      const want = m.clone().multiply(s).multiply(m.clone().transpose()).elements;
      const got = [out.covA[0], out.covA[1], out.covA[2], out.covA[3], out.covB[0], out.covB[1]];
      const expected = [want[0], want[3], want[6], want[4], want[7], want[8]];
      const size = Math.max(...expected.map(Math.abs));
      for (let k = 0; k < 6; k += 1) {
        expect(Math.abs(got[k] - expected[k]) / size).toBeLessThan(1e-5);
      }
      // What a covariance must be: no negative size along any axis.
      expect(got[0]).toBeGreaterThanOrEqual(0);
      expect(got[3]).toBeGreaterThanOrEqual(0);
      expect(got[5]).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('the room a layer takes', () => {
  it('is one run when one run holds it', () => {
    const slots = createSlotAllocator(1000);
    expect(takeSlotRuns(slots, 400)).toEqual([{ offset: 0, count: 400 }]);
    expect(slots.used).toBe(400);
    expect(takeSlotRuns(slots, 0)).toEqual([]);
  });

  it('is several runs when a layer let go left room in pieces', () => {
    const slots = createSlotAllocator(1000);
    const a = takeSlotRuns(slots, 300) ?? [];
    const b = takeSlotRuns(slots, 300) ?? [];
    const c = takeSlotRuns(slots, 300) ?? [];
    expect([a, b, c].map((runs) => runs.length)).toEqual([1, 1, 1]);
    // The first and the last go: 300 free at the front, 400 at the back, no run of 600.
    for (const run of [...a, ...c]) slots.free(run);
    expect(slots.largestFree).toBe(400);
    const runs = takeSlotRuns(slots, 600) ?? [];
    expect(runs.reduce((sum, run) => sum + run.count, 0)).toBe(600);
    expect(runs.length).toBe(2);
    // No two runs share a slot, and none touches the layer that stayed.
    const taken = new Set<number>();
    for (const run of [...runs, ...b]) {
      for (let slot = run.offset; slot < run.offset + run.count; slot += 1) {
        expect(taken.has(slot)).toBe(false);
        taken.add(slot);
      }
    }
    expect(slots.available).toBe(100);
  });

  it('is nothing, and takes nothing, when there is not room for all of it', () => {
    const slots = createSlotAllocator(1000);
    takeSlotRuns(slots, 700);
    expect(takeSlotRuns(slots, 301)).toBeNull();
    expect(slots.used).toBe(700);
    expect(takeSlotRuns(slots, 300)).toEqual([{ offset: 700, count: 300 }]);
  });
});

describe('when a move of the view asks for a sort', () => {
  // A view 90 degrees wide and about 59 high: the projection's two scales.
  const sx = 1;
  const sy = 16 / 9;

  it('does not for a small move, whichever way', () => {
    expect(moveNeedsSort(0.2, 0, 0, sx, sy)).toBe(false);
    expect(moveNeedsSort(0, 0, 0.2, sx, sy)).toBe(false);
  });

  it('does not for a move straight on, up to two metres', () => {
    expect(moveNeedsSort(0, 0, -1, sx, sy)).toBe(false);
    expect(moveNeedsSort(0, 0, -1.99, sx, sy)).toBe(false);
    expect(moveNeedsSort(0, 0, -2.01, sx, sy)).toBe(true);
  });

  it('does not for a move towards any point on the screen', () => {
    // A rider's view looks down a little: the way it goes is above the middle of the screen.
    expect(moveNeedsSort(0, 0.25, -1, sx, sy)).toBe(false);
    expect(moveNeedsSort(0.9, 0, -1, sx, sy)).toBe(false);
  });

  it('does for a move sideways, backwards or towards a point off the screen', () => {
    expect(moveNeedsSort(0.3, 0, 0, sx, sy)).toBe(true);
    expect(moveNeedsSort(0, 0, 0.3, sx, sy)).toBe(true);
    expect(moveNeedsSort(1.1, 0, -1, sx, sy)).toBe(true);
    expect(moveNeedsSort(0, 0.6, -1, sx, sy)).toBe(true);
  });
});
