/**
 * The record split the TSL deformation reads: floats stay floats, and every lane the WGSL
 * reads as integer bits moves into the integer half unchanged. A lane left behind would reach
 * the GPU as a denormal float, which a WebGL texture read may flush to zero.
 */
import { context, storage } from 'three/tsl';
import { StorageInstancedBufferAttribute, Vector4 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  BOUND_FLOAT_VEC4S,
  BOUND_UINT_VEC4S,
  createBoundInputs,
  createBoundSplatNode,
  createChunkedInputs,
  CROWD_LEVELS,
  crowdBoundProgram,
  sharedBoundProgram,
  splitBoundRecords,
} from './boundSplatNode.js';
import { NO_LIP_SHADE } from './lipShade.js';
import type { GaussianPly } from './format.js';
import { harmonicByte, harmonicSteps, harmonicWords, SH_LEVELS } from './packFast.js';

/**
 * The harmonic bytes of `aux` words laid out by `auxWords`: they start after the steps.
 *
 * @param words The words.
 * @param shAt Where the steps start.
 * @param shCount Harmonics a gaussian.
 * @returns The bytes.
 */
function harmonicBytes(words: Uint32Array, shAt: number, shCount: number): Uint8Array {
  return new Uint8Array(words.buffer, words.byteOffset + (shAt + shCount) * 4);
}

/**
 * A PLY of harmonics alone, as the studio's packed points decode: each harmonic `(q - 127) * m / 127`.
 *
 * @param rows Each gaussian's harmonics.
 * @returns The PLY.
 */
function harmonicsPly(rows: readonly (readonly number[])[]): GaussianPly {
  const K = rows[0]?.length ?? 0;
  const data = new DataView(new ArrayBuffer(rows.length * K * 4));
  rows.forEach((row, i) => {
    row.forEach((v, k) => {
      data.setFloat32((i * K + k) * 4, v, true);
    });
  });
  return {
    count: rows.length,
    stride: K * 4,
    properties: new Map(Array.from({ length: K }, (_, k) => [`f_rest_${String(k)}`, k])),
    data,
    shCount: K,
  };
}

describe('splitBoundRecords', () => {
  it('moves the integer lanes bit-exact and keeps the floats in place', () => {
    const records = new Float32Array(44 * 2);
    const bits = new Uint32Array(records.buffer);
    for (let n = 0; n < 2; n++) {
      const r = n * 44;
      for (let k = 0; k < 16; k++) records[r + k] = n * 100 + k + 0.5; // center, covA, covB, color
      bits.set([3, 17, 42, 127], r + 16); // joints
      records.set([0.4, 0.3, 0.2, 0.1], r + 20); // weights
      bits.set([1000 + n, 2000, 3000], r + 24); // face vertices
      records[r + 27] = 0.75; // the face blend, a float in an integer lane
      records.set([1, 2, 3], r + 28);
      bits[r + 31] = 3; // hidden kind
      records.set([4, 5, 6], r + 32);
      bits[r + 35] = 11; // upper lip vertex
      records.set([7, 8, 9], r + 36);
      bits[r + 39] = 12; // lower lip vertex
      records.set([-1, -2, -3], r + 40);
      bits[r + 43] = 5; // band index
    }

    const { floats, uints } = splitBoundRecords(records, 2);

    expect(floats).toHaveLength(2 * BOUND_FLOAT_VEC4S * 4);
    expect(uints).toHaveLength(2 * BOUND_UINT_VEC4S * 4);
    const f = BOUND_FLOAT_VEC4S * 4,
      u = BOUND_UINT_VEC4S * 4;
    expect(Array.from(floats.subarray(f, f + 16))).toEqual(
      Array.from({ length: 16 }, (_, k) => 100 + k + 0.5),
    );
    expect(Array.from(floats.subarray(f + 16, f + 20))).toEqual(
      Array.from(new Float32Array([0.4, 0.3, 0.2, 0.1])),
    );
    expect(Array.from(floats.subarray(f + 20, f + 36))).toEqual([
      1, 2, 3, 0.75, 4, 5, 6, 0, 7, 8, 9, 0, -1, -2, -3, 0,
    ]);
    expect(Array.from(uints.subarray(u, u + 12))).toEqual([
      3, 17, 42, 127, 1001, 2000, 3000, 3, 11, 12, 5, 0,
    ]);
  });

  it('writes at an offset into a shared output', () => {
    const records = new Float32Array(44);
    new Uint32Array(records.buffer)[16] = 9;
    const out = {
      floats: new Float32Array(3 * BOUND_FLOAT_VEC4S * 4),
      uints: new Uint32Array(3 * BOUND_UINT_VEC4S * 4),
    };
    splitBoundRecords(records, 1, out, 2);
    expect(out.uints[2 * BOUND_UINT_VEC4S * 4]).toBe(9);
    expect(out.uints[0]).toBe(0);
  });
});

