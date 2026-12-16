/**
 * The skin rules, written once: what moves a character's gaussian from its rest record to the
 * frame, on both paths.
 *
 * The WebGPU path runs them as the compute pass `bound_splat.wgsl` (one thread per point,
 * writing the sink's buffers); the WebGL fallback runs them in the vertex stage
 * (`webglSkinNodes.ts`, a gaussian source for the fork's edit 28) and, for the draw order, on
 * the CPU in a worker (`webglSkinWorker.ts`). All three read this module: the record's lanes,
 * every constant, and the reference of one point's skin below, which the worker runs as it
 * stands and the tests hold the compute shader's text to (`skinRules.test.ts`), so the paths
 * cannot drift apart without a test saying so.
 *
 * The record is `packGaussianChunk`'s: 44 floats a point, the binding's lanes after the
 * gaussian's own (`corrective.ts` LANE, `mouthHidden.ts` HIDDEN_LANE write into them).
 */

import { LANE } from './corrective.js';
import { BAND_CAP_M, HIDDEN_LANE, HIDE_GAP_M } from './mouthHidden.js';

/** Floats a packed record holds (`packGaussianChunk`). */
export const RECORD_FLOATS = 44;

/** Where each value sits in a record, as the compute pass's `Gaussian` struct lays it out. */
export const REC = {
  /** xyz: the rest centre, the character's space. */
  center: 0,
  /** center.w: the opacity factor a pose correction fades this point to at full blend (1: none). */
  fade: LANE.fade,
  /** c00 c01 c02 c11 of the rest covariance. */
  covA: 4,
  /** c12 c22. */
  covB: 8,
  /** covB.z: the correction weight slot (0 to 3). */
  slot: LANE.slot,
  /** covB.w: 1 for a correction's own new point (shown by its slot's weight), 0 for the character's. */
  kind: LANE.kind,
  /** r g b a: the stored colour (0.5 + C0 f_dc) and the opacity. */
  color: 12,
  /** Four joint indices (u32 bits). */
  joints: 16,
  /** Four weights. */
  weights: 20,
  /** Three head vertex indices of the face triangle (u32 bits). */
  face: 24,
  /** face.w: the face binding's blend, 0 for a body point. */
  blend: 27,
  /** The rest frame's inverse, three rows of three (xyz of inv0, inv1, inv2). */
  inv0: 28,
  /** inv0.w: the closed mouth's hidden kind (u32 bits): 0 none, 1 plug, 2 hidden, 3 the lips' band. */
  hiddenKind: HIDDEN_LANE.kind,
  inv1: 32,
  /** inv1.w: the upper lip vertex (u32 bits). */
  upper: HIDDEN_LANE.upper,
  inv2: 36,
  /** inv2.w: the lower lip vertex (u32 bits). */
  lower: HIDDEN_LANE.lower,
  /** xyz: the binding's origin on the rest triangle. */
  origin: 40,
  /** origin.w: a band point's 1-based place in the band shapes (u32 bits), 0 for none. */
  band: HIDDEN_LANE.band,
} as const;

/** The lanes that hold whole numbers as u32 bits; the WebGL path stores their values as floats. */
export const RECORD_U32_LANES: readonly number[] = [
  REC.joints,
  REC.joints + 1,
  REC.joints + 2,
  REC.joints + 3,
  REC.face,
  REC.face + 1,
  REC.face + 2,
  REC.hiddenKind,
  REC.upper,
  REC.lower,
  REC.band,
];

/** The rules' numbers. */
export interface SkinRules {
  /** A face point's stretch with its triangle is kept within this of its rest size, each axis. */
  readonly stretchMin: number;
  readonly stretchMax: number;
  /** The lips' gap (metres) over which a hidden point fades: 1 at the first, 0 from the second. */
  readonly hideGapM: readonly [number, number];
  /** A plug's push back along the head's forward: a step of `stepM` over `rampM` of gap, then `slope` of the gap up to `capM`. */
  readonly plugPush: { readonly rampM: number; readonly stepM: number; readonly slope: number; readonly capM: number };
  /** The lips' band points' sizes are capped toward this as the lips part. */
  readonly bandCapM: number;
  /** A face triangle smaller than this (twice its area) binds nothing. */
  readonly minTriangleArea: number;
  /** Bone matrices a character may have. */
  readonly maxBones: number;
  /** Depth bins of the draw order (the fork's counting sort). */
  readonly sortBins: number;
  /** The sort's own re-sort threshold: the cosine of the view direction's turn (the fork's 0.9995, about 1.81 degrees). */
  readonly sortTurnCos: number;
  /** The pose gate for a re-sort (the studio's rule, on matrices): a rotation entry or a translation moved this far. */
  readonly sortGate: { readonly rotation: number; readonly positionM: number };
}

