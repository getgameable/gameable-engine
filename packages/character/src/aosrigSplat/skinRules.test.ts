/**
 * The skin rules, written once: the compute shader's text is held to `skinRules.ts` (the
 * lanes, every constant, the harmonics' terms), and the CPU reference of one point's skin is
 * pinned on cases whose answer is known by hand. The browser check that the two paths draw
 * the same frame (centres within 0.1 mm, the picture within 1 dB) is the WebGL lab's
 * (`examples/webgl-lab`, `pw/parity.mjs`); this is the part a node test can hold.
 */
import { describe, expect, it } from 'vitest';

import { boundSplatWgsl } from '../generated/index.js';
import { LANE } from './corrective.js';
import { BAND_CAP_M, HIDDEN_LANE, HIDE_GAP_M } from './mouthHidden.js';
import {
  REC,
  RECORD_FLOATS,
  RECORD_U32_LANES,
  SH_TERMS,
  SKIN_OUT_FLOATS,
  SKIN_RULES,
  jointReach,
  poseMovedPastGate,
  shBasis,
  skinColor,
  skinPoint,
  depthRange,
  sortByDepth,
} from './skinRules.js';

/** One identity skin matrix per joint, column-major. */
function identityBones(joints = 4): Float32Array {
  const bones = new Float32Array(joints * 16);
  for (let j = 0; j < joints; j++) for (let k = 0; k < 4; k++) bones[j * 16 + k * 5] = 1;
  return bones;
}

/** A record: the centre, a diagonal covariance, a colour, one joint at weight 1, no face. */
function record(
  center: [number, number, number],
  variances: [number, number, number] = [0.01, 0.02, 0.03],
  color: [number, number, number, number] = [0.5, 0.6, 0.7, 0.8],
): { f: Float32Array; u: Uint32Array } {
  const f = new Float32Array(RECORD_FLOATS);
  const u = new Uint32Array(f.buffer);
  f.set(center, REC.center);
  f[REC.fade] = 1;
  f[REC.covA] = variances[0];
  f[REC.covA + 3] = variances[1];
  f[REC.covB + 1] = variances[2];
  f.set(color, REC.color);
  u[REC.joints] = 0;
  f[REC.weights] = 1;
  return { f, u };
}

const params = new Float32Array(16);
const noHead = new Float32Array(0);
const noBand = new Float32Array(8);

/**
 * A number from the compute shader's arithmetic on x, y, z: numbers, the three names, `*`,
 * `-`, `+` and one level of parentheses, which is all `shValue` uses.
 *
 * @param text The expression.
 * @param x Direction x.
 * @param y Direction y.
 * @param z Direction z.
 * @returns Its value.
 */
function evaluateWgsl(text: string, x: number, y: number, z: number): number {
  const value = (token: string): number => {
    if (token === 'x') return x;
    if (token === 'y') return y;
    if (token === 'z') return z;
    const n = Number(token);
    if (!Number.isFinite(n)) throw new Error(`not a number: ${token}`);
    return n;
  };
  // a sum of signed products, each product a run of factors joined by *
  const sum = (s: string): number => {
    const terms = s
      .replace(/-/g, '+-')
      .split('+')
      .filter((t) => t.length > 0);
    return terms.reduce((acc, term) => acc + product(term), 0);
  };
  const product = (s: string): number => {
    let sign = 1;
    let body = s;
    if (body.startsWith('-')) {
      sign = -1;
      body = body.slice(1);
    }
    return sign * body.split('*').reduce((acc, factor) => acc * value(factor), 1);
  };
  const paren = /^(.*?)\((.*)\)$/.exec(text.replace(/\s+/g, ''));
  if (paren === null) return sum(text.replace(/\s+/g, ''));
  // factor*(...): the factors before the parenthesis times the sum inside
  const head = paren[1].replace(/\*$/, '');
  return (head.length > 0 ? product(head) : 1) * sum(paren[2]);
}

