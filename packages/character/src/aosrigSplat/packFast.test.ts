import { describe, expect, it } from 'vitest';
import { parseGaussianPly } from './format.js';
import type { GaussianPly } from './format.js';
import { BOUND_SLICE, createBoundInputs, createChunkedInputs } from './boundSplatNode.js';
import { ownLanes } from './corrective.js';
import { HIDDEN_SPLIT_LANE, hiddenLanes } from './mouthHidden.js';
import { harmonicSteps, packGaussianChunk, packGaussianSplit } from './packFast.js';
import {
  evenSplitNormals,
  restPointsOf,
  restPointsOfSplit,
  splitNormals,
  wholeInputs,
} from './runtime.js';
import { evenOutPoints } from './restNormals.js';

/**
 * The packer written field by field, by name: the reference the fast one must match bit for bit.
 *
 * @param ply The character's gaussians.
 * @param bindings Their parsed bindings (`bindings.bin`).
 * @param translation The package's row-major 4×4 transform; its translation is added to every
 *   centre.
 * @param start The chunk's first gaussian.
 * @param count The chunk's gaussian count.
 * @returns The chunk's records, its harmonics and their count per gaussian.
 */
function packByName(
  ply: GaussianPly,
  bindings: Float32Array,
  translation: number[],
  start: number,
  count: number,
): { records: Float32Array; sh: Float32Array; shCount: number } {
  const records = new Float32Array(count * 44),
    sh = new Float32Array(Math.max(1, count * ply.shCount));
  let hasSh = false;
  const get = (i: number, name: string): number => {
    const value = ply.data.getFloat32(
      i * ply.stride +
        (ply.properties.get(name) ??
          (() => {
            throw new Error(`missing PLY ${name}`);
          })()) *
          4,
      true,
    );
    if (!Number.isFinite(value)) throw new Error(`aosrig-splat: nonfinite PLY ${name}`);
    return value;
  };
  for (let n = 0; n < count; n++) {
    const i = start + n,
      o = n * 44;
    records[o] = get(i, 'x') + translation[3];
    records[o + 1] = get(i, 'y') + translation[7];
    records[o + 2] = get(i, 'z') + translation[11];
    records[o + 3] = 1;
    let w = get(i, 'rot_0'),
      x = get(i, 'rot_1'),
      y = get(i, 'rot_2'),
      z = get(i, 'rot_3');
    const length = Math.hypot(w, x, y, z);
    if (length < 1e-12) throw new Error('aosrig-splat: zero PLY quaternion');
    w /= length;
    x /= length;
    y /= length;
    z /= length;
    const r = [
      1 - 2 * (y * y + z * z),
      2 * (x * y - z * w),
      2 * (x * z + y * w),
      2 * (x * y + z * w),
      1 - 2 * (x * x + z * z),
      2 * (y * z - x * w),
      2 * (x * z - y * w),
      2 * (y * z + x * w),
      1 - 2 * (x * x + y * y),
    ];
    const s = [
      Math.exp(2 * get(i, 'scale_0')),
      Math.exp(2 * get(i, 'scale_1')),
      Math.exp(2 * get(i, 'scale_2')),
    ];
    if (s.some((v) => !Number.isFinite(v) || v <= 0 || v > 3.4028234663852886e38))
      throw new Error('aosrig-splat: invalid Gaussian scale');
    const cov = (a: number, b: number): number =>
      r[a * 3] * s[0] * r[b * 3] +
      r[a * 3 + 1] * s[1] * r[b * 3 + 1] +
      r[a * 3 + 2] * s[2] * r[b * 3 + 2];
    records.set([cov(0, 0), cov(0, 1), cov(0, 2), cov(1, 1), cov(1, 2), cov(2, 2), 0, 0], o + 4);
    records.set(
      [
        0.5 + 0.28209479177387814 * get(i, 'f_dc_0'),
        0.5 + 0.28209479177387814 * get(i, 'f_dc_1'),
        0.5 + 0.28209479177387814 * get(i, 'f_dc_2'),
        1 / (1 + Math.exp(-get(i, 'opacity'))),
      ],
      o + 12,
    );
    records.set(bindings.subarray(i * 28, (i + 1) * 28), o + 16);
    for (let k = 0; k < ply.shCount; k++) {
      const value = get(i, `f_rest_${String(k)}`);
      sh[n * ply.shCount + k] = value;
      if (value !== 0) hasSh = true;
    }
  }
  return { records, sh: hasSh ? sh : new Float32Array(1), shCount: hasSh ? ply.shCount : 0 };
}