/** The rules' numbers, as the compute pass has them. */
export const SKIN_RULES: SkinRules = {
  stretchMin: 1 / 1.5,
  stretchMax: 1.5,
  hideGapM: HIDE_GAP_M,
  plugPush: { rampM: 0.002, stepM: 0.003, slope: 0.25, capM: 0.03 },
  bandCapM: BAND_CAP_M,
  minTriangleArea: 1e-10,
  maxBones: 128,
  sortBins: 4096,
  sortTurnCos: 0.9995,
  // The studio gates on 0.01 of a unit quaternion and 0.015 m of a bone's move; here a joint's turn counts by the
  // points it moves (its turn times its reach) and a joint's move relative to the whole body's, both against 0.04 m,
  // and a turn of 0.1 (about 6 degrees) counts on its own. Measured on a test character's idle (a weight-shifting
  // sway): 0.015 m re-sorts 5.3 times a second, 0.03 m 1.6, 0.04 m about once, 0.05 m never in 20 s.
  sortGate: { rotation: 0.1, positionM: 0.04 },
};

/**
 * The real spherical harmonics of bands 1 to 3, as the compute pass evaluates them (`shValue`):
 * term `k` of 15 is `factor` times a sum of monomials `weight x^a y^b z^c`. One table for the
 * CPU (`shBasis`) and the vertex stage (`webglSkinNodes.ts`); the test holds the shader's text
 * to it.
 */
export const SH_TERMS: readonly {
  readonly factor: number;
  readonly monomials: readonly (readonly [number, number, number, number])[];
}[] = [
  { factor: -0.4886025119, monomials: [[1, 0, 1, 0]] },
  { factor: 0.4886025119, monomials: [[1, 0, 0, 1]] },
  { factor: -0.4886025119, monomials: [[1, 1, 0, 0]] },
  { factor: 1.0925484306, monomials: [[1, 1, 1, 0]] },
  { factor: -1.0925484306, monomials: [[1, 0, 1, 1]] },
  {
    factor: 0.3153915653,
    monomials: [
      [2, 0, 0, 2],
      [-1, 2, 0, 0],
      [-1, 0, 2, 0],
    ],
  },
  { factor: -1.0925484306, monomials: [[1, 1, 0, 1]] },
  {
    factor: 0.5462742153,
    monomials: [
      [1, 2, 0, 0],
      [-1, 0, 2, 0],
    ],
  },
  {
    factor: -0.5900435899,
    monomials: [
      [3, 2, 1, 0],
      [-1, 0, 3, 0],
    ],
  },
  { factor: 2.8906114426, monomials: [[1, 1, 1, 1]] },
  {
    factor: -0.4570457995,
    monomials: [
      [4, 0, 1, 2],
      [-1, 2, 1, 0],
      [-1, 0, 3, 0],
    ],
  },
  {
    factor: 0.3731763326,
    monomials: [
      [2, 0, 0, 3],
      [-3, 2, 0, 1],
      [-3, 0, 2, 1],
    ],
  },
  {
    factor: -0.4570457995,
    monomials: [
      [4, 1, 0, 2],
      [-1, 3, 0, 0],
      [-1, 1, 2, 0],
    ],
  },
  {
    factor: 1.4453057213,
    monomials: [
      [1, 2, 0, 1],
      [-1, 0, 2, 1],
    ],
  },
  {
    factor: -0.5900435899,
    monomials: [
      [1, 3, 0, 0],
      [-3, 1, 2, 0],
    ],
  },
];

/**
 * Term `k` of `SH_TERMS` at a unit direction.
 *
 * @param k The term, 0 to 14.
 * @param x Direction x.
 * @param y Direction y.
 * @param z Direction z.
 * @returns The basis value.
 */
export function shBasis(k: number, x: number, y: number, z: number): number {
  const term = SH_TERMS[k];
  let sum = 0;
  for (const [weight, a, b, c] of term.monomials) sum += weight * x ** a * y ** b * z ** c;
  return term.factor * sum;
}