describe('createBoundInputs', () => {
  it('keeps the floats as their bits, then the steps, then the harmonics a byte each, channel-major, a narrower chunk widened', () => {
    const aux = new Float32Array([7, 8]);
    const steps = new Float32Array([0.5, 1, 2, 0.25, 4, 8]);
    const inputs = createBoundInputs(3, 6, aux, steps);
    const records = new Float32Array(44 * 3);
    // two gaussians with six harmonics (two a channel), each a whole number of its steps
    const one = [1, 2, 3, 4, 5, 6].map((q, c) => q * (steps[c] ?? 0));
    const two = one.map((v) => -v);
    inputs.add(records, new Float32Array([...one, ...two]), 6, 2, 0);
    // one gaussian with three (one a channel), widened: the harmonics it does not bring read as zero
    inputs.add(records, new Float32Array([7 * 0.5, 8 * 2, 9 * 4]), 3, 1, 2);
    expect(inputs.shAt).toBe(2);
    const asFloats = new Float32Array(inputs.extra.buffer);
    expect(Array.from(asFloats.subarray(0, 2))).toEqual([7, 8]);
    expect(Array.from(asFloats.subarray(2, 8))).toEqual(Array.from(steps));
    // two words (eight bytes) a gaussian: six harmonics and two that read as zero
    expect(harmonicWords(6)).toBe(2);
    const bytes = harmonicBytes(inputs.extra, 2, 6);
    expect(Array.from(bytes.subarray(0, 24))).toEqual([
      128, 129, 130, 131, 132, 133, 127, 127, 126, 125, 124, 123, 122, 121, 127, 127, 134, 127, 135,
      127, 136, 127, 127, 127,
    ]);
    // the card reads each back as (byte - 127) * step: the same numbers
    expect(
      Array.from(bytes.subarray(0, 6)).map((b, c) => (b - SH_LEVELS) * (steps[c] ?? 0)),
    ).toEqual(one);
  });

  it('holds a harmonic past its step’s ends to them, and refuses harmonics without their steps', () => {
    expect(harmonicByte(1000, 1)).toBe(254);
    expect(harmonicByte(-1000, 1)).toBe(0);
    expect(harmonicByte(5, 0)).toBe(SH_LEVELS);
    expect(() => createBoundInputs(1, 3, new Float32Array(1))).toThrow(/steps/);
    expect(createBoundInputs(1, 0, new Float32Array(1)).shSteps).toHaveLength(0);
  });
});

describe('harmonicSteps', () => {
  it('gives back a packed file’s own steps, so the card keeps the bytes that came down', async () => {
    // three harmonics over [-m, m] in 127 steps a side; the export's largest at an end, as the packer does
    const m = [0.731, 0.0042, 2.5];
    const q = [
      [0, 127, 200],
      [254, 3, 127],
      [101, 254, 0],
      [127, 130, 254],
    ];
    const decoded = q.map((row) => row.map((b, k) => Math.fround((b - 127) * ((m[k] ?? 0) / 127))));
    const ply = harmonicsPly(decoded);
    const steps = await harmonicSteps([ply], 3);
    const inputs = createBoundInputs(4, 3, new Float32Array(1), steps);
    inputs.add(new Float32Array(44 * 4), new Float32Array(decoded.flat()), 3, 4, 0);
    const bytes = harmonicBytes(inputs.extra, 1, 3);
    // one word a gaussian: its three bytes as they came down, the fourth zero
    expect(Array.from(bytes.subarray(0, 16))).toEqual(q.flatMap((row) => [...row, 127]));
    // and read back on the card, the numbers the packed file decodes to
    for (const [i, row] of decoded.entries())
      for (const [k, v] of row.entries())
        expect(((bytes[i * 4 + k] ?? 0) - SH_LEVELS) * (steps[k] ?? 0)).toBeCloseTo(v, 6);
  });

  it('widens a narrower file’s steps channel by channel and gives the page back between slices', async () => {
    const wide = harmonicsPly([[1, 2, 3, 4, 5, 6]]);
    const narrow = harmonicsPly(
      Array.from({ length: 20000 }, (_, i) => [10, -20, i === 7 ? 30 : 0]),
    );
    let pauses = 0;
    const steps = await harmonicSteps([wide, narrow], 6, () => {
      pauses++;
      return Promise.resolve();
    });
    // the narrow file's three harmonics are the wide layout's 0, 2 and 4
    expect(Array.from(steps)).toEqual([10, 2, 20, 4, 30, 6].map((v) => Math.fround(v / 127)));
    expect(pauses).toBe(1);
  });
});