/** A binary PLY of `n` splats with `sh` harmonics, filled from a seeded sequence. */
function randomPly(n: number, sh: number): Uint8Array {
  const names = [
    'x',
    'y',
    'z',
    'f_dc_0',
    'f_dc_1',
    'f_dc_2',
    ...Array.from({ length: sh }, (_, k) => `f_rest_${String(k)}`),
    'opacity',
    'scale_0',
    'scale_1',
    'scale_2',
    'rot_0',
    'rot_1',
    'rot_2',
    'rot_3',
  ];
  const text = new TextEncoder().encode(
    `ply\nformat binary_little_endian 1.0\nelement vertex ${String(n)}\n` +
      names.map((p) => `property float ${p}\n`).join('') +
      'end_header\n',
  );
  const out = new Uint8Array(text.length + n * names.length * 4);
  out.set(text);
  const v = new DataView(out.buffer, text.length);
  let seed = 12345;
  const next = (): number => {
    seed = (seed * 1103515245 + 12345) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < n; i++)
    names.forEach((name, k) => {
      const r = next();
      const value = name.startsWith('scale')
        ? -9 + 6 * r
        : name.startsWith('f_rest')
          ? (r - 0.5) * 0.8
          : (r - 0.5) * 4;
      v.setFloat32((i * names.length + k) * 4, value, true);
    });
  return out;
}

describe('packGaussianChunk', () => {
  it('gives the by-name reference’s records and harmonics bit for bit', () => {
    for (const sh of [0, 9, 45]) {
      const n = 300;
      const ply = parseGaussianPly(randomPly(n, sh), n);
      const bindings = new Float32Array(n * 28).map((_, i) => (i % 29) * 0.25);
      const t = [1, 0, 0, 0.01, 0, 1, 0, 1.31, 0, 0, 1, -0.02];
      const a = packByName(ply, bindings, t, 17, 250),
        b = packGaussianChunk(ply, bindings, t, 17, 250);
      expect(b.shCount).toBe(a.shCount);
      expect([...new Uint32Array(b.records.buffer)]).toEqual([
        ...new Uint32Array(a.records.buffer),
      ]);
      expect([...new Uint32Array(b.sh.buffer)]).toEqual([...new Uint32Array(a.sh.buffer)]);
    }
  });
});