/** Floats `skinPoint` writes per point when asked for the whole skin (`full`). */
export const SKIN_OUT_FLOATS = 19;

/**
 * One point's skin, on the CPU: the reference the worker runs for the draw order and the
 * tests hold both shaders to. Self-contained on purpose (no closure, no import: its source is
 * copied into the worker as text), so every number it needs comes in as an argument.
 *
 * Writes the posed centre to `out[at .. at + 2]`; with `full`, also the posed covariance
 * `c00 c01 c02 c11 c12 c22` to `out[at + 3 .. at + 8]`, the opacity to `out[at + 9]` and the
 * point's shape turn `J` (3 x 3, row-major) to `out[at + 10 .. at + 18]`, which the colour's
 * view direction is read through.
 *
 * @param rules The numbers (`SKIN_RULES`).
 * @param f The records, 44 floats a point.
 * @param u The same records read as u32 (the whole-number lanes).
 * @param o The point's first lane (`i * 44`).
 * @param bones The skin matrices, 16 column-major floats a joint (the compute pass's uniform).
 * @param head The head's vertices this frame, xyz each (the character's space).
 * @param headRest The head's vertices at rest, xyz each.
 * @param bandShapes The lips' band points' own shapes, 8 floats a band point (turn wxyz, sizes xyz, pad).
 * @param params 16 floats: the head's up (xyz; w 1 while the hidden points play), the head's forward (xyz; w 1
 *   while the band's size cap is on), the four correction weights, then four spare.
 * @param out Where to write.
 * @param at The first float to write.
 * @param full Whether to write the covariance, the opacity and the turn too.
 * @returns Nothing; `out` is written.
 */