/**
 * three's WGSL builder in node, over a renderer double with the fields a compute build reads:
 * the text the renderer would key its program cache by.
 *
 * @returns The double.
 */
function builderRenderer(): object {
  return {
    backend: { hasFeature: () => false },
    nodes: { nodeFrame: {} },
    info: {},
    getRenderTarget: () => null,
    getMRT: () => null,
    hasFeature: () => false,
    contextNode: context(),
    debug: {
      diagnostics: { keywords: false },
      onNodeBuilderCreated: null,
      checkShaderErrors: false,
    },
    library: null,
    currentColorSpace: 'srgb',
    outputColorSpace: 'srgb',
  };
}

/**
 * The deformation's WGSL text for one character, as three builds it.
 *
 * @param count Its gaussians.
 * @param offset Its first slot.
 * @param bandAt Where its band shapes start.
 * @param shAt Where its harmonics start.
 * @returns The text.
 */
async function deformationText(
  count: number,
  offset: number,
  bandAt: number,
  shAt: number,
): Promise<string> {
  const three = (await import('three/webgpu')) as unknown as {
    WGSLNodeBuilder: new (
      object: null,
      renderer: object,
    ) => {
      compute: unknown;
      build(): void;
      computeShader: string;
    };
  };
  const inputs = createBoundInputs(count, 45, new Float32Array(shAt), new Float32Array(45));
  const head = storage(new StorageInstancedBufferAttribute(new Float32Array(16), 4), 'vec4', 4)
    .toReadOnly()
    .setName('aosrigHead');
  const sinkNode = (name: string, type: 'vec4' | 'uint') =>
    storage(
      new StorageInstancedBufferAttribute(
        type === 'vec4' ? new Float32Array(16) : new Uint32Array(4),
        type === 'vec4' ? 4 : 1,
      ),
      type,
      4,
    ).setName(name);
  const node = createBoundSplatNode({
    inputs,
    offset,
    joints: 110,
    bandAt,
    head,
    outputs: {
      center: sinkNode('aosSplatCenter', 'vec4') as never,
      covarianceA: sinkNode('aosSplatCovA', 'vec4') as never,
      covarianceB: sinkNode('aosSplatCovB', 'vec4') as never,
      color: sinkNode('aosSplatColor', 'uint') as never,
    },
    storageCapacity: 4,
    webgl: false,
  });
  const builder = new three.WGSLNodeBuilder(null, builderRenderer());
  builder.compute = node.compute;
  builder.build();
  return builder.computeShader;
}

describe('the deformation program', () => {
  it("is one text for every character of a layout, so the second reuses the first one's program", async () => {
    const first = await deformationText(1000, 0, 15069, 15077);
    const second = await deformationText(458955, 262144, 15069 + 300, 16000);
    expect(second).toBe(first);
    // no buffer named by a node id (the name three gives an unnamed one)
    expect(first).not.toMatch(/NodeBuffer_/);
    for (const name of [
      'aosrigRecordsF',
      'aosrigRecordsU',
      'aosrigAux',
      'aosrigHead',
      'aosrigBones',
    ])
      expect(first).toContain(name);
  });
});

