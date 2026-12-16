import { describe, expect, it, vi } from 'vitest';

import {
  createHairRuntime,
  fromRows12,
  hairRecordLanes,
  hairRestMismatch,
  hairSlotCount,
  hairSplitLanes,
  parseHairFiles,
  toRows12,
} from './hairRuntime';
import { HairSim } from './vendor/hairSim';

/**
 * A tiny hair: one proxy (the head, joint 7), one strand of three points hanging from it, four rows on it.
 *
 * @param bodyCount
 */
function hairFiles(bodyCount = 100): { json: Uint8Array; bind: Uint8Array } {
  const strand = {
    root: 7,
    rootName: 'Head',
    pinned: 1,
    points: [
      [0, 1.7, 0],
      [0, 1.65, 0.02],
      [0, 1.6, 0.04],
    ],
    s: [0, 0.05, 0.1],
    kind: 'flow',
    refJ: [7, 0, 0, 0, 7, 0, 0, 0, 7, 0, 0, 0],
    refW: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
  };
  const doc = {
    format: 'garmentTesting-hair',
    version: 1,
    character: 'Test',
    bodyCount,
    check: [
      [10, 0, 1.7, 0],
      [11, 0, 1.65, 0.02],
    ],
    proxies: [7],
    proxyNames: ['Head'],
    strands: [strand],
  };
  const json = new TextEncoder().encode(JSON.stringify(doc));
  // rows 10, 11, 20, 21 on the strand: slots 0 (the proxy) .. 3 (the points)
  const n = 4;
  const bind = new Uint8Array(12 + n * 28 + 4 + bodyCount);
  bind.set(new TextEncoder().encode('HBND0001'), 0);
  const view = new DataView(bind.buffer);
  view.setUint32(8, n, true);
  let o = 12;
  for (const row of [10, 11, 20, 21]) {
    view.setInt32(o, row, true);
    o += 4;
  }
  const slots = [
    [0, 1, 2, 3],
    [1, 2, 0, 0],
    [2, 3, 0, 0],
    [3, 0, 0, 0],
  ];
  const weights = [
    [0.25, 0.25, 0.25, 0.25],
    [0.5, 0.5, 0, 0],
    [0.7, 0.3, 0, 0],
    [1, 0, 0, 0],
  ];
  for (const s of slots) {
    for (const v of s) {
      view.setUint16(o, v, true);
      o += 2;
    }
  }
  for (const w of weights) {
    for (const v of w) {
      view.setFloat32(o, v, true);
      o += 4;
    }
  }
  view.setUint32(o, bodyCount, true);
  o += 4;
  bind[o + 10] = 2;
  bind[o + 11] = 2;
  bind[o + 20] = 2;
  bind[o + 21] = 2;
  bind[o + 30] = 1;
  return { json, bind };
}

/**
 * A rig of `joints` joints with identity skin matrices (the bind pose), room for `slots` more.
 *
 * @param joints
 * @param slots
 */
function identityTable(joints: number, slots: number): Float32Array {
  const m = new Float32Array((joints + slots) * 16);
  for (let j = 0; j < joints; j++) {
    m[j * 16] = 1;
    m[j * 16 + 5] = 1;
    m[j * 16 + 10] = 1;
    m[j * 16 + 15] = 1;
  }
  return m;
}

