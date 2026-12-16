/**
 * The lip shade (`lipShade.ts`): the blocks read back as written, refused when they are cut short or name what the
 * character does not have; the rule's numbers at rest (the trained darkness), as the lips part (the fade, the donors
 * mixed in), with the mouth open (the corners' crease gone); the opening's percentile; the tables' layout; the
 * compaction with a kept set; the lip-edge evaluator against the worker's whole-head blend.
 */
import { describe, expect, it } from 'vitest';

import type { AosRigPack } from '../rig/gnm/gnmPack.js';
import {
  CAGE_WORDS,
  CONTACT_WORDS,
  NONE,
  SEAM_WORDS,
  closure,
  compactLipShade,
  contactFactor,
  headVerticesEvaluator,
  lipDiskClosure,
  lipShadeLayout,
  lipShadeTables,
  lipShadeTablesSliced,
  mouthOpening,
  mouthOpeningOfHead,
  parseLipShade,
  parseLipShadeSliced,
  seamShade,
  shadeColor,
  type LipShade,
} from './lipShade.js';
import { blendHead, digestBasis } from './webglSkinWorker.js';

/** The numbers a synthetic character's blocks are written from. */
export interface ShadeSpec {
  nSeam: number;
  contactStart: number;
  nContact: number;
  lips: [number[], number[]];
  candPerRow: number;
  s0Min: number;
  seam: number[][];
  contact: number[][];
  cand: number[][];
  normals: number[][];
  cage: { position: number[]; headVertex: number; joints: number[]; weights: number[] }[];
  open?: { up: number[]; rest: number[]; half: number[]; low: number[]; from: number; to: number };
}

/**
 * The blocks' bytes for a spec, as the studio's packer lays them after the records.
 *
 * @param s The spec.
 * @returns The bytes.
 */
export function shadeBytes(s: ShadeSpec): Uint8Array {
  const parts: (number | ['u32' | 'f32' | 'tag', number | string])[] = [];
  const tag = (t: string): void => {
    parts.push(['tag', t]);
  };
  const u = (v: number): void => {
    parts.push(['u32', v]);
  };
  const f = (v: number): void => {
    parts.push(['f32', v]);
  };
  tag('SHD1');
  [s.nSeam, s.contactStart, s.nContact, s.lips[0].length, s.lips[1].length, s.candPerRow].forEach(
    u,
  );
  f(s.s0Min);
  for (const row of s.seam) row.forEach(f);
  for (const lip of s.lips) lip.forEach(u);
  for (const row of s.contact) row.forEach(f);
  for (const row of s.cand) row.forEach(u);
  if (s.open) {
    tag('OPN1');
    u(s.open.up.length);
    u(s.open.low.length);
    f(s.open.from);
    f(s.open.to);
    s.open.up.forEach(u);
    s.open.rest.forEach(f);
    s.open.half.forEach(f);
    s.open.low.forEach(u);
  }
  if (s.cage.length > 0) {
    tag('CAG1');
    u(s.cage.length);
    for (const v of s.cage) {
      v.position.forEach(f);
      u(v.headVertex);
      v.joints.forEach(u);
      v.weights.forEach(f);
    }
  }
  if (s.normals.length > 0) {
    tag('CNR1');
    for (const n of s.normals) n.forEach(f);
  }
  const out = new Uint8Array(parts.length * 4);
  const view = new DataView(out.buffer);
  parts.forEach((p, k) => {
    if (typeof p === 'number') return;
    if (p[0] === 'tag') out.set(new TextEncoder().encode(p[1] as string), k * 4);
    else if (p[0] === 'u32') view.setUint32(k * 4, p[1] as number, true);
    else view.setFloat32(k * 4, p[1] as number, true);
  });
  return out;
}

/** A head of four vertices: an upper lip pair (0, 1) and a lower lip pair (2, 3), 2 mm apart at rest. */
const headRest = new Float32Array([0, 0.001, 0, 0.01, 0.001, 0, 0, -0.001, 0, 0.01, -0.001, 0]);