describe('createChunkedInputs', () => {
  it('splits a character into chunks with the same values as the whole, a piece across a chunk edge included', async () => {
    const count = 10;
    const shCount = 6;
    const aux = new Float32Array([7, 8, 9]);
    // records with distinct floats and integer lanes, harmonics distinct per gaussian
    const records = new Float32Array(44 * count);
    const bits = new Uint32Array(records.buffer);
    for (let n = 0; n < count; n++)
      for (let k = 0; k < 44; k++) {
        if ([16, 17, 18, 19, 24, 25, 26, 31, 35, 39, 43].includes(k))
          bits[n * 44 + k] = n * 100 + k;
        else records[n * 44 + k] = n + k / 100;
      }
    const sh = Float32Array.from({ length: count * shCount }, (_, i) => i + 0.5);
    const steps = await harmonicSteps(
      [
        harmonicsPly(
          Array.from({ length: count }, (_, n) =>
            Array.from(sh.subarray(n * shCount, (n + 1) * shCount)),
          ),
        ),
      ],
      shCount,
    );
    const whole = createBoundInputs(count, shCount, aux, steps);
    whole.add(records, sh, shCount, count, 0);
    const chunked = createChunkedInputs(count, shCount, aux, 4, steps);
    expect(chunked.chunks.map((c) => [c.at, c.count])).toEqual([
      [0, 4],
      [4, 4],
      [8, 2],
    ]);
    // pieces of 3, 4 and 3: the second crosses the first chunk's edge, the third the second's
    const done: number[][] = [];
    for (const [at, n] of [
      [0, 3],
      [3, 4],
      [7, 3],
    ] as const) {
      const pieceSh = sh.subarray(at * shCount, (at + n) * shCount);
      const finished = await chunked.add(records.subarray(at * 44), pieceSh, shCount, n, at);
      done.push(finished.map((c) => c.at));
    }
    // a chunk is handed back by the add that fills it, once
    expect(done).toEqual([[], [0], [4, 8]]);
    for (const c of chunked.chunks) {
      const [floats, uints, extra] = c.attributes.map((a) => a.array);
      expect(Array.from(floats)).toEqual(
        Array.from(
          whole.floats.subarray(
            c.at * BOUND_FLOAT_VEC4S * 4,
            (c.at + c.count) * BOUND_FLOAT_VEC4S * 4,
          ),
        ),
      );
      expect(Array.from(uints)).toEqual(
        Array.from(
          whole.uints.subarray(
            c.at * BOUND_UINT_VEC4S * 4,
            (c.at + c.count) * BOUND_UINT_VEC4S * 4,
          ),
        ),
      );
      // each chunk's aux: the head at rest and the band shapes and the steps, then its own harmonics
      const words = extra as Uint32Array;
      expect(Array.from(new Float32Array(words.buffer, 0, 3))).toEqual([7, 8, 9]);
      expect(Array.from(words.subarray(0, 3 + shCount))).toEqual(
        Array.from(whole.extra.subarray(0, 3 + shCount)),
      );
      const stride = harmonicWords(shCount) * 4;
      expect(Array.from(harmonicBytes(words, 3, shCount))).toEqual(
        Array.from(
          harmonicBytes(whole.extra, 3, shCount).subarray(c.at * stride, (c.at + c.count) * stride),
        ),
      );
    }
  });

  it('widens a narrower file’s harmonics as the whole does, and gives the page back between slices', async () => {
    const aux = new Float32Array(2);
    const steps = new Float32Array([1, 1, 1, 1, 1, 1]);
    const chunked = createChunkedInputs(40000, 6, aux, undefined, steps);
    const whole = createBoundInputs(3, 6, aux, steps);
    const records = new Float32Array(44 * 40000);
    let pauses = 0;
    const narrow = Float32Array.from({ length: 40000 * 3 }, (_, i) => i);
    await chunked.add(records, narrow, 3, 40000, 0, () => {
      pauses++;
      return Promise.resolve();
    });
    // 40,000 gaussians in slices of 16,384: three slices, a pause between each
    expect(pauses).toBe(2);
    whole.add(records, narrow.subarray(0, 9), 3, 3, 0);
    const extra = chunked.chunks[0]?.attributes[2]?.array as Uint32Array;
    const stride = harmonicWords(6) * 4;
    expect(Array.from(harmonicBytes(extra, 2, 6).subarray(0, 3 * stride))).toEqual(
      Array.from(harmonicBytes(whole.extra, 2, 6).subarray(0, 3 * stride)),
    );
  });
});

