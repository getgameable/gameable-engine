/**
 * A bone mask: draw only the points bound mainly to a set of bones (a first-person game shows the hero's arms and
 * hands at the heaviest level and nothing else of the body), decided once at load as a compacted set, so the
 * points left out cost nothing: never uploaded, never sorted, never fetched.
 *
 * Each point carries four joints and four weights (`skinRules.ts` REC.joints / REC.weights). A joint's mask weight
 * is 1 (kept), 0 (left out) or a fraction (the soft edge: a shoulder, a waist); a point's share is the sum of its
 * weights times its joints' mask weights. A point under `keepBelow` goes; a kept point's opacity is scaled by a
 * smooth ramp from `keepBelow` to `fullAbove`, so the cut fades out where the arm meets the body instead of
 * ending in a wall of points.
 *
 * The presets name the joints by pattern, for both rig families the engine reads: the older `aosrig_v0`
 * (`l_uparm`, `r_lowarm`, `l_wrist`, `l_index1`, `l_clavicle`, `c_spine2`, `c_head`) and the standard rig
 * (`LeftArm`, `RightForeArm`, `LeftHand`, `LeftHandIndex1`, `LeftShoulder`, `Spine2`, `Head`).
 */
import { RECORD_FLOATS, REC } from './skinRules.js';

/** The presets, and a list of joint names (full weight) for a page's own choice. */
export type BoneMaskChoice = 'all' | 'arms and hands' | 'upper body' | readonly string[];

/** The soft edge's numbers. */
export interface BoneMaskEdge {
  /** A point whose share is under this is left out. Default 0.15. */
  readonly keepBelow: number;
  /** A point whose share is at or over this keeps its whole opacity; between, a smooth ramp. Default 0.6. */
  readonly fullAbove: number;
}

export const BONE_MASK_EDGE: BoneMaskEdge = { keepBelow: 0.15, fullAbove: 0.6 };

/**
 * The arms preset's edge: hard, no ramp. From the hero's own head the shoulder is 15 to 25 cm from the eyes, where a
 * half-transparent band reads as smoke and costs fill for nothing (seen in first-person shots): a point
 * is in or out.
 */
export const BONE_MASK_EDGE_HARD: BoneMaskEdge = { keepBelow: 0.5, fullAbove: 0.5 };

/**
 * The edge a choice uses: hard for the arms, soft for the upper body and a list.
 *
 * @param choice The preset or the list.
 * @returns The edge.
 */
export function boneMaskEdgeFor(choice: BoneMaskChoice): BoneMaskEdge {
  return choice === 'arms and hands' ? BONE_MASK_EDGE_HARD : BONE_MASK_EDGE;
}

/**
 * A cut along a bone: the points of `members` whose place along the segment from `from` to `to` (0 at `from`, 1 at
 * `to`) is under `cutAt` are left out. The arms preset cuts each upper arm at its mid-length.
 */
export interface BoneSegmentCut {
  /** The joint the segment starts at (the shoulder joint of the upper arm). */
  readonly from: number;
  /** The joint it ends at (the elbow). */
  readonly to: number;
  /** The joints whose points the cut applies to (the upper arm, its twists, the clavicle). */
  readonly members: ReadonlySet<number>;
  /** Where along the segment the cut falls, 0 to 1. */
  readonly cutAt: number;
}

const UPPER_ARM_LEFT = /^(l_uparm|LeftArm)$/i;
const UPPER_ARM_RIGHT = /^(r_uparm|RightArm)$/i;
const FOREARM_LEFT = /^(l_lowarm|LeftForeArm)$/i;
const FOREARM_RIGHT = /^(r_lowarm|RightForeArm)$/i;
const UPPER_ARM_CHAIN_LEFT = /^(l_uparm|l_clavicle|LeftArm|LeftShoulder)/i;
const UPPER_ARM_CHAIN_RIGHT = /^(r_uparm|r_clavicle|RightArm|RightShoulder)/i;

/**
 * The arms preset's cuts: each upper arm at its mid-length, applied to the upper arm's points, its twists' and the
 * clavicle's. Empty when the rig has no such joints.
 *
 * @param jointNames The rig's joint names.
 * @param cutAt Where along the upper arm, 0 at the shoulder joint, 1 at the elbow. Default 0.5.
 * @returns The cuts, one a side that has both joints.
 */