describe('the record lanes', () => {
  it('are the ones the corrective and the hidden points write', () => {
    expect(REC.fade).toBe(LANE.fade);
    expect(REC.slot).toBe(LANE.slot);
    expect(REC.kind).toBe(LANE.kind);
    expect(REC.hiddenKind).toBe(HIDDEN_LANE.kind);
    expect(REC.upper).toBe(HIDDEN_LANE.upper);
    expect(REC.lower).toBe(HIDDEN_LANE.lower);
    expect(REC.band).toBe(HIDDEN_LANE.band);
  });

  it('follow the compute shader struct, four floats a field', () => {
    const struct = /struct Gaussian \{([^}]*)\}/.exec(boundSplatWgsl);
    expect(struct).not.toBeNull();
    const fields = (struct as RegExpExecArray)[1]
      .split(',')
      .map((line) => line.trim().split(':')[0])
      .filter((name) => name.length > 0);
    expect(fields).toEqual([
      'center',
      'covA',
      'covB',
      'color',
      'joints',
      'weights',
      'face',
      'inv0',
      'inv1',
      'inv2',
      'origin',
    ]);
    const at = (name: string): number => fields.indexOf(name) * 4;
    expect(REC.center).toBe(at('center'));
    expect(REC.covA).toBe(at('covA'));
    expect(REC.covB).toBe(at('covB'));
    expect(REC.color).toBe(at('color'));
    expect(REC.joints).toBe(at('joints'));
    expect(REC.weights).toBe(at('weights'));
    expect(REC.face).toBe(at('face'));
    expect(REC.inv0).toBe(at('inv0'));
    expect(REC.inv1).toBe(at('inv1'));
    expect(REC.inv2).toBe(at('inv2'));
    expect(REC.origin).toBe(at('origin'));
    expect(fields.length * 4).toBe(RECORD_FLOATS);
    // the whole-number lanes: the shader bitcasts exactly these
    expect(RECORD_U32_LANES).toEqual([16, 17, 18, 19, 24, 25, 26, 31, 35, 39, 43]);
    for (const lane of ['inv0.w', 'inv1.w', 'inv2.w', 'origin.w'])
      expect(boundSplatWgsl).toContain(`bitcast<u32>(g.${lane})`);
    expect(boundSplatWgsl).toContain('bitcast<f32>(g.face.w)');
  });
});

describe('the constants', () => {
  it("are the compute shader's", () => {
    expect(boundSplatWgsl).toContain(`STRETCH_MAX:f32=${String(SKIN_RULES.stretchMax)};`);
    expect(boundSplatWgsl).toContain('STRETCH_MIN:f32=1.0/1.5;');
    expect(SKIN_RULES.stretchMin).toBeCloseTo(1 / 1.5, 12);
    expect(boundSplatWgsl).toContain(
      `smoothstep(${String(SKIN_RULES.hideGapM[0])},${String(SKIN_RULES.hideGapM[1])},gap)`,
    );
    expect(SKIN_RULES.hideGapM).toEqual(HIDE_GAP_M);
    const push = SKIN_RULES.plugPush;
    expect(boundSplatWgsl).toContain(
      `${String(push.stepM)}*smoothstep(0.0,${String(push.rampM)},gap)+${String(push.slope)}*min(gap,${String(push.capM)})`,
    );
    expect(boundSplatWgsl).toContain(`min(size,${String(SKIN_RULES.bandCapM)})`);
    expect(SKIN_RULES.bandCapM).toBe(BAND_CAP_M);
    expect(boundSplatWgsl).toContain(`area>${String(SKIN_RULES.minTriangleArea)}`);
    expect(boundSplatWgsl).toContain(`array<mat4x4f,${String(SKIN_RULES.maxBones)}>`);
  });

  it('spell the harmonics as the compute shader does, term by term', () => {
    const cases = [...boundSplatWgsl.matchAll(/case (\d+)u: \{return ([^;]+);\}/g)];
    const fallback = /default: \{return ([^;]+);\}/.exec(boundSplatWgsl);
    expect(cases.length).toBe(14);
    expect(fallback).not.toBeNull();
    const expressions = new Map<number, string>();
    for (const m of cases) expressions.set(Number(m[1]), m[2]);
    expressions.set(14, (fallback as RegExpExecArray)[1]);
    expect(SH_TERMS.length).toBe(15);
    const directions = [
      [0.3, -0.5, 0.812],
      [1, 0, 0],
      [0, 0.6, -0.8],
      [-0.577, 0.577, 0.577],
    ];
    for (let k = 0; k < 15; k++) {
      const expression = expressions.get(k);
      expect(expression).toBeDefined();
      for (const [x, y, z] of directions)
        expect(shBasis(k, x, y, z)).toBeCloseTo(evaluateWgsl(expression as string, x, y, z), 9);
    }
  });
});