describe('packGaussianSplit', () => {
  it('writes the split layout bit for bit as packing then splitting does, lanes and rest points too', async () => {
    for (const [plySh, wide] of [
      [45, 45],
      [9, 45],
      [0, 45],
      [0, 0],
    ] as const) {
      const n = 300;
      const ply = parseGaussianPly(randomPly(n, plySh), n);
      const bindings = new Float32Array(n * 28).map((_, i) => (i % 29) * 0.25);
      const t = [1, 0, 0, 0.01, 0, 1, 0, 1.31, 0, 0, 1, -0.02];
      const start = 17,
        count = 250,
        at = 5;
      // the old way: records, the lanes on them, then the split into a chunk at row `at`
      const packed = packGaussianChunk(ply, bindings, t, start, count);
      const corrections = [
        {
          fade: Float32Array.from({ length: n }, (_, i) => (i % 7) / 7),
          side: new Uint8Array(n).fill(1),
        },
      ];
      ownLanes(packed.records, start, count, corrections);
      const hidden = {
        count: 3,
        plugs: 1,
        band: 1,
        row: new Uint32Array([20, 40, 60]),
        kind: new Uint8Array([1, 2, 3]),
        upper: new Uint32Array([7, 8, 9]),
        lower: new Uint32Array([10, 11, 12]),
      } as unknown as Parameters<typeof hiddenLanes>[3];
      hiddenLanes(packed.records, start, count, hidden);
      const aux = new Float32Array([3, 4, 5]);
      const steps = await harmonicSteps([ply], wide);
      const want = createBoundInputs(at + count, wide, aux, steps);
      want.add(packed.records, packed.sh, packed.shCount, count, at);
      // the new way: straight into the split layout, the lanes written there
      const got = createBoundInputs(at + count, wide, aux, steps);
      packGaussianSplit(ply, bindings, t, start, count, got, at, wide);
      ownLanes(got.floats, start, count, corrections, { stride: 36, at });
      hiddenLanes(got.uints, start, count, hidden, { stride: 12, at, lanes: HIDDEN_SPLIT_LANE });
      expect([...new Uint32Array(got.floats.buffer)]).toEqual([
        ...new Uint32Array(want.floats.buffer),
      ]);
      expect([...got.uints]).toEqual([...want.uints]);
      expect([...new Uint32Array(got.extra.buffer)]).toEqual([
        ...new Uint32Array(want.extra.buffer),
      ]);
      // the rest points read from either are the same
      expect([...restPointsOfSplit(got.floats, got.uints, at, count)]).toEqual([
        ...restPointsOf(packed.records, count),
      ]);
    }
  });
});

describe('splitNormals', () => {
  it('puts the rest normals where the inputs from packed records put them, face points told apart the same way', () => {
    const n = 40;
    const ply = parseGaussianPly(randomPly(n, 0), n);
    const bindings = new Float32Array(n * 28).map((_, i) =>
      i % 28 === 11 ? (i % 3) - 1 : (i % 29) * 0.25,
    );
    const t = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
    // a field whose normal is made from the centre, and flipped for a face point
    const field = {
      normalsOf(
        centres: Float32Array,
        stride: number,
        count: number,
        onHead: (i: number) => boolean,
        out = new Float32Array(count * 3),
      ): Float32Array {
        for (let i = 0; i < count; i++) {
          const s = onHead(i) ? -1 : 1;
          out[i * 3] = s * (centres[i * stride] ?? 0);
          out[i * 3 + 1] = s * (centres[i * stride + 1] ?? 0);
          out[i * 3 + 2] = 1;
        }
        return out;
      },
    };
    const packed = packGaussianChunk(ply, bindings, t, 0, n);
    const want = createBoundInputs(n + 2, 0, new Float32Array(1));
    const recordsNormals = field.normalsOf(
      packed.records,
      44,
      n,
      (i) => (packed.records[i * 44 + 27] ?? 0) > 0,
    );
    want.add(packed.records, packed.sh, packed.shCount, n, 2, recordsNormals);
    const got = createBoundInputs(n + 2, 0, new Float32Array(1));
    packGaussianSplit(ply, bindings, t, 0, n, got, 2, 0);
    splitNormals(field, got.floats, 2, n);
    expect([...new Uint32Array(got.floats.buffer)]).toEqual([
      ...new Uint32Array(want.floats.buffer),
    ]);
  });
});