export function upperArmCuts(jointNames: readonly string[], cutAt = 0.5): BoneSegmentCut[] {
  const out: BoneSegmentCut[] = [];
  const sides: [RegExp, RegExp, RegExp][] = [
    [UPPER_ARM_LEFT, FOREARM_LEFT, UPPER_ARM_CHAIN_LEFT],
    [UPPER_ARM_RIGHT, FOREARM_RIGHT, UPPER_ARM_CHAIN_RIGHT],
  ];
  for (const [upper, fore, chain] of sides) {
    const from = jointNames.findIndex((n) => upper.test(n));
    const to = jointNames.findIndex((n) => fore.test(n));
    if (from < 0 || to < 0) continue;
    const members = new Set<number>();
    jointNames.forEach((n, j) => {
      if (chain.test(n)) members.add(j);
    });
    out.push({ from, to, members, cutAt });
  }
  return out;
}

/**
 * The joint a point is bound to most.
 *
 * @param f The records as floats.
 * @param u The same as u32.
 * @param o The point's first lane.
 * @returns The joint's index.
 */
function dominantJoint(f: Float32Array, u: Uint32Array, o: number): number {
  let best = u[o + REC.joints];
  let most = -1;
  for (let k = 0; k < 4; k++) {
    const w = f[o + REC.weights + k];
    if (w > most) {
      most = w;
      best = u[o + REC.joints + k];
    }
  }
  return best;
}

/**
 * Whether a segment cut leaves a point out: the point is bound mostly to one of the cut's members and its rest
 * centre projects onto the segment before `cutAt`.
 *
 * @param f The records as floats.
 * @param u The same as u32.
 * @param o The point's first lane.
 * @param cuts The cuts.
 * @param places The joints' rest places, xyz a joint (the character's space).
 * @returns True when a cut leaves the point out.
 */
export function cutLeavesOut(
  f: Float32Array,
  u: Uint32Array,
  o: number,
  cuts: readonly BoneSegmentCut[],
  places: Float32Array,
): boolean {
  if (cuts.length === 0) return false;
  const j = dominantJoint(f, u, o);
  for (const cut of cuts) {
    if (!cut.members.has(j)) continue;
    const ax = places[cut.from * 3];
    const ay = places[cut.from * 3 + 1];
    const az = places[cut.from * 3 + 2];
    const bx = places[cut.to * 3] - ax;
    const by = places[cut.to * 3 + 1] - ay;
    const bz = places[cut.to * 3 + 2] - az;
    const len2 = bx * bx + by * by + bz * bz;
    if (len2 <= 0) continue;
    const t = ((f[o] - ax) * bx + (f[o + 1] - ay) * by + (f[o + 2] - az) * bz) / len2;
    if (t < cut.cutAt) return true;
  }
  return false;
}

let maskDefault: BoneMaskChoice = 'all';

/**
 * The mask every character made from now on starts with (a page sets it before its characters load; the WebGL
 * skin's own `boneMask` option overrides it per character).
 *
 * @param choice The preset or the list.
 * @returns The choice in force.
 * @example
 * ```ts
 * setBoneMaskDefault('arms and hands');
 * ```
 */
export function setBoneMaskDefault(choice: BoneMaskChoice): BoneMaskChoice {
  maskDefault = choice;
  return maskDefault;
}

/**
 * The mask in force for new characters.
 *
 * @returns The choice.
 */
export function boneMaskDefault(): BoneMaskChoice {
  return maskDefault;
}

/**
 * A mask's name for a log or a card.
 *
 * @param choice The preset or the list.
 * @returns The preset's name, or the list's length.
 */
export function boneMaskName(choice: BoneMaskChoice): string {
  return typeof choice === 'string' ? choice : `${String(choice.length)} joints`;
}

const ARM = /arm|wrist|hand|thumb|index|middle|ring|pinky/i;
const SHOULDER = /shoulder|clavicle/i;
const TRUNK_AND_HEAD = /spine|chest|neck|head|jaw|eye/i;
const WAIST = /hips|pelvis/i;

/**
 * A joint's mask weight under a choice.
 *
 * @param name The joint's name.
 * @param choice The preset or the list.
 * @returns 1 kept, 0 left out, a fraction at a soft edge.
 */