describe('the skin of one point', () => {
  it('leaves a body point where it rests under identity bones', () => {
    const { f, u } = record([0.1, 1.2, -0.3]);
    const out = new Float32Array(SKIN_OUT_FLOATS);
    skinPoint(SKIN_RULES, f, u, 0, identityBones(), noHead, noHead, noBand, params, out, 0, true);
    expect([...out.subarray(0, 3)]).toEqual([0.1, 1.2, -0.3].map((v) => Math.fround(v)));
    expect([...out.subarray(3, 9)].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([
      0.01, 0, 0, 0.02, 0, 0.03,
    ]);
    expect(out[9]).toBeCloseTo(0.8, 6);
    expect([...out.subarray(10, 19)]).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  });

  it('moves and turns with its bones, blended by weight', () => {
    const { f, u } = record([1, 0, 0]);
    const bones = identityBones(2);
    // joint 1: a quarter turn about y, then a shift of (0, 0.5, 0)
    bones.set([0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0.5, 0, 1], 16);
    u[REC.joints] = 0;
    u[REC.joints + 1] = 1;
    f[REC.weights] = 0.25;
    f[REC.weights + 1] = 0.75;
    const out = new Float32Array(SKIN_OUT_FLOATS);
    skinPoint(SKIN_RULES, f, u, 0, bones, noHead, noHead, noBand, params, out, 0, true);
    // 0.25 of (1, 0, 0) + 0.75 of ((0, 0.5, -1)) = (0.25, 0.375, -0.75)
    expect(out[0]).toBeCloseTo(0.25, 6);
    expect(out[1]).toBeCloseTo(0.375, 6);
    expect(out[2]).toBeCloseTo(-0.75, 6);
    // the shape follows the blended 3 x 3 (no orthonormalising: the compute pass does none either)
    const a = out.subarray(10, 19);
    expect(a[0]).toBeCloseTo(0.25, 6);
    expect(a[2]).toBeCloseTo(0.75, 6);
    expect(a[6]).toBeCloseTo(-0.75, 6);
    expect(a[8]).toBeCloseTo(0.25, 6);
  });

  it("rides its face triangle: the point follows the triangle's move, its shape the turn", () => {
    const { f, u } = record([0, 0.1, 0]);
    // the rest triangle in the xy plane, the point 0.1 above its first corner along y
    const rest = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    u[REC.face] = 0;
    u[REC.face + 1] = 1;
    u[REC.face + 2] = 2;
    f[REC.blend] = 1;
    // the rest frame's inverse: [e1 e2 n] is the identity at rest, so inv is too
    f[REC.inv0] = 1;
    f[REC.inv1 + 1] = 1;
    f[REC.inv2 + 2] = 1;
    f.set([0, 0, 0], REC.origin);
    // the triangle now: shifted by (0, 0, 2)
    const now = new Float32Array([0, 0, 2, 1, 0, 2, 0, 1, 2]);
    const out = new Float32Array(SKIN_OUT_FLOATS);
    skinPoint(SKIN_RULES, f, u, 0, identityBones(), now, rest, noBand, params, out, 0, true);
    expect([...out.subarray(0, 3)].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 0.1, 2]);
    expect([...out.subarray(10, 19)]).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    // stretched three times over: the shape's stretch is capped at 1.5
    const wide = new Float32Array([0, 0, 0, 3, 0, 0, 0, 1, 0]);
    skinPoint(SKIN_RULES, f, u, 0, identityBones(), wide, rest, noBand, params, out, 0, true);
    expect(out[0]).toBeCloseTo(0, 6);
    expect(out[10]).toBeCloseTo(SKIN_RULES.stretchMax, 6);
    expect(out[3]).toBeCloseTo(0.01 * SKIN_RULES.stretchMax ** 2, 6);
  });

  it("fades a pose correction by its slot's weight and shows a new point by it", () => {
    const { f, u } = record([0, 0, 0]);
    f[REC.fade] = 0.25;
    f[REC.slot] = 2;
    const out = new Float32Array(SKIN_OUT_FLOATS);
    const p = new Float32Array(16);
    p[8 + 2] = 0.5; // slot 2 half on
    skinPoint(SKIN_RULES, f, u, 0, identityBones(), noHead, noHead, noBand, p, out, 0, true);
    expect(out[9]).toBeCloseTo(0.8 * (1 + 0.5 * (0.25 - 1)), 6);
    f[REC.kind] = 1;
    skinPoint(SKIN_RULES, f, u, 0, identityBones(), noHead, noHead, noBand, p, out, 0, true);
    expect(out[9]).toBeCloseTo(0.8 * 0.5, 6);
  });

  it('hides a listed point as the lips part, and pushes a plug back', () => {
    const { f, u } = record([0, 0, 0]);
    u[REC.hiddenKind] = 2;
    u[REC.upper] = 0;
    u[REC.lower] = 1;
    const rest = new Float32Array([0, 0.01, 0, 0, -0.01, 0]);
    const parted = new Float32Array([0, 0.012, 0, 0, -0.012, 0]); // 4 mm apart past rest
    const p = new Float32Array(16);
    p.set([0, 1, 0, 1, 0, 0, 1, 1]); // up +y, the hidden points on; forward +z, the band cap on
    const out = new Float32Array(SKIN_OUT_FLOATS);
    skinPoint(SKIN_RULES, f, u, 0, identityBones(), parted, rest, noBand, p, out, 0, true);
    expect(out[9]).toBeCloseTo(0, 6);
    skinPoint(SKIN_RULES, f, u, 0, identityBones(), rest, rest, noBand, p, out, 0, true);
    expect(out[9]).toBeCloseTo(0.8, 6);
    // with the hidden points off nothing fades
    p[3] = 0;
    skinPoint(SKIN_RULES, f, u, 0, identityBones(), parted, rest, noBand, p, out, 0, true);
    expect(out[9]).toBeCloseTo(0.8, 6);
    // a plug: half way between the lips' moves, pushed back along forward
    p[3] = 1;
    u[REC.hiddenKind] = 1;
    skinPoint(SKIN_RULES, f, u, 0, identityBones(), parted, rest, noBand, p, out, 0, true);
    const gap = 0.004;
    const push = 0.003 + 0.25 * gap;
    expect(out[1]).toBeCloseTo(0, 6);
    expect(out[2]).toBeCloseTo(-push, 6);
  });

  it("caps a band point's sizes toward 2.5 mm as the lips part there", () => {
    const { f, u } = record([0, 0, 0], [0.01, 0.01, 0.01]);
    u[REC.hiddenKind] = 3;
    u[REC.upper] = 0;
    u[REC.lower] = 1;
    u[REC.band] = 1;
    const band = new Float32Array([1, 0, 0, 0, 0.1, 0.1, 0.1, 0]); // no turn, 10 cm sizes
    const rest = new Float32Array([0, 0.01, 0, 0, -0.01, 0]);
    const parted = new Float32Array([0, 0.02, 0, 0, -0.02, 0]);
    const p = new Float32Array(16);
    p.set([0, 1, 0, 1, 0, 0, 1, 1]);
    const out = new Float32Array(SKIN_OUT_FLOATS);
    skinPoint(SKIN_RULES, f, u, 0, identityBones(), parted, rest, band, p, out, 0, true);
    expect(out[3]).toBeCloseTo(SKIN_RULES.bandCapM ** 2, 9);
    expect(out[9]).toBeCloseTo(0.8, 6); // a band point never fades
  });
});