export function skinPoint(
  rules: SkinRules,
  f: Float32Array,
  u: Uint32Array,
  o: number,
  bones: Float32Array,
  head: ArrayLike<number>,
  headRest: ArrayLike<number>,
  bandShapes: ArrayLike<number>,
  params: ArrayLike<number>,
  out: Float32Array,
  at: number,
  full: boolean,
): void {
  let px = f[o],
    py = f[o + 1],
    pz = f[o + 2];
  // J: the shape's turn and stretch, row-major, identity to begin with
  let j00 = 1,
    j01 = 0,
    j02 = 0,
    j10 = 0,
    j11 = 1,
    j12 = 0,
    j20 = 0,
    j21 = 0,
    j22 = 1;
  const blend = f[o + 27];
  const hiddenKind = params[3] > 0.5 ? u[o + 31] : 0;
  let hide = 0,
    band = 0;
  if (hiddenKind > 0) {
    const ui = u[o + 35] * 3,
      li = u[o + 39] * 3;
    const dux = head[ui] - headRest[ui],
      duy = head[ui + 1] - headRest[ui + 1],
      duz = head[ui + 2] - headRest[ui + 2];
    const dlx = head[li] - headRest[li],
      dly = head[li + 1] - headRest[li + 1],
      dlz = head[li + 2] - headRest[li + 2];
    const gap = Math.max(
      0,
      (dux - dlx) * params[0] + (duy - dly) * params[1] + (duz - dlz) * params[2],
    );
    const r0 = rules.hideGapM[0],
      r1 = rules.hideGapM[1];
    const t = Math.min(1, Math.max(0, (gap - r0) / (r1 - r0)));
    const ramp = t * t * (3 - 2 * t);
    hide = hiddenKind === 3 ? 0 : ramp;
    band = hiddenKind === 3 && params[7] > 0.5 ? ramp : 0;
    if (hiddenKind === 1) {
      const s = Math.min(1, Math.max(0, gap / rules.plugPush.rampM));
      const push =
        rules.plugPush.stepM * s * s * (3 - 2 * s) +
        rules.plugPush.slope * Math.min(gap, rules.plugPush.capM);
      px += 0.5 * (dux + dlx) - push * params[4];
      py += 0.5 * (duy + dly) - push * params[5];
      pz += 0.5 * (duz + dlz) - push * params[6];
    }
  }
  if (blend > 0 && hiddenKind !== 1) {
    const ai = u[o + 24] * 3,
      bi = u[o + 25] * 3,
      ci = u[o + 26] * 3;
    const ax = head[ai],
      ay = head[ai + 1],
      az = head[ai + 2];
    const e1x = head[bi] - ax,
      e1y = head[bi + 1] - ay,
      e1z = head[bi + 2] - az;
    const e2x = head[ci] - ax,
      e2y = head[ci + 1] - ay,
      e2z = head[ci + 2] - az;
    const nx = e1y * e2z - e1z * e2y,
      ny = e1z * e2x - e1x * e2z,
      nz = e1x * e2y - e1y * e2x;
    const area = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (area > rules.minTriangleArea) {
      const n0 = nx / area,
        n1 = ny / area,
        n2 = nz / area;
      // f = [e1 e2 n] (columns) times inv, whose rows are the record's inv0, inv1, inv2
      const i00 = f[o + 28],
        i01 = f[o + 29],
        i02 = f[o + 30];
      const i10 = f[o + 32],
        i11 = f[o + 33],
        i12 = f[o + 34];
      const i20 = f[o + 36],
        i21 = f[o + 37],
        i22 = f[o + 38];
      const f00 = e1x * i00 + e2x * i10 + n0 * i20,
        f01 = e1x * i01 + e2x * i11 + n0 * i21,
        f02 = e1x * i02 + e2x * i12 + n0 * i22;
      const f10 = e1y * i00 + e2y * i10 + n1 * i20,
        f11 = e1y * i01 + e2y * i11 + n1 * i21,
        f12 = e1y * i02 + e2y * i12 + n1 * i22;
      const f20 = e1z * i00 + e2z * i10 + n2 * i20,
        f21 = e1z * i01 + e2z * i11 + n2 * i21,
        f22 = e1z * i02 + e2z * i12 + n2 * i22;
      const dx = px - f[o + 40],
        dy = py - f[o + 41],
        dz = pz - f[o + 42];
      px += blend * (ax + f00 * dx + f01 * dy + f02 * dz - px);
      py += blend * (ay + f10 * dx + f11 * dy + f12 * dz - py);
      pz += blend * (az + f20 * dx + f21 * dy + f22 * dz - pz);
      // the turn from f's columns orthonormalised, the stretch from their lengths, capped
      const s0 = Math.sqrt(f00 * f00 + f10 * f10 + f20 * f20);
      const r0x = f00 / Math.max(s0, 1e-9),
        r0y = f10 / Math.max(s0, 1e-9),
        r0z = f20 / Math.max(s0, 1e-9);
      const d1 = f01 * r0x + f11 * r0y + f21 * r0z;
      const u1x = f01 - d1 * r0x,
        u1y = f11 - d1 * r0y,
        u1z = f21 - d1 * r0z;
      const s1 = Math.sqrt(u1x * u1x + u1y * u1y + u1z * u1z);
      const r1x = u1x / Math.max(s1, 1e-9),
        r1y = u1y / Math.max(s1, 1e-9),
        r1z = u1z / Math.max(s1, 1e-9);
      const r2x = r0y * r1z - r0z * r1y,
        r2y = r0z * r1x - r0x * r1z,
        r2z = r0x * r1y - r0y * r1x;
      const s2 = Math.abs(f02 * r2x + f12 * r2y + f22 * r2z);
      const c0 = Math.min(rules.stretchMax, Math.max(rules.stretchMin, s0));
      const c1 = Math.min(rules.stretchMax, Math.max(rules.stretchMin, s1));
      const c2 = Math.min(rules.stretchMax, Math.max(rules.stretchMin, s2));
      // fShape's columns are r0 c0, r1 c1, r2 c2; j = I (1 - blend) + fShape blend
      const k = 1 - blend;
      j00 = k + blend * r0x * c0;
      j10 = blend * r0y * c0;
      j20 = blend * r0z * c0;
      j01 = blend * r1x * c1;
      j11 = k + blend * r1y * c1;
      j21 = blend * r1z * c1;
      j02 = blend * r2x * c2;
      j12 = blend * r2y * c2;
      j22 = k + blend * r2z * c2;
    }
  }
  // the four bones' matrices blended, column-major 16 a joint
  let m0 = 0,
    m1 = 0,
    m2 = 0,
    m4 = 0,
    m5 = 0,
    m6 = 0,
    m8 = 0,
    m9 = 0,
    m10 = 0,
    m12 = 0,
    m13 = 0,
    m14 = 0;
  for (let k = 0; k < 4; k++) {
    const w = f[o + 20 + k];
    const b = u[o + 16 + k] * 16;
    m0 += w * bones[b];
    m1 += w * bones[b + 1];
    m2 += w * bones[b + 2];
    m4 += w * bones[b + 4];
    m5 += w * bones[b + 5];
    m6 += w * bones[b + 6];
    m8 += w * bones[b + 8];
    m9 += w * bones[b + 9];
    m10 += w * bones[b + 10];
    m12 += w * bones[b + 12];
    m13 += w * bones[b + 13];
    m14 += w * bones[b + 14];
  }
  out[at] = m0 * px + m4 * py + m8 * pz + m12;
  out[at + 1] = m1 * px + m5 * py + m9 * pz + m13;
  out[at + 2] = m2 * px + m6 * py + m10 * pz + m14;
  if (!full) return;
  // j = skin3x3 j (row-major: skin rows are (m0 m4 m8), (m1 m5 m9), (m2 m6 m10))
  const a00 = m0 * j00 + m4 * j10 + m8 * j20,
    a01 = m0 * j01 + m4 * j11 + m8 * j21,
    a02 = m0 * j02 + m4 * j12 + m8 * j22;
  const a10 = m1 * j00 + m5 * j10 + m9 * j20,
    a11 = m1 * j01 + m5 * j11 + m9 * j21,
    a12 = m1 * j02 + m5 * j12 + m9 * j22;
  const a20 = m2 * j00 + m6 * j10 + m10 * j20,
    a21 = m2 * j01 + m6 * j11 + m10 * j21,
    a22 = m2 * j02 + m6 * j12 + m10 * j22;
  // the rest covariance, or a band point's own capped shape
  let c00 = f[o + 4],
    c01 = f[o + 5],
    c02 = f[o + 6],
    c11 = f[o + 7],
    c12 = f[o + 8],
    c22 = f[o + 9];
  const bandAt = u[o + 43];
  if (band > 0 && bandAt > 0) {
    const q = (bandAt - 1) * 8;
    const qw = bandShapes[q],
      qx = bandShapes[q + 1],
      qy = bandShapes[q + 2],
      qz = bandShapes[q + 3];
    const sx = bandShapes[q + 4] + band * (Math.min(bandShapes[q + 4], rules.bandCapM) - bandShapes[q + 4]);
    const sy = bandShapes[q + 5] + band * (Math.min(bandShapes[q + 5], rules.bandCapM) - bandShapes[q + 5]);
    const sz = bandShapes[q + 6] + band * (Math.min(bandShapes[q + 6], rules.bandCapM) - bandShapes[q + 6]);
    const r00 = 1 - 2 * (qy * qy + qz * qz),
      r01 = 2 * (qx * qy - qz * qw),
      r02 = 2 * (qx * qz + qy * qw);
    const r10 = 2 * (qx * qy + qz * qw),
      r11 = 1 - 2 * (qx * qx + qz * qz),
      r12 = 2 * (qy * qz - qx * qw);
    const r20 = 2 * (qx * qz - qy * qw),
      r21 = 2 * (qy * qz + qx * qw),
      r22 = 1 - 2 * (qx * qx + qy * qy);
    const vx = sx * sx,
      vy = sy * sy,
      vz = sz * sz;
    c00 = r00 * r00 * vx + r01 * r01 * vy + r02 * r02 * vz;
    c01 = r00 * r10 * vx + r01 * r11 * vy + r02 * r12 * vz;
    c02 = r00 * r20 * vx + r01 * r21 * vy + r02 * r22 * vz;
    c11 = r10 * r10 * vx + r11 * r11 * vy + r12 * r12 * vz;
    c12 = r10 * r20 * vx + r11 * r21 * vy + r12 * r22 * vz;
    c22 = r20 * r20 * vx + r21 * r21 * vy + r22 * r22 * vz;
  }
  // c = j C j^t
  const t00 = a00 * c00 + a01 * c01 + a02 * c02,
    t01 = a00 * c01 + a01 * c11 + a02 * c12,
    t02 = a00 * c02 + a01 * c12 + a02 * c22;
  const t10 = a10 * c00 + a11 * c01 + a12 * c02,
    t11 = a10 * c01 + a11 * c11 + a12 * c12,
    t12 = a10 * c02 + a11 * c12 + a12 * c22;
  const t20 = a20 * c00 + a21 * c01 + a22 * c02,
    t21 = a20 * c01 + a21 * c11 + a22 * c12,
    t22 = a20 * c02 + a21 * c12 + a22 * c22;
  out[at + 3] = t00 * a00 + t01 * a01 + t02 * a02;
  out[at + 4] = t00 * a10 + t01 * a11 + t02 * a12;
  out[at + 5] = t00 * a20 + t01 * a21 + t02 * a22;
  out[at + 6] = t10 * a10 + t11 * a11 + t12 * a12;
  out[at + 7] = t10 * a20 + t11 * a21 + t12 * a22;
  out[at + 8] = t20 * a20 + t21 * a21 + t22 * a22;
  // the opacity: a pose correction's fade by its slot's weight, a new point shown by it, the hidden fade
  const slot = Math.min(3, Math.max(0, Math.floor(f[o + 10])));
  const w = params[8 + slot];
  const opacity = f[o + 15];
  out[at + 9] = (f[o + 11] > 0.5 ? opacity * w : opacity * (1 + w * (f[o + 3] - 1))) * (1 - hide);
  out[at + 10] = a00;
  out[at + 11] = a01;
  out[at + 12] = a02;
  out[at + 13] = a10;
  out[at + 14] = a11;
  out[at + 15] = a12;
  out[at + 16] = a20;
  out[at + 17] = a21;
  out[at + 18] = a22;
}