export function boneMaskWeight(name: string, choice: BoneMaskChoice): number {
  if (choice === 'all') return 1;
  if (Array.isArray(choice)) return (choice as readonly string[]).includes(name) ? 1 : 0;
  if (choice === 'arms and hands') {
    // the clavicle is out: from the hero's own eyes a half-weight band there read as smoke
    return ARM.test(name) && !SHOULDER.test(name) ? 1 : 0;
  }
  // upper body: the arms, the shoulders, the trunk and the head whole; the waist half
  if ((ARM.test(name) && !SHOULDER.test(name)) || SHOULDER.test(name) || TRUNK_AND_HEAD.test(name))
    return 1;
  if (WAIST.test(name)) return 0.5;
  return 0;
}

/**
 * The mask weights for every joint of a rig.
 *
 * @param jointNames The rig's joint names, in the skin's joint order.
 * @param choice The preset or the list.
 * @returns One weight a joint.
 */
export function boneMaskWeights(
  jointNames: readonly string[],
  choice: BoneMaskChoice,
): Float32Array {
  const out = new Float32Array(jointNames.length);
  for (let j = 0; j < jointNames.length; j++) out[j] = boneMaskWeight(jointNames[j], choice);
  return out;
}

/**
 * A point's share of the mask: its four weights times its joints' mask weights.
 *
 * @param f The records as floats.
 * @param u The same as u32 (the joint lanes).
 * @param o The point's first lane.
 * @param weights One mask weight a joint.
 * @returns 0 to about 1.
 */
export function pointShare(
  f: Float32Array,
  u: Uint32Array,
  o: number,
  weights: Float32Array,
): number {
  let share = 0;
  for (let k = 0; k < 4; k++) {
    const j = u[o + REC.joints + k];
    const w = f[o + REC.weights + k];
    if (w > 0 && j < weights.length) share += w * weights[j];
  }
  return share;
}

/**
 * The mask applied in place as opacity alone (the WebGPU path, whose records go up in chunks before the count is
 * known): a point under `keepBelow` gets opacity 0 (the compute pass writes colour 0 and the sink's draw skips it),
 * a point at the soft edge its ramp. Nothing compacted: the points still cost their slots and their compute, which
 * the WebGPU machines can afford; the WebGL skin compacts.
 *
 * @param records The packed records of a chunk.
 * @param count Points in the chunk.
 * @param weights One mask weight a joint.
 * @param edge The soft edge's numbers.
 * @returns How many points keep any opacity.
 */
export function maskOpacityInPlace(
  records: Float32Array,
  count: number,
  weights: Float32Array,
  edge: BoneMaskEdge = BONE_MASK_EDGE,
): number {
  const u = new Uint32Array(records.buffer, records.byteOffset, count * RECORD_FLOATS);
  const span = Math.max(1e-6, edge.fullAbove - edge.keepBelow);
  let kept = 0;
  for (let i = 0; i < count; i++) {
    const o = i * RECORD_FLOATS;
    const s = pointShare(records, u, o, weights);
    if (s < edge.keepBelow) {
      records[o + REC.color + 3] = 0;
      continue;
    }
    const t =
      edge.fullAbove <= edge.keepBelow ? 1 : Math.min(1, Math.max(0, (s - edge.keepBelow) / span));
    records[o + REC.color + 3] *= t * t * (3 - 2 * t);
    kept++;
  }
  return kept;
}

/** A live mask: one opacity weight and one keep byte a point, over the whole set. */
export interface LiveMask {
  /** The opacity factor a point, 0 for a point left out, the soft edge's ramp between. */
  readonly weights: Float32Array;
  /** 1 for a point with any opacity, 0 for one left out (the order puts those after the kept ones). */
  readonly keep: Uint8Array;
  /** How many points keep any opacity. */
  readonly kept: number;
}

/**
 * The mask as weights over the whole set, nothing compacted: a runtime keeps every point and switches masks by
 * updating these (a texture of one float a point and the order's keep array), so the arms and the whole body are
 * one runtime and a swap between them costs no load, no new set and no new upload of the records (with a
 * fresh runtime at every mask swap, each swap stalled 120 to 650 ms).
 *
 * @param records The packed records, `RECORD_FLOATS` a point.
 * @param count Points.
 * @param weights One mask weight a joint (`boneMaskWeights`).
 * @param edge The soft edge's numbers.
 * @param cuts The segment cuts (the arms preset's upper-arm cut).
 * @param places The joints' rest places, for the cuts.
 * @returns The weights, the keep bytes and the kept count.
 */