describe('the shared deformation program', () => {
  it('is one node per layout and renderer, and binds a chunk’s buffers, its slot and its count', () => {
    const renderer = {};
    const program = sharedBoundProgram(renderer, 110, 45);
    expect(sharedBoundProgram(renderer, 110, 45)).toBe(program);
    expect(sharedBoundProgram(renderer, 110, 0)).not.toBe(program);
    // The opening columns are a sized uniform array: a different sheet needs its own layout.
    const mouthProgram = sharedBoundProgram(renderer, 110, 45, 51);
    expect(mouthProgram).not.toBe(program);
    expect(sharedBoundProgram(renderer, 110, 45, 51)).toBe(mouthProgram);
    expect(sharedBoundProgram({}, 110, 45)).not.toBe(program);
    const chunk = {
      at: 262144,
      count: 1000,
      attributes: [
        new StorageInstancedBufferAttribute(new Float32Array(36), 4),
        new StorageInstancedBufferAttribute(new Uint32Array(12), 4),
        new StorageInstancedBufferAttribute(new Uint32Array(50), 1),
      ],
      shadeAt: 0,
    };
    const sinkAttribute = (): object => new StorageInstancedBufferAttribute(new Float32Array(4), 4);
    const target = {
      head: new StorageInstancedBufferAttribute(new Float32Array(16), 4),
      outputs: {
        center: sinkAttribute(),
        covarianceA: sinkAttribute(),
        covarianceB: sinkAttribute(),
        color: sinkAttribute(),
      },
      offset: 5000,
      bandAt: 30,
      shAt: 40,
      shCount: 45,
      camera: new Vector4(1, 2, 3, 0),
      weights: new Vector4(),
      up: new Vector4(),
      forward: new Vector4(),
      open: new Vector4(),
      bones: new Float32Array(110 * 16),
      shade: NO_LIP_SHADE,
    };
    program.bind(target, chunk);
    expect((program.compute as unknown as { count: number }).count).toBe(1000);
    // releasing a chunk the program does not point at leaves it alone; the bound one is let go
    program.release({ ...chunk });
    program.release(chunk);
  });

  it('has one text whichever chunk it points at, every buffer under a fixed name', async () => {
    const three = (await import('three/webgpu')) as unknown as {
      WGSLNodeBuilder: new (
        object: null,
        renderer: object,
      ) => { compute: unknown; build(): void; computeShader: string };
    };
    const program = sharedBoundProgram({}, 110, 45);
    const builder = new three.WGSLNodeBuilder(null, builderRenderer());
    builder.compute = program.compute;
    builder.build();
    const text = builder.computeShader;
    expect(text).not.toMatch(/NodeBuffer_/);
    for (const name of [
      'aosrigRecordsF',
      'aosrigRecordsU',
      'aosrigAux',
      'aosrigHead',
      'aosrigBones',
      'aosrigOutCenter',
      'aosrigOutColor',
    ])
      expect(text).toContain(name);
  });
});