describe('the colour', () => {
  it('is the stored colour without harmonics, and adds a band-one term facing the camera', () => {
    const { f, u } = record([0, 0, 0]);
    const skinned = new Float32Array(SKIN_OUT_FLOATS);
    skinPoint(
      SKIN_RULES,
      f,
      u,
      0,
      identityBones(),
      noHead,
      noHead,
      noBand,
      params,
      skinned,
      0,
      true,
    );
    const out = new Float32Array(3);
    skinColor(f, 0, noHead, 0, 0, skinned, 0, [0, 0, 1], out, 0);
    expect([...out]).toEqual([0.5, 0.6, 0.7].map((v) => Math.fround(v)));
    // nine harmonics: only the z term of band one set, per channel; the camera on +z gives d = (0, 0, -1)
    const harmonics = new Float32Array(9);
    harmonics[1] = 0.2;
    harmonics[3 + 1] = -0.4;
    harmonics[6 + 1] = 1;
    skinColor(f, 0, harmonics, 0, 9, skinned, 0, [0, 0, 1], out, 0);
    const basis = shBasis(1, 0, 0, -1);
    expect(out[0]).toBeCloseTo(0.5 + basis * 0.2, 6);
    expect(out[1]).toBeCloseTo(0.6 + basis * -0.4, 6);
    expect(out[2]).toBeCloseTo(0.7 + basis, 6);
  });
});