describe('evenSplitNormals', () => {
  it('evens out the normals in the split layout exactly as the records path evens a piece', () => {
    const n = 300;
    const ply = parseGaussianPly(randomPly(n, 0), n);
    const bindings = new Float32Array(n * 28).map((_, i) => (i % 29) * 0.25);
    const t = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
    // a normal made from the centre: neighbours differ, so the evening moves them
    const normalsOf = (centres: ArrayLike<number>, stride: number, count: number): Float32Array => {
      const out = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        out[i * 3] = Math.sin(centres[i * stride] ?? 0);
        out[i * 3 + 1] = Math.cos(centres[i * stride + 1] ?? 0);
        out[i * 3 + 2] = 1;
      }
      return out;
    };
    const packed = packGaussianChunk(ply, bindings, t, 0, n);
    const recordsNormals = normalsOf(packed.records, 44, n);
    evenOutPoints(packed.records, 44, n, recordsNormals);
    const want = createBoundInputs(n + 3, 0, new Float32Array(1));
    want.add(packed.records, packed.sh, packed.shCount, n, 3, recordsNormals);
    const got = createBoundInputs(n + 3, 0, new Float32Array(1));
    packGaussianSplit(ply, bindings, t, 0, n, got, 3, 0);
    splitNormals({ normalsOf }, got.floats, 3, n);
    evenSplitNormals(got.floats, 3, 3 + n);
    expect([...new Uint32Array(got.floats.buffer)]).toEqual([
      ...new Uint32Array(want.floats.buffer),
    ]);
  });
});

/**
 * Where two arrays first differ bit for bit, or -1 (a whole-array `toEqual` on 600k values is slow).
 *
 * @param a One array.
 * @param b The other.
 * @returns The first differing 32-bit word, the shorter length when only the lengths differ, or -1.
 */
function firstDifference(a: Float32Array | Uint32Array, b: Float32Array | Uint32Array): number {
  const x = new Uint32Array(a.buffer, a.byteOffset, a.length);
  const y = new Uint32Array(b.buffer, b.byteOffset, b.length);
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) if (x[i] !== y[i]) return i;
  return x.length === y.length ? -1 : n;
}

describe('the WebGL inputs', () => {
  it('packed straight into one chunk of the character, are the whole inputs the records gave, bit for bit', async () => {
    for (const [plySh, wide] of [
      [45, 45],
      [9, 45],
      [0, 0],
    ] as const) {
      // more gaussians than a slice, so the fill pauses between slices
      const n = BOUND_SLICE + 900;
      const ply = parseGaussianPly(randomPly(n, plySh), n);
      const bindings = new Float32Array(n * 28).map((_, i) => (i % 29) * 0.25);
      const t = [1, 0, 0, 0.01, 0, 1, 0, 1.31, 0, 0, 1, -0.02];
      const corrections = [
        {
          fade: Float32Array.from({ length: n }, (_, i) => (i % 7) / 7),
          side: new Uint8Array(n).fill(1),
        },
      ];
      const aux = new Float32Array([3, 4, 5, 6]);
      // before: the 44-float records, their lanes, then the split into the whole inputs
      const packed = packGaussianChunk(ply, bindings, t, 0, n);
      ownLanes(packed.records, 0, n, corrections);
      const steps = await harmonicSteps([ply], wide);
      const want = createBoundInputs(n, wide, aux, steps);
      want.add(packed.records, packed.sh, packed.shCount, n, 0);
      // now: one chunk the size of the character, filled slice by slice in the split layout
      const chunked = createChunkedInputs(n, wide, aux, n, steps);
      let pauses = 0;
      const done = await chunked.fill(
        0,
        n,
        (out, local, from, m) => {
          packGaussianSplit(ply, bindings, t, from, m, out, local, chunked.shCount);
          ownLanes(out.floats, from, m, corrections, { stride: 36, at: local });
        },
        () => {
          pauses += 1;
          return Promise.resolve();
        },
      );
      expect(done).toHaveLength(1);
      expect(pauses).toBeGreaterThan(0);
      const got = wholeInputs(chunked);
      expect(got.count).toBe(want.count);
      expect(got.shAt).toBe(want.shAt);
      expect(got.shCount).toBe(want.shCount);
      expect(firstDifference(got.floats, want.floats)).toBe(-1);
      expect(firstDifference(got.uints, want.uints)).toBe(-1);
      expect(firstDifference(got.extra, want.extra)).toBe(-1);
    }
  });

  it('refuses inputs that are not one full chunk', () => {
    const chunked = createChunkedInputs(10, 0, new Float32Array(3), 4);
    expect(() => wholeInputs(chunked)).toThrow(/one full chunk/);
  });
});