/**
 * One point's colour with its view-dependent part, on the CPU, as the compute pass evaluates
 * it: the harmonics read in the point's own rest frame (J orthonormalised), the result clamped
 * to 0..1, as stored (before any colour-space decode).
 *
 * @param f The records.
 * @param o The point's first lane.
 * @param harmonics The point's harmonics, `shCount` floats a point, channel-planar (all red, all green, all blue).
 * @param h The point's first harmonic.
 * @param shCount Harmonics a point (0, 9, 24 or 45).
 * @param skinned What `skinPoint` wrote for the point with `full` (the centre at `at`, J at `at + 10`).
 * @param at Where it wrote.
 * @param camera The camera in the character's space, xyz.
 * @param out Where to write r g b.
 * @param to The first float to write.
 * @returns Nothing; `out` is written.
 */
export function skinColor(
  f: Float32Array,
  o: number,
  harmonics: ArrayLike<number>,
  h: number,
  shCount: number,
  skinned: Float32Array,
  at: number,
  camera: ArrayLike<number>,
  out: Float32Array,
  to: number,
): void {
  let r = f[o + 12],
    g = f[o + 13],
    b = f[o + 14];
  const perChannel = Math.floor(shCount / 3);
  if (perChannel > 0) {
    // J's columns orthonormalised: rx = normalize(j[0]), rz = normalize(cross(rx, j[1])), ry = cross(rz, rx)
    const j0x = skinned[at + 10],
      j0y = skinned[at + 13],
      j0z = skinned[at + 16];
    const j1x = skinned[at + 11],
      j1y = skinned[at + 14],
      j1z = skinned[at + 17];
    const l0 = Math.sqrt(j0x * j0x + j0y * j0y + j0z * j0z) || 1;
    const rx0 = j0x / l0,
      rx1 = j0y / l0,
      rx2 = j0z / l0;
    let cz0 = rx1 * j1z - rx2 * j1y,
      cz1 = rx2 * j1x - rx0 * j1z,
      cz2 = rx0 * j1y - rx1 * j1x;
    const lz = Math.sqrt(cz0 * cz0 + cz1 * cz1 + cz2 * cz2) || 1;
    cz0 /= lz;
    cz1 /= lz;
    cz2 /= lz;
    const ry0 = cz1 * rx2 - cz2 * rx1,
      ry1 = cz2 * rx0 - cz0 * rx2,
      ry2 = cz0 * rx1 - cz1 * rx0;
    const vx = skinned[at] - camera[0],
      vy = skinned[at + 1] - camera[1],
      vz = skinned[at + 2] - camera[2];
    // transpose([rx ry rz]) v: the direction in the rest frame
    let dx = rx0 * vx + rx1 * vy + rx2 * vz,
      dy = ry0 * vx + ry1 * vy + ry2 * vz,
      dz = cz0 * vx + cz1 * vy + cz2 * vz;
    const ld = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    dx /= ld;
    dy /= ld;
    dz /= ld;
    for (let k = 0; k < Math.min(15, perChannel); k++) {
      const basis = shBasis(k, dx, dy, dz);
      r += basis * harmonics[h + k];
      g += basis * harmonics[h + perChannel + k];
      b += basis * harmonics[h + 2 * perChannel + k];
    }
  }
  out[to] = Math.min(1, Math.max(0, r));
  out[to + 1] = Math.min(1, Math.max(0, g));
  out[to + 2] = Math.min(1, Math.max(0, b));
}