/** A character: two seam rows (the upper lip's, a corner), one contact row on a cage of two vertices. */
const spec = (): ShadeSpec => ({
  nSeam: 2,
  contactStart: 5,
  nContact: 1,
  lips: [
    [0, 1],
    [2, 3],
  ],
  candPerRow: 2,
  s0Min: 1e-4,
  seam: [
    // side 0 (the upper lip), rest 2 mm, k 0.8, fade 2.5, half +1, donors, donor colour
    [0, 2, 0.8, 2.5, 1, 1, 0.9, 0.5, 0.4],
    // a corner (side 2), rest 1 mm, k 0.5, half -1, no donors
    [2, 1, 0.5, 2.5, -1, 0, 0, 0, 0],
  ],
  contact: [[10, 0.6, 20, 0.5]],
  cand: [[0, NONE]],
  normals: [[0, 0, 1]],
  cage: [
    { position: [0, 0, 0.01], headVertex: NONE, joints: [0, 0, 0, 0], weights: [1, 0, 0, 0] },
    { position: [1, 1, 1], headVertex: 3, joints: [1, 0, 0, 0], weights: [0.5, 0.5, 0, 0] },
  ],
  open: { up: [0, 1], rest: [2, 2], half: [-1, 1], low: [2, 3], from: 1, to: 5 },
});

const bounds = { splatCount: 10, headVertexCount: 4, jointNames: ['Root', 'Hips'] };

describe('the blocks', () => {
  it('read back as written, after the records', () => {
    const bytes = shadeBytes(spec());
    const at = 16;
    const file = new Uint8Array(at + bytes.length);
    file.set(bytes, at);
    const shade = parseLipShade(file, at, bounds) as LipShade;
    expect(shade.nSeam).toBe(2);
    expect(shade.contactStart).toBe(5);
    expect(shade.nContact).toBe(1);
    expect([...shade.lips]).toEqual([0, 1, 2, 3]);
    expect([...shade.seam.subarray(0, 9)]).toEqual(
      [0, 2, 0.8, 2.5, 1, 1, 0.9, 0.5, 0.4].map(Math.fround),
    );
    expect([...shade.contact]).toEqual([10, 0.6, 20, 0.5].map(Math.fround));
    expect([...shade.cand]).toEqual([0, NONE]);
    expect([...shade.normals]).toEqual([0, 0, 1]);
    expect(shade.cage.count).toBe(2);
    expect([...shade.cage.headVertex]).toEqual([NONE, 3]);
    expect([...shade.cage.joints.subarray(4, 8)]).toEqual([1, 0, 0, 0]);
    expect(shade.open?.from).toBe(1);
    expect([...(shade.open as { low: Uint32Array }).low]).toEqual([2, 3]);
    expect(shade.rowsEnd).toBe(6);
  });

  it('read in slices to the same blocks and the same tables', async () => {
    const bytes = shadeBytes(spec());
    const at = 16;
    const file = new Uint8Array(at + bytes.length);
    file.set(bytes, at);
    const pause = () => Promise.resolve();
    const whole = parseLipShade(file, at, bounds) as LipShade;
    const sliced = (await parseLipShadeSliced(file, at, bounds, pause)) as LipShade;
    expect(sliced).toEqual(whole);
    for (const mode of ['bits', 'floats'] as const) {
      const a = lipShadeTables(whole, mode);
      const b = await lipShadeTablesSliced(sliced, mode, pause);
      expect([...b.words]).toEqual([...a.words]);
      expect(b.offsets).toEqual(a.offsets);
    }
    expect(await parseLipShadeSliced(new Uint8Array(16), 16, bounds, pause)).toBeNull();
  });

  it('is nothing for a file that ends with its records', () => {
    expect(parseLipShade(new Uint8Array(16), 16, bounds)).toBeNull();
  });

  it.each([
    ['cut short', (b: Uint8Array) => b.subarray(0, b.length - 8), /cut short/],
    [
      'rows past the character',
      (b: Uint8Array) => {
        new DataView(b.buffer).setUint32(12, 99, true);
        return b;
      },
      /rows the character does not have/,
    ],
    [
      'a lip vertex the head lacks',
      (b: Uint8Array) => {
        new DataView(b.buffer).setUint32(32 + 2 * 36, 7, true);
        return b;
      },
      /lip vertex/,
    ],
    [
      'bytes after the blocks',
      (b: Uint8Array) => {
        const out = new Uint8Array(b.length + 4);
        out.set(b);
        return out;
      },
      /not its blocks/,
    ],
    [
      'a block that is not the shade',
      (b: Uint8Array) => {
        b.set(new TextEncoder().encode('XXXX'), 0);
        return b;
      },
      /not what follows/,
    ],
  ])('refuses %s', (_name, hurt, message) => {
    const bytes = hurt(shadeBytes(spec()));
    expect(() => parseLipShade(bytes, 0, bounds)).toThrow(message);
  });

  it('refuses contact rows without their cage, and a candidate the cage does not have', () => {
    const noCage = spec();
    noCage.cage = [];
    noCage.cand = [[NONE, NONE]];
    expect(() => parseLipShade(shadeBytes(noCage), 0, bounds)).toThrow(/without their cage/);
    const badCand = spec();
    badCand.cand = [[5, NONE]];
    expect(() => parseLipShade(shadeBytes(badCand), 0, bounds)).toThrow(/candidate the cage/);
  });
});