describe('the hair files', () => {
  it("are read into the hair runtime's data, and refused when they are not in its format", () => {
    const { json, bind } = hairFiles();
    const data = parseHairFiles(json, bind);
    expect(data).not.toBeNull();
    expect(data?.strands.length).toBe(1);
    expect(data?.proxies).toEqual([7]);
    expect(Array.from(data?.idx ?? [])).toEqual([10, 11, 20, 21]);
    expect(Array.from(data?.joints.subarray(0, 4) ?? [])).toEqual([0, 1, 2, 3]);
    expect(data?.weights[4]).toBeCloseTo(0.5);
    expect(data?.mask?.[10]).toBe(2);
    expect(data?.mask?.[30]).toBe(1);
    expect(hairSlotCount(data!)).toBe(4);
    expect(parseHairFiles(new TextEncoder().encode('{"format":"other"}'), bind)).toBeNull();
    expect(parseHairFiles(json, new Uint8Array(4))).toBeNull();
  });

  it('refuses malformed JSON shapes without throwing', () => {
    const { json, bind } = hairFiles();
    const doc = JSON.parse(new TextDecoder().decode(json)) as Record<string, unknown>;
    const strand = (doc.strands as Record<string, unknown>[])[0];
    const malformed: unknown[] = [
      null,
      1,
      'hair',
      [],
      {},
      { ...doc, character: 12 },
      { ...doc, bodyCount: '100' },
      { ...doc, proxies: undefined },
      { ...doc, proxies: null },
      { ...doc, proxies: ['7'] },
      { ...doc, check: {} },
      { ...doc, strands: undefined },
      { ...doc, strands: {} },
      { ...doc, strands: [null] },
      { ...doc, strands: [{}] },
      { ...doc, strands: [{ root: 7, pinned: 1, points: null, s: [] }] },
      { ...doc, strands: [{ root: 7, pinned: 1, points: [[0, 1, 0]], s: '0' }] },
      { ...doc, strands: [{ root: '7', pinned: 1, points: [[0, 1, 0]], s: [0] }] },
      { ...doc, strands: [{ ...strand, points: [null] }] },
      { ...doc, strands: [{ ...strand, points: [[0, 1]] }] },
      { ...doc, strands: [{ ...strand, refJ: {} }] },
      { ...doc, strands: [{ ...strand, refW: [1] }] },
      { ...doc, strands: [{ ...strand, stiff: true }] },
      { ...doc, strands: [{ ...strand, parent: [-1, 0] }] },
      { ...doc, strands: [{ ...strand, kind: 7 }] },
      { ...doc, strands: [{ ...strand, inertia: 'bad' }] },
      { ...doc, proxies: [], strands: [] },
    ];
    for (const value of malformed) {
      const bytes = new TextEncoder().encode(JSON.stringify(value));
      expect(() => {
        expect(parseHairFiles(bytes, bind)).toBeNull();
      }).not.toThrow();
    }
    expect(parseHairFiles(new TextEncoder().encode('{'), bind)).toBeNull();
  });

  it('refuses truncated bindings and masks without throwing', () => {
    const { json, bind } = hairFiles();
    for (const length of [0, 8, 11, 12, 27, 123, 125, 127, bind.length - 1]) {
      expect(() => {
        expect(parseHairFiles(json, bind.subarray(0, length))).toBeNull();
      }).not.toThrow();
    }
    // The mask is optional when its header is absent.
    expect(parseHairFiles(json, bind.subarray(0, 124))).not.toBeNull();
  });

  it('refuses missing or short check rows', () => {
    const data = parseHairFiles(hairFiles().json, hairFiles().bind)!;
    for (const check of [[], [[10]], [[10, 0, 1.7]], [[10, 0, NaN, 0]]]) {
      expect(hairRestMismatch({ ...data, check }, 100, () => [0, 1.7, 0])).toMatch(/check row/);
    }
    const { json, bind } = hairFiles();
    const doc = JSON.parse(new TextDecoder().decode(json)) as Record<string, unknown>;
    delete doc.check;
    const missing = parseHairFiles(new TextEncoder().encode(JSON.stringify(doc)), bind)!;
    expect(hairRestMismatch(missing, 100, () => [0, 1.7, 0])).toMatch(/no check rows/);
    expect(hairRestMismatch(data, 100, () => [0, NaN, 0])).not.toBeNull();
  });

  it('must belong to this splat: the row count and the check rows within 0.1 mm', () => {
    const data = parseHairFiles(hairFiles().json, hairFiles().bind)!;
    const centres: Record<number, [number, number, number]> = {
      10: [0, 1.7, 0],
      11: [0, 1.65, 0.02],
    };
    const at = (row: number) => centres[row] ?? null;
    expect(hairRestMismatch(data, 100, at)).toBeNull();
    expect(hairRestMismatch(data, 101, at)).toMatch(/101/);
    centres[11] = [0, 1.65, 0.0203];
    expect(hairRestMismatch(data, 100, at)).toMatch(/row 11 moved/);
    expect(hairRestMismatch(data, 100, () => null)).toMatch(/not in the splat/);
  });
});

