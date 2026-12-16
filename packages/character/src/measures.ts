/**
 * A character's own measures: the eyes' height, the head's top, the crown of its points,
 * the hips, the feet and the stature, read once off the rig at rest and off its points.
 *
 * Every framing a game builds should come from these, not from a constant: Hollow Reign put
 * the head's top at the head joint plus 0.24 m for every hero and tuned the rest by hand.
 * Here the head's top is the skeleton's own `HeadEnd` joint (0.16 to 0.17 m above the head
 * joint on the four heroes) and the crown is the highest of the character's own points,
 * hair and hat included, so a framing that clears the crown clears it for a character with
 * a bun and for one with a shaved head alike.
 */
import { type Object3D, Quaternion, Vector3 } from 'three/webgpu';

import type { CharacterMeasures } from './characters';

/** The joints the measures read, by a rig's names. */
export interface MeasureJointNames {
  hips: string;
  head: string;
  /** The top of the head from the joints, when the rig has one. */
  headTop?: string;
  eyes?: readonly [string, string];
  feet: readonly [string, string];
}

/** SOMA's skeleton (`aosrig-v2`). */
export const SOMA_MEASURE_JOINTS: MeasureJointNames = Object.freeze({
  hips: 'Hips',
  head: 'Head',
  headTop: 'HeadEnd',
  eyes: ['LeftEye', 'RightEye'] as const,
  feet: ['LeftFoot', 'RightFoot'] as const,
});

/** The studio's eye point above the head joint, and the skull's top, for a rig without those joints. */
const EYES_ABOVE_HEAD = 0.07;
const TOP_ABOVE_HEAD = 0.17;

const scratchPos = new Vector3();
const scratchQ = new Quaternion();
const climbPos = new Vector3();

/**
 * A bone's position in the rig's own frame, from the local transforms (no world matrices
 * needed, so it reads right before the first render).
 *
 * @param bone The bone.
 * @param root The rig root the climb stops at.
 * @param out Written in place.
 * @returns `out`.
 */
export function rigSpacePosition(bone: Object3D, root: Object3D, out: Vector3): Vector3 {
  out.copy(bone.position);
  for (let node = bone.parent; node !== null && node !== root; node = node.parent) {
    out.applyQuaternion(scratchQ.copy(node.quaternion)).add(climbPos.copy(node.position));
  }
  return out;
}

/**
 * The heights the rig gives: the eyes, the head, its top, the hips and the feet.
 *
 * @param rig The rig root, its bones at rest.
 * @param names The joints, by this rig's names.
 * @returns The heights in the rig's frame, or null when the rig has no head.
 */
export function rigMeasures(
  rig: Object3D,
  names: MeasureJointNames,
): Pick<
  CharacterMeasures,
  'eyeY' | 'headY' | 'headTopY' | 'hipsY' | 'hipsX' | 'hipsZ' | 'feetY'
> | null {
  const at = (name: string | undefined): Vector3 | null => {
    if (name === undefined) return null;
    const bone = rig.getObjectByName(name);
    return bone === undefined ? null : rigSpacePosition(bone, rig, scratchPos);
  };
  const y = (name: string | undefined): number | null => at(name)?.y ?? null;
  const headY = y(names.head);
  if (headY === null) return null;
  const eyeL = names.eyes ? y(names.eyes[0]) : null;
  const eyeR = names.eyes ? y(names.eyes[1]) : null;
  const eyeY = eyeL !== null && eyeR !== null ? (eyeL + eyeR) / 2 : headY + EYES_ABOVE_HEAD;
  const headTopY = y(names.headTop) ?? headY + TOP_ABOVE_HEAD;
  const hips = at(names.hips);
  const hipsY = hips?.y ?? headY * 0.62;
  const hipsX = hips?.x ?? 0;
  const hipsZ = hips?.z ?? 0;
  const footL = y(names.feet[0]);
  const footR = y(names.feet[1]);
  const feetY = footL !== null && footR !== null ? (footL + footR) / 2 : (footL ?? footR ?? 0);
  return { eyeY, headY, headTopY, hipsY, hipsX, hipsZ, feetY };
}

/** Bins of 5 mm, up to 3 m tall and 3 m wide: the histograms the points' measures use. */
const BIN = 0.005;
const TALL = 3;
const WIDE = 3;
/** How many opaque points stand above the crown: floaters and stray points do not count. */
const CROWN_POINTS = 200;
const EDGE_POINTS = 200;
/** Points read between pauses in the sliced form: about 2 ms of the page's thread. */
const POINT_STEP = 65536;

/**
 * The crown and the width of a character's own points: the height below which all but the
 * top few hundred opaque points lie, and the span between the left and right edges the same
 * way. Read once, from the package's plain PLY (float32 little-endian, as the loader leaves
 * it).
 *
 * @param ply The PLY's bytes.
 * @param translate The PLY frame to the character frame (`plyToCharacter`'s translation).
 * @returns The crown's height and the width, metres, or null when the file is not read.
 */
export function pointMeasures(
  ply: Uint8Array,
  translate: readonly [number, number, number],
): PointMeasures | null {
  const steps = pointMeasureSteps(ply, translate);
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}

/** What {@link pointMeasures} reads: the crown's height, the width, and the opaque points counted. */
export interface PointMeasures {
  crownY: number;
  width: number;
  count: number;
}

/**
 * {@link pointMeasures}, the page given back between blocks of its points (`pause`, a frame budget): the same
 * reading, for a character built while another is on screen (in one go, about 25-30 ms of the page for
 * a 1.1-1.3 M-point character before it stood).
 *
 * @param ply The PLY's bytes.
 * @param translate The PLY frame to the character frame.
 * @param pause Awaited between blocks.
 * @returns As {@link pointMeasures}.
 */