/**
 * The depth range of the POSED points in a view: the nearest and farthest depth over every centre, measured exactly
 * where the sort measures it, so the bins always span the points as they are this frame. A sphere around the
 * splat object at rest cannot do this: a charging creature's posed body lies outside its rest sphere, every depth
 * then falls outside the range and the order collapses to one bin (the file order, a see-through jumble: Kael on
 * the Quest 3). An eye inside the points (an arm's bounding sphere through the eyes) still sorts:
 * the near end is clamped to a small positive depth, and the points behind the eye share the nearest bin.
 *
 * @param centers xyz a point, the splat's own space.
 * @param count Points.
 * @param view The splat-to-view matrix, 16 column-major floats.
 * @param out Where the range goes (near, far), reused.
 * @returns `out`, with `far > near` always.
 */
export function depthRange(
  centers: Float32Array,
  count: number,
  view: ArrayLike<number>,
  out: { near: number; far: number } = { near: 0, far: 1 },
): { near: number; far: number } {
  const v2 = view[2],
    v6 = view[6],
    v10 = view[10],
    v14 = view[14];
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const depth = -(v2 * centers[i3] + v6 * centers[i3 + 1] + v10 * centers[i3 + 2] + v14);
    if (depth < lo) lo = depth;
    if (depth > hi) hi = depth;
  }
  if (!(lo <= hi)) {
    lo = 0;
    hi = 1;
  }
  out.near = Math.max(lo, 0.001);
  out.far = Math.max(out.near + 0.0001, hi);
  return out;
}