describe('the draw order', () => {
  it("is the fork's counting sort: far bin first, one entry a point", () => {
    const count = 1000;
    const centers = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) centers[i * 3 + 2] = -((i * 7919) % 1000) / 500; // depths 0..2 shuffled
    const view = new Float32Array(16);
    view[0] = view[5] = view[10] = view[15] = 1;
    const order = new Uint32Array(count);
    const scratch = new Uint32Array(count + 2 * 4096);
    sortByDepth(centers, count, view, 0, 2, 4096, order, scratch);
    const seen = new Set(order);
    expect(seen.size).toBe(count);
    for (let k = 1; k < count; k++) {
      const a = -centers[order[k - 1] * 3 + 2];
      const b = -centers[order[k] * 3 + 2];
      expect(a).toBeGreaterThanOrEqual(b - 2 / 4095);
    }
  });
});

describe('the re-sort gate', () => {
  it("measures each joint's reach from the points it carries", () => {
    const f = new Float32Array(RECORD_FLOATS * 2);
    const u = new Uint32Array(f.buffer);
    f.set([0, 1, 0], 0);
    u[REC.joints] = 1;
    f[REC.weights] = 1;
    f.set([0.5, 0, 0], RECORD_FLOATS);
    u[RECORD_FLOATS + REC.joints] = 0;
    f[RECORD_FLOATS + REC.weights] = 0.2; // under a quarter: not counted
    u[RECORD_FLOATS + REC.joints + 1] = 1;
    f[RECORD_FLOATS + REC.weights + 1] = 0.8;
    const reach = jointReach(f, u, 2, [0, 0, 0, 0, 0.5, 0], 2);
    expect(reach[0]).toBe(0);
    expect(reach[1]).toBeCloseTo(Math.hypot(0.5, 0.5), 6);
  });

  it('lets a whole body sway and stops a joint that turns its points far', () => {
    const joints = 3;
    const bones = identityBones(joints);
    const sorted = identityBones(joints);
    const places = new Float32Array([0, 0, 0, 0, 1, 0, 0, 2, 0]);
    const swayed = new Float32Array([0.03, 0, 0, 0.03, 1, 0, 0.03, 2, 0]);
    const reach = new Float32Array([1, 0.5, 0.2]);
    const gate = SKIN_RULES.sortGate;
    expect(poseMovedPastGate(bones, sorted, swayed, places, reach, joints, gate)).toBe(false);
    const oneMoved = new Float32Array([0, 0, 0, 0, 1, 0, 0.09, 2, 0]);
    expect(poseMovedPastGate(bones, sorted, oneMoved, places, reach, joints, gate)).toBe(true);
    // joint 0 turns 0.05: with a reach of 1 m its points move past the gate
    bones[1] = 0.05;
    expect(poseMovedPastGate(bones, sorted, places, places, reach, joints, gate)).toBe(true);
    // the same turn on the short-reach joint moves nothing the sort minds
    bones[1] = 0;
    bones[32 + 1] = 0.05;
    expect(poseMovedPastGate(bones, sorted, places, places, reach, joints, gate)).toBe(false);
    bones[32 + 1] = 0.2; // past the turn's own gate
    expect(poseMovedPastGate(bones, sorted, places, places, reach, joints, gate)).toBe(true);
  });
});