export async function pointMeasuresSliced(
  ply: Uint8Array,
  translate: readonly [number, number, number],
  pause: () => Promise<void>,
): Promise<PointMeasures | null> {
  const steps = pointMeasureSteps(ply, translate);
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
    await pause();
  }
}

function* pointMeasureSteps(
  ply: Uint8Array,
  translate: readonly [number, number, number],
): Generator<void, PointMeasures | null> {
  const headText = new TextDecoder().decode(ply.subarray(0, Math.min(ply.length, 65536)));
  const endMatch = /end_header\r?\n/.exec(headText);
  if (!endMatch) return null;
  const end = endMatch.index + endMatch[0].length;
  const lines = headText.slice(0, end).split(/\r?\n/);
  const properties: string[] = [];
  let count = 0;
  for (const line of lines) {
    const element = /^element vertex (\d+)$/.exec(line);
    if (element) count = Number(element[1]);
    const property = /^property float (\w+)$/.exec(line);
    if (property) properties.push(property[1]);
  }
  const ix = properties.indexOf('x');
  const iy = properties.indexOf('y');
  const io = properties.indexOf('opacity');
  if (count === 0 || ix < 0 || iy < 0 || io < 0) return null;
  const stride = properties.length * 4;
  if (ply.length < end + count * stride) return null;
  const view = new DataView(ply.buffer, ply.byteOffset + end, count * stride);
  const heights = new Uint32Array(Math.ceil(TALL / BIN));
  const across = new Uint32Array(Math.ceil(WIDE / BIN));
  let opaque = 0;
  for (let i = 0; i < count; i++) {
    if (i > 0 && i % POINT_STEP === 0) yield;
    const o = i * stride;
    // The file's opacity is a logit: 0 is a half-opaque point.
    if (view.getFloat32(o + io * 4, true) <= 0) continue;
    const y = view.getFloat32(o + iy * 4, true) + translate[1];
    const x = view.getFloat32(o + ix * 4, true) + translate[0];
    const hy = Math.floor(y / BIN);
    const hx = Math.floor((x + WIDE / 2) / BIN);
    if (hy >= 0 && hy < heights.length) heights[hy] += 1;
    if (hx >= 0 && hx < across.length) across[hx] += 1;
    opaque += 1;
  }
  if (opaque === 0) return null;
  const fromTop = (h: Uint32Array, want: number): number => {
    let seen = 0;
    for (let b = h.length - 1; b >= 0; b--) {
      seen += h[b];
      if (seen >= want) return (b + 1) * BIN;
    }
    return 0;
  };
  const fromBottom = (h: Uint32Array, want: number): number => {
    let seen = 0;
    for (let b = 0; b < h.length; b++) {
      seen += h[b];
      if (seen >= want) return b * BIN;
    }
    return 0;
  };
  const crownY = fromTop(heights, CROWN_POINTS);
  const width = fromTop(across, EDGE_POINTS) - fromBottom(across, EDGE_POINTS);
  return { crownY, width, count: opaque };
}

/**
 * A character's measures from its rig and, when its bytes are still here, its points.
 *
 * @param rig The rig root, at rest.
 * @param names The joints, by this rig's names.
 * @param points The plain PLY and its translation, or undefined for a rig alone.
 * @param points.ply The PLY's bytes.
 * @param points.translate The PLY frame to the character frame.
 * @returns The measures, or null when the rig has no head.
 *
 * @example
 * ```ts
 * import { characterMeasures, SOMA_MEASURE_JOINTS } from 'gameable/host/characters';
 *
 * const m = characterMeasures(rig, SOMA_MEASURE_JOINTS);
 * console.log(m?.eyeY, m?.headTopY); // 1.6 1.7
 * ```
 */
export function characterMeasures(
  rig: Object3D,
  names: MeasureJointNames,
  points?: { ply: Uint8Array; translate: readonly [number, number, number] },
): CharacterMeasures | null {
  const heights = rigMeasures(rig, names);
  if (heights === null) return null;
  return measuresOf(heights, points ? pointMeasures(points.ply, points.translate) : null);
}

/**
 * {@link characterMeasures}, its points read in slices with the build's pause (pointMeasuresSliced): the same
 * measures.
 *
 * @param rig The rig root, at rest.
 * @param names The joints, by this rig's names.
 * @param points The plain PLY and its translation, or undefined for a rig alone.
 * @param points.ply The PLY's bytes.
 * @param points.translate The PLY frame to the character frame.
 * @param pause Awaited between blocks of the points.
 * @returns As {@link characterMeasures}.
 */
export async function characterMeasuresSliced(
  rig: Object3D,
  names: MeasureJointNames,
  points: { ply: Uint8Array; translate: readonly [number, number, number] } | undefined,
  pause: () => Promise<void>,
): Promise<CharacterMeasures | null> {
  const heights = rigMeasures(rig, names);
  if (heights === null) return null;
  return measuresOf(
    heights,
    points ? await pointMeasuresSliced(points.ply, points.translate, pause) : null,
  );
}

/** The measures from the rig's heights and, when they were read, the points' crown and width. */
function measuresOf(
  heights: NonNullable<ReturnType<typeof rigMeasures>>,
  read: PointMeasures | null,
): CharacterMeasures {
  const crownY = read !== null && read.crownY > heights.headTopY ? read.crownY : heights.headTopY;
  const width = read?.width ?? 0.6;
  return { ...heights, crownY, stature: crownY, width };
}