describe('the rule', () => {
  const shade = parseLipShade(shadeBytes(spec()), 0, bounds) as LipShade;

  it('is 1 - smoothstep of the gap past rest over the fade', () => {
    expect(closure(2, 2, 2.5)).toBe(1);
    expect(closure(1, 2, 2.5)).toBe(1);
    expect(closure(2 + 1.25, 2, 2.5)).toBeCloseTo(0.5, 12);
    expect(closure(10, 2, 2.5)).toBe(0);
  });

  it('darkens a seam row by its trained k at rest, the colour its own', () => {
    // the upper lip's row at (0, 0.001, 0): 2 mm from the lower lip's nearest vertex, its rest
    const s = seamShade(shade, 0, [0, 0.001, 0], headRest);
    expect(s.w).toBeCloseTo(1, 9);
    expect(s.m).toBeCloseTo(0.2, 6);
    const rgb = shadeColor(new Float32Array([0.5, 0.5, 0.5]), s, 1);
    expect([...rgb].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0.1, 0.1, 0.1]);
  });

  it('closes a gap as the other lip a facing disk: shut within the slack, falling as the lips part', () => {
    // F(g) = 1 / (1 + g^2) for r = 1 mm; F(gap) / F(rest + 0.5), at most 1
    expect(lipDiskClosure(2, 2)).toBe(1);
    expect(lipDiskClosure(2.5, 2)).toBeCloseTo(1, 12);
    expect(lipDiskClosure(3.25, 2)).toBeCloseTo(7.25 / 11.5625, 12);
    expect(lipDiskClosure(20, 2)).toBeLessThan(0.02);
    expect(lipDiskClosure(4, 2)).toBeLessThan(lipDiskClosure(3, 2));
  });

  it('fades a seam row as the lips part by its gap alone, its own colour darkened, no donors', () => {
    const parted = new Float32Array(headRest);
    parted[7] -= 0.00125; // the lower lip's first vertex 1.25 mm further down: the gap 3.25 mm
    parted[10] -= 0.00125;
    const s = seamShade(shade, 0, [0, 0.001, 0], parted);
    expect(s.w).toBeCloseTo(7.25 / 11.5625, 6);
    expect(s.m).toBeCloseTo(1 - 0.8 * (7.25 / 11.5625), 6);
    expect(s.mixing).toBe(false);
    const rgb = shadeColor(new Float32Array([0.5, 0.5, 0.5]), s, 1);
    expect(rgb[0]).toBeCloseTo(0.5 * s.m, 6);
    expect(rgb[1]).toBeCloseTo(0.5 * s.m, 6);
  });

  it("measures a corner's gap to the farther lip; the opening per half does not count", () => {
    // the corner row at (0, 0, 0): 1 mm from both lips; its rest 1 mm, so shut at rest, whatever the halves say
    const atRest = seamShade(shade, 1, [0, 0, 0], headRest);
    expect(atRest.w).toBeCloseTo(1, 9);
    expect(atRest.m).toBeCloseTo(0.5, 9);
    expect(seamShade(shade, 1, [0, 0, 0], headRest).w).toBeCloseTo(1, 9);
    // the lower lip 1.25 mm further down: the farther lip 2.25 mm away
    const parted = new Float32Array(headRest);
    parted[7] -= 0.00125;
    parted[10] -= 0.00125;
    const opened = seamShade(shade, 1, [0, 0, 0], parted);
    expect(opened.w).toBeCloseTo(1 / (1 + 2.25 * 2.25) / (1 / (1 + 1.5 * 1.5)), 6);
    expect(opened.m).toBeCloseTo(1 - 0.5 * opened.w, 6);
  });

  it('darkens a contact row by its gap and its facing, the candidates posed', () => {
    // the row's point 10 mm under its candidate (the cage's first vertex at z 0.01), facing it
    const cageNow = new Float32Array([0, 0, 0.01, 1, 1, 1]);
    const atRest = contactFactor(shade, 0, [0, 0, 0], [0, 0, 1], cageNow);
    // face = exp(-10 / 20) = 0.6065; s0 0.5 -> the facing ratio is 1: the gap alone, wc = 1
    expect(atRest).toBeCloseTo(0.4, 6);
    // the candidate lifted 30 mm away: the gap grew past the fade
    const lifted = new Float32Array([0, 0, 0.04, 1, 1, 1]);
    expect(contactFactor(shade, 0, [0, 0, 0], [0, 0, 1], lifted)).toBe(1);
    // facing away: the facing ratio squared fades it although the gap is at rest
    expect(contactFactor(shade, 0, [0, 0, 0], [0, 0, -1], cageNow)).toBe(1);
  });

  it("multiplies the seam's factor by the contact's and clamps the colour first", () => {
    const s = seamShade(shade, 0, [0, 0.001, 0], headRest);
    const rgb = shadeColor(new Float32Array([1.5, 0.5, -1]), s, 0.5);
    expect([...rgb].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0.1, 0.05, 0]);
  });
});