/**
 * The draw order from posed centres: the fork's counting sort on the CPU (`_sortCPU`), depth
 * binned over `[near, far]` into `bins`, the far bin first, a permutation of `[0, count)`.
 * Self-contained, for the worker.
 *
 * @param centers xyz a point, the splat's own space.
 * @param count Points.
 * @param view The splat-to-view matrix, 16 column-major floats (`camera.matrixWorldInverse * splat.matrixWorld`).
 * @param near The depth range's near, metres.
 * @param far Its far.
 * @param bins Depth bins.
 * @param order Where the permutation goes, `count` entries (the capacity's extra slots, if any, are left as they are).
 * @param scratch Work space: `count` u32 for the bins, then `bins + 1` u32 twice for counts and offsets (the extra
 *   bin holds the points a share leaves out; a scratch of the older size, `count + 2 * bins`, sorts every point).
 * @param share The share of points kept, 0 to 1 (a test lever: a quarter, a sixteenth): a fixed, evenly spread
 *   subset by each point's own index, so the picture thins rather than loses a limb; the rest go after the kept
 *   ones in `order`, where a draw count of the kept number leaves them undrawn. Default 1, every point.
 * @param keep One byte a point, 0 for a point a live bone mask leaves out: it goes after the kept ones too (the
 *   draw count stops before it), with no new set and no new upload. Null: every point.
 * @returns How many points were kept at the front of `order` (`count` at share 1 with no mask).
 */
export function sortByDepth(
  centers: Float32Array,
  count: number,
  view: ArrayLike<number>,
  near: number,
  far: number,
  bins: number,
  order: Uint32Array,
  scratch: Uint32Array,
  share = 1,
  keep: Uint8Array | null = null,
): number {
  const range = Math.max(far - near, 0.0001);
  const scale = (bins - 1) / range;
  const v2 = view[2],
    v6 = view[6],
    v10 = view[10],
    v14 = view[14];
  const tailing = scratch.length >= count + 2 * (bins + 1);
  const thinning = share < 1 && tailing;
  const masking = keep !== null && tailing;
  const slots = thinning || masking ? bins + 1 : bins;
  const counts = scratch.subarray(count, count + slots);
  const offsets = scratch.subarray(count + slots, count + 2 * slots);
  // The kept share out of 1024, against a spread of each index (Knuth's multiplicative hash).
  const keepBelow = Math.max(0, Math.min(1024, Math.round(share * 1024)));
  counts.fill(0);
  let kept = 0;
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const depth = -(v2 * centers[i3] + v6 * centers[i3 + 1] + v10 * centers[i3 + 2] + v14);
    const depthBin = Math.min(bins - 1, Math.max(0, Math.floor((depth - near) * scale)));
    let bin = bins - 1 - depthBin;
    if ((masking && keep[i] === 0) || (thinning && (Math.imul(i, 2654435761) >>> 22) >= keepBelow)) bin = bins;
    else kept++;
    scratch[i] = bin;
    counts[bin]++;
  }
  let sum = 0;
  for (let b = 0; b < slots; b++) {
    offsets[b] = sum;
    sum += counts[b];
  }
  for (let i = 0; i < count; i++) order[offsets[scratch[i]]++] = i;
  return kept;
}