describe('the hair rows in a packed chunk', () => {
  it("take the runtime's slots past the rig joints and its weights, and drop the face blend", () => {
    const data = parseHairFiles(hairFiles().json, hairFiles().bind)!;
    // rows 8..15 of the character: rows 10 and 11 are hair
    const records = new Float32Array(8 * 44);
    const bits = new Uint32Array(records.buffer);
    for (let r = 0; r < 8; r++) {
      for (let j = 0; j < 4; j++) {
        bits[r * 44 + 16 + j] = 7;
        records[r * 44 + 20 + j] = 0.25;
      }
      records[r * 44 + 27] = 0.8;
    }
    expect(hairRecordLanes(records, 8, 8, data, 110)).toBe(2);
    expect(Array.from(bits.subarray(2 * 44 + 16, 2 * 44 + 20))).toEqual([110, 111, 112, 113]);
    expect(Array.from(records.subarray(2 * 44 + 20, 2 * 44 + 24))).toEqual([
      0.25, 0.25, 0.25, 0.25,
    ]);
    expect(Array.from(bits.subarray(3 * 44 + 16, 3 * 44 + 20))).toEqual([111, 112, 110, 110]);
    expect(records[3 * 44 + 20]).toBeCloseTo(0.5);
    expect(records[2 * 44 + 27]).toBe(0);
    expect(records[3 * 44 + 27]).toBe(0);
    // a row that is not hair keeps its own
    expect(bits[1 * 44 + 16]).toBe(7);
    expect(records[1 * 44 + 27]).toBeCloseTo(0.8);
    // a chunk with no hair rows
    expect(hairRecordLanes(new Float32Array(2 * 44), 0, 2, data, 110)).toBe(0);
  });

  it('do the same on the split layout', () => {
    const data = parseHairFiles(hairFiles().json, hairFiles().bind)!;
    const out = { floats: new Float32Array(50 * 36), uints: new Uint32Array(50 * 12) };
    out.floats.fill(0.1);
    out.uints.fill(5);
    // the character's rows 18..26 written at local 40
    expect(hairSplitLanes(out, 40, 18, 8, data, 110)).toBe(2);
    const g20 = 40 + 2;
    expect(Array.from(out.uints.subarray(g20 * 12, g20 * 12 + 4))).toEqual([112, 113, 110, 110]);
    expect(out.floats[g20 * 36 + 16]).toBeCloseTo(0.7);
    expect(out.floats[g20 * 36 + 23]).toBe(0);
    expect(out.uints[(40 + 1) * 12]).toBe(5);
  });
});

describe('the bone matrices', () => {
  it("go to the runtime's rows and back without change", () => {
    const m = new Float32Array(32);
    for (let i = 0; i < 32; i++) m[i] = i + 1;
    m[3] = m[7] = m[11] = 0;
    m[15] = 1;
    m[19] = m[23] = m[27] = 0;
    m[31] = 1;
    const rows = toRows12(m, 2, new Float32Array(24));
    expect(Array.from(rows.subarray(0, 12))).toEqual([1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15]);
    const back = fromRows12(rows, 2, new Float32Array(4 * 16), 2);
    expect(Array.from(back.subarray(32, 64))).toEqual(Array.from(m));
  });

  it.each([NaN, -1, Infinity, -Infinity])('treats dt %s as zero before advancing the sim', (dt) => {
    const data = parseHairFiles(hairFiles().json, hairFiles().bind)!;
    const hair = createHairRuntime(data, 110);
    const table = identityTable(110, hair.slots);
    const advance = vi.spyOn(HairSim.prototype, 'advance');
    try {
      hair.update(dt, table);
      expect(advance).toHaveBeenLastCalledWith(0);
      hair.update(1 / 60, table);
      hair.update(dt, table);
      expect(advance).toHaveBeenLastCalledWith(0);
      expect(table.every(Number.isFinite)).toBe(true);
      hair.update(2, table);
      expect(advance).toHaveBeenLastCalledWith(0.1);
    } finally {
      advance.mockRestore();
      hair.dispose();
    }
  });

  it('keeps reset, setParams and update inert after disposal', () => {
    const data = parseHairFiles(hairFiles().json, hairFiles().bind)!;
    const hair = createHairRuntime(data, 110);
    const table = identityTable(110, hair.slots);
    hair.update(1 / 60, table);
    const before = table.slice();
    hair.dispose();
    hair.dispose();
    hair.reset();
    hair.setParams({
      get gravity(): number {
        throw new Error('disposed settings must not be read');
      },
    });
    hair.update(1 / 60, table);
    expect(hair.frames).toBe(1);
    expect(hair.ms).toBe(0);
    expect(table).toEqual(before);
  });

  it('are left as they were at rest: every slot equals its own skinning', () => {
    const data = parseHairFiles(hairFiles().json, hairFiles().bind)!;
    const hair = createHairRuntime(data, 110);
    expect(hair.slots).toBe(4);
    expect(hair.rows).toBe(4);
    const table = identityTable(110, 4);
    hair.update(1 / 60, table);
    hair.update(1 / 60, table);
    expect(hair.frames).toBe(2);
    // at the bind pose with the rig still, the runtime's slots are the identity (the capture exactly)
    for (let k = 0; k < 4; k++) {
      const e = (110 + k) * 16;
      for (let i = 0; i < 16; i++) {
        const want = i % 5 === 0 ? 1 : 0;
        expect(Math.abs((table[e + i] ?? 0) - want)).toBeLessThan(1e-4);
      }
    }
    hair.reset();
    hair.update(1 / 60, table);
    expect(hair.frames).toBe(3);
    hair.dispose();
    hair.update(1 / 60, table);
    expect(hair.frames).toBe(3);
  });
});