describe('sortByDepth with a share (the points lever)', () => {
  it('keeps an evenly spread share at the front of the order, every point still present once', () => {
    const count = 4000;
    const centers = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) centers[i * 3 + 2] = -((i * 37) % 1000) / 500;
    const view = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const bins = 64;
    const order = new Uint32Array(count);
    const scratch = new Uint32Array(count + 2 * (bins + 1));
    const kept = sortByDepth(centers, count, view, 0, 2, bins, order, scratch, 0.25);
    expect(kept).toBeGreaterThan(count * 0.22);
    expect(kept).toBeLessThan(count * 0.28);
    expect(new Set(order).size).toBe(count);
    // the kept points come far first
    const depthOf = (i: number): number => -centers[i * 3 + 2];
    for (let k = 1; k < kept; k++)
      expect(depthOf(order[k])).toBeLessThanOrEqual(depthOf(order[k - 1]) + 2 / (bins - 1) + 1e-6);
    // the same share again is the same subset (stable per index)
    const again = new Uint32Array(count);
    sortByDepth(centers, count, view, 0, 2, bins, again, scratch, 0.25);
    expect([...again.subarray(0, kept)].sort((a, b) => a - b)).toEqual(
      [...order.subarray(0, kept)].sort((a, b) => a - b),
    );
    // share 1, or the old scratch size, keeps every point
    expect(sortByDepth(centers, count, view, 0, 2, bins, order, scratch, 1)).toBe(count);
    expect(
      sortByDepth(centers, count, view, 0, 2, bins, order, new Uint32Array(count + 2 * bins), 0.25),
    ).toBe(count);
  });
});

describe('depthRange (the sort range from the posed points)', () => {
  /** A view looking down -z from the origin: depth = -z. */
  const identity = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

  it('spans the points as they are, not a rest sphere: a body far from its rest place still fills the bins', () => {
    // a thousand points posed 3 to 5 m away (a rest sphere of radius 1 about the origin would miss them all)
    const count = 1000;
    const centers = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) centers[i * 3 + 2] = -(3 + (2 * i) / count);
    const r = depthRange(centers, count, identity);
    expect(r.near).toBeCloseTo(3, 5);
    expect(r.far).toBeCloseTo(5 - 2 / count, 5);
    const bins = 4096;
    const order = new Uint32Array(count);
    const scratch = new Uint32Array(count + 2 * (bins + 1));
    sortByDepth(centers, count, identity, r.near, r.far, bins, order, scratch);
    let used = 0;
    for (let b = 0; b < bins; b++) if (scratch[count + b] > 0) used++;
    expect(used).toBeGreaterThan(64);
    // farthest first
    expect(order[0]).toBe(count - 1);
    expect(order[count - 1]).toBe(0);
  });

  it('keeps sorting with the eye inside the points: a positive near, the points behind the eye in the nearest bin', () => {
    const count = 400;
    const centers = new Float32Array(count * 3);
    // points from 1 m behind the eye to 1 m in front
    for (let i = 0; i < count; i++) centers[i * 3 + 2] = 1 - (2 * i) / (count - 1);
    const r = depthRange(centers, count, identity);
    expect(r.near).toBe(0.001);
    expect(r.far).toBeCloseTo(1, 5);
    const bins = 256;
    const order = new Uint32Array(count);
    const scratch = new Uint32Array(count + 2 * (bins + 1));
    sortByDepth(centers, count, identity, r.near, r.far, bins, order, scratch);
    let used = 0;
    for (let b = 0; b < bins; b++) if (scratch[count + b] > 0) used++;
    expect(used).toBeGreaterThan(64);
    // the farthest point in front leads; every point behind the eye comes after every point clearly in front
    expect(order[0]).toBe(count - 1);
    const position = new Uint32Array(count);
    for (let k = 0; k < count; k++) position[order[k]] = k;
    let lastFront = -1;
    let firstBehind = count;
    for (let i = 0; i < count; i++) {
      const depth = -centers[i * 3 + 2];
      if (depth > 0.01) lastFront = Math.max(lastFront, position[i]);
      if (depth < 0) firstBehind = Math.min(firstBehind, position[i]);
    }
    expect(firstBehind).toBeGreaterThan(lastFront);
  });

  it('never returns an empty range', () => {
    const r = depthRange(new Float32Array(0), 0, identity);
    expect(r.far).toBeGreaterThan(r.near);
    const same = new Float32Array([0, 0, -2, 0, 0, -2]);
    const r2 = depthRange(same, 2, identity);
    expect(r2.near).toBeCloseTo(2, 5);
    expect(r2.far).toBeGreaterThan(r2.near);
  });
});