/**
 * How far each joint's points reach from it at rest, metres: the largest distance from the
 * joint's place to a point it carries at least a quarter of. A joint's turn moves its points
 * by about the turn (as a matrix entry, near the sine) times its reach, which is what a
 * re-sort cares about: a finger turning 5 degrees moves nothing the sort can see, the hips
 * turning 1 degree move the feet a centimetre.
 *
 * @param f The records, 44 floats a point.
 * @param u The same as u32 (the joint lanes).
 * @param count Points.
 * @param places The joints' places at rest, xyz a joint (the character's space).
 * @param joints How many joints.
 * @returns One reach a joint.
 */
export function jointReach(
  f: Float32Array,
  u: Uint32Array,
  count: number,
  places: ArrayLike<number>,
  joints: number,
): Float32Array {
  const reach = new Float32Array(joints);
  for (let i = 0; i < count; i++) {
    const o = i * 44;
    for (let k = 0; k < 4; k++) {
      if (f[o + 20 + k] < 0.25) continue;
      const j = u[o + 16 + k];
      if (j >= joints) continue;
      const dx = f[o] - places[j * 3],
        dy = f[o + 1] - places[j * 3 + 1],
        dz = f[o + 2] - places[j * 3 + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > reach[j]) reach[j] = d;
    }
  }
  return reach;
}

/**
 * Whether the pose moved past the gate since the last order (the studio's rule, made about
 * points and about the order): a joint's turn (the largest change of its skin matrix's 3 x 3
 * entries) times its reach, or a joint's place moved RELATIVE to the whole body's move (the
 * mean of the joints' moves: a body that only sways or walks keeps its draw order, its points
 * all move alike), further than `gate.positionM`; a turn past `gate.rotation` counts on its own.
 *
 * @param bones The skin matrices now, 16 a joint.
 * @param sorted The ones the order was made for.
 * @param places The joints' places now, xyz a joint.
 * @param sortedPlaces The ones the order was made for.
 * @param reach Each joint's reach (`jointReach`).
 * @param joints How many joints to compare.
 * @param gate The gate.
 * @returns True when a new order is due for the pose.
 */
export function poseMovedPastGate(
  bones: Float32Array,
  sorted: Float32Array,
  places: Float32Array,
  sortedPlaces: Float32Array,
  reach: ArrayLike<number>,
  joints: number,
  gate: SkinRules['sortGate'],
): boolean {
  if (joints === 0) return false;
  let mx = 0,
    my = 0,
    mz = 0;
  for (let j = 0; j < joints; j++) {
    mx += places[j * 3] - sortedPlaces[j * 3];
    my += places[j * 3 + 1] - sortedPlaces[j * 3 + 1];
    mz += places[j * 3 + 2] - sortedPlaces[j * 3 + 2];
  }
  mx /= joints;
  my /= joints;
  mz /= joints;
  for (let j = 0; j < joints; j++) {
    const b = j * 16;
    let turn = 0;
    for (let k = 0; k < 11; k++) {
      if (k === 3 || k === 7) continue;
      const d = Math.abs(bones[b + k] - sorted[b + k]);
      if (d > turn) turn = d;
    }
    if (turn > gate.rotation || turn * reach[j] > gate.positionM) return true;
    const dx = places[j * 3] - sortedPlaces[j * 3] - mx,
      dy = places[j * 3 + 1] - sortedPlaces[j * 3 + 1] - my,
      dz = places[j * 3 + 2] - sortedPlaces[j * 3 + 2] - mz;
    if (dx * dx + dy * dy + dz * dz > gate.positionM * gate.positionM) return true;
  }
  return false;
}