describe("the mouth's opening", () => {
  const shade = parseLipShade(shadeBytes(spec()), 0, bounds) as LipShade;
  const open = shade.open as NonNullable<LipShade['open']>;

  it('is 0 with the lips shut and 1 once the edges part by the span, per half', () => {
    expect([...mouthOpeningOfHead(open, headRest, new Float32Array(2))]).toEqual([0, 0]);
    const parted = new Float32Array(headRest);
    parted[7] -= 0.006; // the left half's lower vertex 6 mm down: that half open
    expect([...mouthOpeningOfHead(open, parted, new Float32Array(2))]).toEqual([1, 0]);
  });

  it("takes torch's 90th percentile, linear between neighbours, over a half's upper vertices", () => {
    const edge = {
      up: new Uint32Array([0, 1, 2]),
      rest: new Float32Array([0, 0, 0]),
      half: new Float32Array([1, 1, 1]),
      low: new Uint32Array([0]),
      from: 0,
      to: 10,
    };
    // the upper vertices 1, 2 and 4 mm from the one lower vertex: sorted 1, 2, 4; at 0.9 * 2 = 1.8: 2 + 0.8 * 2 = 3.6
    const up = new Float32Array([0.001, 0, 0, 0.002, 0, 0, 0.004, 0, 0]);
    const out = mouthOpening(edge, up, new Float32Array(3), new Float32Array(2));
    const x = 0.36;
    expect(out[1]).toBeCloseTo(x * x * (3 - 2 * x), 6);
    expect(out[0]).toBe(0);
  });
});

describe('the tables', () => {
  const shade = parseLipShade(shadeBytes(spec()), 0, bounds) as LipShade;

  it('lay a seam row on three vec4, a contact row on two, a cage vertex on three, each table aligned', () => {
    const { words, floats, offsets } = lipShadeTables(shade, 'bits');
    expect(offsets.seamAt).toBe(0);
    expect(offsets.lipsAt).toBe(2 * SEAM_WORDS);
    expect(offsets.contactAt % 4).toBe(0);
    expect(offsets.candAt).toBe(offsets.contactAt + CONTACT_WORDS);
    expect(offsets.cageAt % 4).toBe(0);
    expect(offsets.words).toBe(offsets.cageAt + 2 * CAGE_WORDS);
    expect(floats[offsets.seamAt + 2]).toBe(Math.fround(0.8));
    expect(words[offsets.lipsAt + 3]).toBe(3);
    expect(words[offsets.candAt + 1]).toBe(NONE);
    expect(words[offsets.cageAt + 3]).toBe(NONE);
    expect(words[offsets.cageAt + CAGE_WORDS + 3]).toBe(3);
    expect(floats[offsets.contactAt + 6]).toBe(1);
  });

  it('keep whole numbers as values, none as -1, for the float texture', () => {
    const { floats, offsets } = lipShadeTables(shade, 'floats');
    expect(floats[offsets.lipsAt + 3]).toBe(3);
    expect(floats[offsets.candAt + 1]).toBe(-1);
    expect(floats[offsets.cageAt + 3]).toBe(-1);
    expect(floats[offsets.cageAt + CAGE_WORDS + 4]).toBe(1);
  });

  it('give a layout with the counts and the absolute offsets', () => {
    const { offsets } = lipShadeTables(shade, 'bits');
    const layout = lipShadeLayout(shade, offsets, 100);
    expect(layout.nSeam).toBe(2);
    expect(layout.seamAt).toBe(100);
    expect(layout.cageAt).toBe(100 + offsets.cageAt);
    expect(layout.s0Min).toBe(Math.fround(1e-4));
  });
});