describe('the lip shade (lipShade.ts) in the compute shader', () => {
  it("carries the rules' closures (the contact's smoothstep, the seam's facing disk) and the contact's facing", () => {
    // 1 - smoothstep((gap - rest) / fade), in one place for both bands
    expect(boundSplatWgsl).toContain(
      'fn closure(gap:f32,rest:f32,fade:f32)->f32 { let u=clamp((gap-rest)/fade,0.0,1.0); return 1.0-u*u*(3.0-2.0*u); }',
    );
    // the seam's gap: the other lip's nearest vertex, in mm, a corner's the farther lip
    expect(boundSplatWgsl).toContain('if(side<2u && l==side) {continue;}');
    expect(boundSplatWgsl).toContain('gap=max(gap,sqrt(best)*1000.0);');
    // the seam's closure: the other lip as a facing disk, F(gap) / F(rest + slack), no opening per half, no donors
    expect(boundSplatWgsl).toContain('const LIP_DISK_R2:f32=1.0; const LIP_DISK_SLACK:f32=0.5;');
    expect(boundSplatWgsl).toContain('let w=lipDiskClosure(gap,aux[s+1]);');
    expect(boundSplatWgsl).not.toContain('w*=1.0-params.openY');
    // the donors mixed in by the closure, the colour clamped first, then the factors
    expect(boundSplatWgsl).toContain('rgb=clamp(rgb,vec3f(0),vec3f(1));');
    expect(boundSplatWgsl).toContain(
      'if(wseam>=0.0 && wseam<1.0) { rgb=wseam*rgb+(1.0-wseam)*donor; }',
    );
    expect(boundSplatWgsl).toContain('rgb*=seam;');
    // the contact's facing: max(0, n . d / r) exp(-r mm / fade), the ratio squared where it fades more
    expect(boundSplatWgsl).toContain('face+=max(dot(d/r,tn),0.0)*exp(-r*1000.0/fade);');
    expect(boundSplatWgsl).toContain(
      'if(s0>0.0 && s0>=params.s0Min) { let fr=clamp(face/s0,0.0,1.0); wc=min(wc,fr*fr); }',
    );
    expect(boundSplatWgsl).toContain('const NONE:u32=0xFFFFFFFFu;');
  });

  it('reads its layout from the params block in the order the WGSL path writes it', () => {
    const struct = /struct Params \{([^}]*)\}/.exec(boundSplatWgsl);
    expect(struct).not.toBeNull();
    const fields = (struct as RegExpExecArray)[1]
      .split(',')
      .map((f) => f.trim().split(':')[0])
      .filter((f) => f.length > 0);
    expect(fields.slice(8)).toEqual([
      'rowAt',
      'nSeam',
      'contactStart',
      'nContact',
      'seamAt',
      'lipsAt',
      'nLip0',
      'nLip1',
      'contactAt',
      'candAt',
      'candPerRow',
      'cageAt',
      's0Min',
      'openX',
      'openY',
      'mouthMotionAt',
    ]);
  });
});