export function liveMaskWeights(
  records: Float32Array,
  count: number,
  weights: Float32Array,
  edge: BoneMaskEdge = BONE_MASK_EDGE,
  cuts: readonly BoneSegmentCut[] = [],
  places: Float32Array = new Float32Array(0),
): LiveMask {
  const u = new Uint32Array(records.buffer, records.byteOffset, count * RECORD_FLOATS);
  const out = new Float32Array(count);
  const keep = new Uint8Array(count);
  const cutting = cuts.length > 0 && places.length > 0;
  const span = Math.max(1e-6, edge.fullAbove - edge.keepBelow);
  let kept = 0;
  for (let i = 0; i < count; i++) {
    const o = i * RECORD_FLOATS;
    let s = pointShare(records, u, o, weights);
    if (cutting && s >= edge.keepBelow && cutLeavesOut(records, u, o, cuts, places)) s = 0;
    if (s < edge.keepBelow) continue;
    const t =
      edge.fullAbove <= edge.keepBelow ? 1 : Math.min(1, Math.max(0, (s - edge.keepBelow) / span));
    out[i] = t * t * (3 - 2 * t);
    keep[i] = 1;
    kept++;
  }
  return { weights: out, keep, kept };
}

/** What the compaction returns. */
export interface CompactedRecords {
  readonly records: Float32Array;
  readonly harmonics: Float32Array;
  readonly count: number;
  /** The kept points' indices in the original set (for a test or a measure). */
  readonly kept: Uint32Array;
}

/**
 * Keep the points the mask keeps, their opacity scaled at the soft edge, in a new compact set.
 *
 * @param records The packed records, `RECORD_FLOATS` a point (the whole-number lanes as u32 bits).
 * @param harmonics `shCount` floats a point (any length when `shCount` is 0).
 * @param shCount Harmonics a point.
 * @param count Points.
 * @param weights One mask weight a joint (`boneMaskWeights`).
 * @param edge The soft edge's numbers.
 * @returns The compacted set (the inputs themselves when every point is kept whole).
 * @example
 * ```ts
 * const weights = boneMaskWeights(d.jointNames, 'arms and hands');
 * const { records, harmonics, count } = compactByBoneMask(all, sh, 45, n, weights);
 * ```
 */
export function compactByBoneMask(
  records: Float32Array,
  harmonics: Float32Array,
  shCount: number,
  count: number,
  weights: Float32Array,
  edge: BoneMaskEdge = BONE_MASK_EDGE,
  cuts: readonly BoneSegmentCut[] = [],
  places: Float32Array = new Float32Array(0),
): CompactedRecords {
  const u = new Uint32Array(records.buffer, records.byteOffset, count * RECORD_FLOATS);
  const shares = new Float32Array(count);
  let kept = 0;
  let whole = true;
  const cutting = cuts.length > 0 && places.length > 0;
  for (let i = 0; i < count; i++) {
    const o = i * RECORD_FLOATS;
    let s = pointShare(records, u, o, weights);
    if (cutting && s >= edge.keepBelow && cutLeavesOut(records, u, o, cuts, places)) s = 0;
    shares[i] = s;
    if (s >= edge.keepBelow) kept++;
    if (s < edge.fullAbove) whole = false;
  }
  if (whole)
    return { records, harmonics, count, kept: Uint32Array.from({ length: count }, (_, i) => i) };
  const out = new Float32Array(kept * RECORD_FLOATS);
  const outU = new Uint32Array(out.buffer);
  const outSh = new Float32Array(shCount > 0 ? kept * shCount : 0);
  const index = new Uint32Array(kept);
  const span = Math.max(1e-6, edge.fullAbove - edge.keepBelow);
  let at = 0;
  for (let i = 0; i < count; i++) {
    const s = shares[i];
    if (s < edge.keepBelow) continue;
    const o = i * RECORD_FLOATS;
    const q = at * RECORD_FLOATS;
    // the lanes as bits, so the whole-number lanes survive the copy
    outU.set(u.subarray(o, o + RECORD_FLOATS), q);
    const t =
      edge.fullAbove <= edge.keepBelow ? 1 : Math.min(1, Math.max(0, (s - edge.keepBelow) / span));
    const ramp = t * t * (3 - 2 * t);
    out[q + REC.color + 3] = records[o + REC.color + 3] * ramp;
    if (shCount > 0) outSh.set(harmonics.subarray(i * shCount, (i + 1) * shCount), at * shCount);
    index[at] = i;
    at++;
  }
  return { records: out, harmonics: outSh, count: kept, kept: index };
}