describe('the compaction', () => {
  const shade = parseLipShade(shadeBytes(spec()), 0, bounds) as LipShade;

  it('is the same blocks when every row the rule touches is kept in place', () => {
    expect(
      compactLipShade(
        shade,
        Uint32Array.from({ length: 10 }, (_, i) => i),
      ),
    ).toBe(shade);
  });

  it('keeps the seam and contact rows the set keeps, renumbered', () => {
    // rows 1, 3, 5, 7 kept: the corner row (1) becomes row 0; the contact row (5) becomes row 2
    const c = compactLipShade(shade, new Uint32Array([1, 3, 5, 7]));
    expect(c.nSeam).toBe(1);
    expect([...c.seam.subarray(0, 2)]).toEqual([2, 1]);
    expect(c.contactStart).toBe(2);
    expect(c.nContact).toBe(1);
    expect([...c.cand]).toEqual([0, NONE]);
    expect(c.rowsEnd).toBe(3);
    // the contact row dropped: no contact band
    const d = compactLipShade(shade, new Uint32Array([0, 1, 2]));
    expect(d.nContact).toBe(0);
    expect(d.contactStart).toBe(0);
    expect(d.rowsEnd).toBe(2);
  });
});

describe('the lip-edge evaluator', () => {
  /** A small pack: 3 vertices, 2 coefficients, one joint at the identity, an eye on vertex 2. */
  const pack = (): AosRigPack => {
    const V = 3,
      E = 2;
    const half = (x: number): number => {
      // a float to fp16 bits (the values here are exact in fp16)
      const f = new Float32Array([x]);
      const b = new Uint32Array(f.buffer)[0];
      const sign = (b >>> 16) & 0x8000;
      const exp = ((b >>> 23) & 0xff) - 127 + 15;
      const mant = (b >>> 13) & 0x3ff;
      return x === 0 ? 0 : sign | (exp << 10) | mant;
    };
    const lanes = new Uint16Array(V * E * 3);
    // vertex v, coefficient c: delta (c + 1) * 0.5 on axis v % 3
    for (let v = 0; v < V; v++)
      for (let c = 0; c < E; c++) lanes[(v * E + c) * 3 + (v % 3)] = half((c + 1) * 0.5);
    const basis = new Uint32Array(Math.ceil(lanes.length / 2) + 1);
    for (let k = 0; k < lanes.length; k++) basis[k >>> 1] |= lanes[k] << ((k & 1) * 16);
    return {
      header: { headExt: { exprDim: E, dim: E + 4 }, joints: [{ name: 'Head' }] },
      vertexCount: V,
      coeffCount: E,
      maxInfluence: 1,
      neutral: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      basis,
      basisScale: new Float32Array([0.01, 0.02]),
      eyePositions: new Float32Array([0, 1, 0, 5, 5, 5]),
      eyeWeights: new Float32Array([0, 0, 1, 0, 0, 0]),
      bindTransform: new Float32Array([2, 0, 0, 0.1, 0, 2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1]),
      skinIndex: new Uint16Array([0, 0, 0]),
      skinWeight: new Float32Array([1, 1, 1]),
    } as unknown as AosRigPack;
  };

  it("gives the worker's whole-head blend for its vertices, expression, gaze and bind included", () => {
    const p = pack();
    const headExt = new Float32Array([0.3, -0.7, 0.2, 0.1, 0, 0]);
    const whole = new Float32Array(9);
    const head = {
      vertexCount: 3,
      coeffCount: 2,
      exprDim: 2,
      neutral: p.neutral,
      basis: p.basis,
      basisScale: p.basisScale,
      eyePositions: p.eyePositions,
      eyeWeights: p.eyeWeights,
      stitch: null,
      bind: p.bindTransform,
      weightSum: new Float32Array([1, 1, 1]),
    };
    blendHead(head, digestBasis(p.basis, p.basisScale, 3, 2), headExt, whole);
    const mine = headVerticesEvaluator(p, new Uint32Array([2, 0])).evaluate(
      headExt,
      new Float32Array(6),
    );
    expect([...mine.subarray(0, 3)]).toEqual([...whole.subarray(6, 9)]);
    expect([...mine.subarray(3, 6)]).toEqual([...whole.subarray(0, 3)]);
    // the expression moved vertex 0 along x by 0.3 * 0.5 * 0.01 - 0.7 * 1 * 0.02, then the bind doubled it and shifted
    expect(mine[3]).toBeCloseTo(2 * (0.3 * 0.005 - 0.7 * 0.02) + 0.1, 6);
  });
});