describe("the crowd's deformation program", () => {
  const sinkAttribute = (): object => new StorageInstancedBufferAttribute(new Float32Array(4), 4);
  const target = () => ({
    head: new StorageInstancedBufferAttribute(new Float32Array(16), 4),
    outputs: {
      center: sinkAttribute(),
      covarianceA: sinkAttribute(),
      covarianceB: sinkAttribute(),
      color: sinkAttribute(),
    },
    offset: 0,
    bandAt: 30,
    shAt: 40,
    shCount: 45,
    camera: new Vector4(),
    weights: new Vector4(),
    up: new Vector4(),
    forward: new Vector4(),
    open: new Vector4(),
    bones: new Float32Array(110 * 16),
    shade: NO_LIP_SHADE,
  });
  const chunk = (count: number) => ({
    at: 262144,
    count,
    attributes: [
      new StorageInstancedBufferAttribute(new Float32Array(36), 4),
      new StorageInstancedBufferAttribute(new Uint32Array(12), 4),
      new StorageInstancedBufferAttribute(new Uint32Array(50), 1),
    ],
    shadeAt: 0,
  });

  it('is one node per layout and renderer, apart from the single character’s', () => {
    const renderer = {};
    const program = crowdBoundProgram(renderer, 110, 45);
    expect(crowdBoundProgram(renderer, 110, 45)).toBe(program);
    expect(program).not.toBe(sharedBoundProgram(renderer, 110, 45));
    expect(crowdBoundProgram({}, 110, 45)).not.toBe(program);
  });

  it('runs every level’s copies over every 2^L-th point of the chunk', () => {
    const program = crowdBoundProgram({}, 110, 45);
    const levelCount = new Array<number>(CROWD_LEVELS).fill(0);
    levelCount[0] = 2; // two copies drawing every point
    levelCount[3] = 5; // five drawing every 8th
    levelCount[CROWD_LEVELS - 1] = 1;
    const levelFirst = [0, 2, 2, 2, 7, 7, 7, 7, 7, 7];
    program.bind(target(), chunk(1000), {
      data: new StorageInstancedBufferAttribute(new Float32Array(64), 4),
      outputs: target().outputs,
      rowBase: 12,
      headBase: 400,
      levelFirst,
      levelCount,
    });
    const last = Math.ceil(1000 / 2 ** (CROWD_LEVELS - 1));
    expect((program.compute as unknown as { count: number }).count).toBe(2 * 1000 + 5 * 125 + last);
    // no copies: one invocation, which draws nothing
    program.bind(target(), chunk(1000), {
      data: new StorageInstancedBufferAttribute(new Float32Array(64), 4),
      outputs: target().outputs,
      rowBase: 0,
      headBase: 0,
      levelFirst: new Array<number>(CROWD_LEVELS).fill(0),
      levelCount: new Array<number>(CROWD_LEVELS).fill(0),
    });
    expect((program.compute as unknown as { count: number }).count).toBe(1);
  });

  it('binds eight storage buffers, like one character’s: the head and the poses read from the crowd’s buffer', async () => {
    const three = (await import('three/webgpu')) as unknown as {
      WGSLNodeBuilder: new (
        object: null,
        renderer: object,
      ) => { compute: unknown; build(): void; computeShader: string };
    };
    const program = crowdBoundProgram({}, 110, 45);
    const builder = new three.WGSLNodeBuilder(null, builderRenderer());
    builder.compute = program.compute;
    builder.build();
    const text = builder.computeShader;
    expect(text).toContain('crowdData');
    expect(text).not.toContain('aosrigHead');
    expect(text).not.toContain('aosrigBones');
    expect(text.match(/var<storage,/g)?.length).toBe(8);
  });
});

describe('the lip shade in the chunked inputs', () => {
  it('rides the chunks whose rows the rule touches, after their harmonics, and the whole inputs likewise', async () => {
    const aux = new Float32Array([1, 2, 3]);
    const words = new Uint32Array([0xffffffff, 7, 0x3f800000]);
    const shade = { words, rowsEnd: 300 };
    const chunked = createChunkedInputs(1000, 0, aux, 256, undefined, shade);
    expect(chunked.chunks.length).toBe(4);
    const records = new Float32Array(1000 * 44);
    await chunked.add(records, new Float32Array(1), 0, 1000, 0);
    const extraOf = (k: number): Uint32Array =>
      chunked.chunks[k].attributes[2].array as Uint32Array;
    // the first two chunks hold rows under 300: their aux ends with the words, exact
    expect(chunked.chunks[0].shadeAt).toBe(3);
    expect([...extraOf(0).subarray(3, 6)]).toEqual([0xffffffff, 7, 0x3f800000]);
    expect(chunked.chunks[1].shadeAt).toBe(3);
    // the third chunk's rows start at 512: no tables
    expect(chunked.chunks[2].shadeAt).toBe(0);
    expect(extraOf(2).length).toBe(3);
    const whole = createBoundInputs(10, 0, aux, undefined, shade);
    expect(whole.shadeAt).toBe(3);
    expect(whole.extra[3]).toBe(0xffffffff);
    expect(createBoundInputs(10, 0, aux).shadeAt).toBe(0);
  });
});
