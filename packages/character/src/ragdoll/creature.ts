/**
 * A creature's ragdoll plan: its parts made from its own skeleton's bone tree, not from a
 * person's sixteen. Every joint whose bone has a length becomes a capsule from the joint to the
 * child its chain carries on through (the spine for the root, the next joint down a leg, a neck,
 * a tail, a wing), hung from the nearest joint above it that has a part; the leaves (a sole, a
 * tail's tip, a jaw) ride their parent's part. The roles the creature block names (its legs, its
 * necks, its head, its tails, its wings) give each part its region, so the controller's rules
 * (the legs led while it stands, the trunk and the neck holding their tone longest, the blow's
 * words) hold for four legs as for two; a joint with no named role is a `limb`.
 *
 * The sizes come from the body: a part's thickness is how far its own points lie from its bone
 * (a low share of their distances: the skin, not the fur or the next part's points), or without
 * the points a share of its length (the trunk the width between its legs); its mass its volume at
 * a living body's density, the whole brought to between 1 and 3000 kg. Each joint turns within a
 * cone about its rest (the middle of its range): the spine, the necks and the tails a little, the
 * legs and the wings more. Nothing here is fitted to a species; it is the body a rig gives.
 */
import { Quaternion, Vector3, type Object3D } from 'three/webgpu';

import type { RagdollLimit } from '@gameable/physics-jolt';

import { restJoints, type PlanPart, type RagdollPlan, type RagdollRegion } from './parts';

/** The creature's body by role, as `readCreatureBody` (`gameable/character`) reads it. */
export interface CreatureRagdollBody {
  readonly legs: readonly {
    readonly joints: readonly string[];
    readonly ground: boolean;
    readonly side: 'l' | 'r' | null;
  }[];
  readonly necks: readonly (readonly string[])[];
  readonly head: string | null;
  readonly jaw: string | null;
  readonly tails: readonly (readonly string[])[];
  readonly wings: readonly {
    readonly joints: readonly string[];
    readonly side: 'l' | 'r' | null;
  }[];
}

/** The skeleton as the plan reads it: names, parents (indices, -1 for the first), the root joint. */
export interface CreatureRagdollSkeleton {
  readonly names: readonly string[];
  readonly parents: readonly number[];
  /** The joint the body hangs from (the clips' root track's): the ragdoll's root part. */
  readonly root: number;
}

/** A joint's turn within its cone, degrees: [swing about the plane axis, about the normal], twist. */
interface Cone {
  swing: [number, number];
  twist: number;
}

const CONES: Record<RagdollRegion, Cone> = {
  hips: { swing: [0, 0], twist: 0 },
  belly: { swing: [20, 15], twist: 10 },
  ribs: { swing: [15, 10], twist: 8 },
  chest: { swing: [15, 10], twist: 8 },
  neck: { swing: [30, 25], twist: 20 },
  head: { swing: [35, 25], twist: 25 },
  upperarm: { swing: [50, 30], twist: 15 },
  forearm: { swing: [50, 20], twist: 10 },
  hand: { swing: [40, 20], twist: 10 },
  thigh: { swing: [50, 25], twist: 10 },
  shin: { swing: [60, 15], twist: 8 },
  foot: { swing: [40, 20], twist: 8 },
  tail: { swing: [25, 25], twist: 10 },
  wing: { swing: [60, 40], twist: 15 },
  limb: { swing: [35, 35], twist: 15 },
};

/** How thick a part is, as a share of its own length (the trunk takes the body's width instead). */
const THICK: Partial<Record<RagdollRegion, number>> = {
  neck: 0.35,
  head: 0.45,
  thigh: 0.22,
  shin: 0.16,
  foot: 0.18,
  tail: 0.16,
  wing: 0.12,
  limb: 0.18,
};

/** A living body's density, kg a cubic metre. */
const DENSITY = 1000;

const UP = new Vector3(0, 1, 0);
const FWD = new Vector3(0, 0, 1);

/**
 * A unit vector square to `a`, as near `hint` as it can be.
 *
 * @param a The axis, unit.
 * @param hint The preferred direction.
 * @returns The vector.
 */
function squareTo(a: Vector3, hint: Vector3): Vector3 {
  const v = hint.clone().addScaledVector(a, -hint.dot(a));
  if (v.lengthSq() < 1e-8) v.copy(FWD).addScaledVector(a, -a.z);
  if (v.lengthSq() < 1e-8) v.set(1, 0, 0).addScaledVector(a, -a.x);
  return v.normalize();
}

/**
 * Clamp.
 *
 * @param x The number.
 * @param lo The floor.
 * @param hi The ceiling.
 * @returns The number, clamped.
 */
function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/**
 * The ragdoll of a creature's own skeleton, or null when it has no part to stand on (a skeleton
 * of one joint, or one whose bones have no length), with the reason.
 *
 * @param rig The rig root, its bones at rest.
 * @param skeleton The joints' names and parents, and the root joint.
 * @param body The creature's body by role.
 * @param floorY The floor under the rig, in the rig's frame.
 * @param points The creature's points at rest and the joint carrying most of each
 *   ({@link creaturePoints}), for each part's real thickness; without them a share of its length.
 * @returns The plan, or the words why there is none.
 * @example
 * ```ts
 * const made = creatureRagdollPlan(rig, { names, parents, root: hips }, body, 0);
 * if ('why' in made) console.info(made.why);
 * ```
 */
export function creatureRagdollPlan(
  rig: Object3D,
  skeleton: CreatureRagdollSkeleton,
  body: CreatureRagdollBody,
  floorY: number,
  points?: CreaturePoints | null,
): RagdollPlan | { why: string } {
  const { names, parents, root } = skeleton;
  const J = names.length;
  const rest = restJoints(rig);
  const at = names.map((n) => rest.get(n)?.position.clone() ?? null);
  if (at.some((p) => p === null)) return { why: 'the rig is not the skeleton it was made from' };
  const pos = at as Vector3[];
  const children: number[][] = names.map(() => []);
  for (let j = 1; j < J; j++) if (parents[j] >= 0) children[parents[j]].push(j);
  // How many joints hang below each joint: a chain carries on through its largest child.
  const below = new Array<number>(J).fill(0);
  for (let j = J - 1; j > 0; j--) if (parents[j] >= 0) below[parents[j]] += below[j] + 1;
  let top = -Infinity;
  for (const p of pos) top = Math.max(top, p.y);
  const height = Math.max(0.1, top - floorY);
  const tiny = 0.02 * height;

  // Each joint's role, by the block.
  const index = new Map(names.map((n, i) => [n, i]));
  const region = new Array<RagdollRegion>(J).fill('limb');
  const side = new Array<'l' | 'r' | null>(J).fill(null);
  const mark = (chain: readonly string[], r: RagdollRegion, s: 'l' | 'r' | null): void => {
    for (const n of chain) {
      const j = index.get(n);
      if (j === undefined) continue;
      region[j] = r;
      side[j] = s;
    }
  };
  for (const tail of body.tails) mark(tail, 'tail', null);
  for (const wing of body.wings) mark(wing.joints, 'wing', wing.side);
  for (const neck of body.necks) mark(neck, 'neck', null);
  // a leg's top, its middle and its ankle (its sole rides the ankle's part)
  const legRegions: readonly RagdollRegion[] = ['thigh', 'shin', 'foot'];
  for (const leg of body.legs)
    leg.joints.slice(0, 3).forEach((joint, k) => {
      mark([joint], legRegions[k], leg.side);
    });
  if (body.head !== null) mark([body.head], 'head', null);
  // The trunk: the joints from the root up the way to the head (or the largest chain), before
  // the neck; the first above the root the belly, the rest the chest.
  const headAt = body.head !== null ? (index.get(body.head) ?? -1) : -1;
  const trunk: number[] = [];
  if (headAt > 0) {
    for (let j = parents[headAt]; j > root; j = parents[j]) trunk.unshift(j);
  } else {
    for (let j = root; children[j].length > 0;) {
      j = children[j].reduce((a, b) => (below[b] > below[a] ? b : a));
      if (children[j].length === 0) break;
      trunk.push(j);
    }
  }
  let firstSpine = true;
  for (const j of trunk) {
    if (region[j] === 'neck' || region[j] === 'head') break;
    region[j] = firstSpine ? 'belly' : 'chest';
    firstSpine = false;
  }
  region[root] = 'hips';
  side[root] = null;

  // The body's width: across each left leg's top to the nearest right one's (its pair), the widest
  // pair; else a share of the height.
  let width = 0;
  for (const a of body.legs) {
    const ja = a.side === 'l' ? index.get(a.joints[0]) : undefined;
    if (ja === undefined) continue;
    let across = Infinity;
    for (const b of body.legs) {
      const jb = b.side === 'r' ? index.get(b.joints[0]) : undefined;
      if (jb !== undefined) across = Math.min(across, pos[ja].distanceTo(pos[jb]));
    }
    if (Number.isFinite(across)) width = Math.max(width, across);
  }
  const trunkR = clamp(width > 0 ? width * 0.55 : 0.12 * height, 0.03 * height, 0.3 * height);

  // The parts' bones, parents first (the skeleton's order is): each joint with a length to the
  // child its chain carries on through, hung from the nearest joint above it with a part.
  const segs: { joint: number; a: Vector3; b: Vector3; parent: number }[] = [];
  const partOf = new Int32Array(J).fill(-1);
  const turn = new Quaternion();
  for (let j = 0; j < J; j++) {
    if (j !== root && !isBelow(j, root, parents)) continue;
    // The child this part reaches: the one up the way to the head for the trunk, else the one
    // with most below it.
    const kids = children[j];
    let to = -1;
    if (kids.length > 0) {
      const toHead =
        headAt > 0 ? kids.find((k) => k === headAt || isBelow(headAt, k, parents)) : undefined;
      to = toHead ?? kids.reduce((x, y) => (below[y] > below[x] ? y : x));
    }
    const a = pos[j];
    let b: Vector3 | null = to >= 0 ? pos[to] : null;
    if (b !== null && a.distanceTo(b) < tiny) b = null;
    if (b === null && region[j] === 'head') {
      // A head with no bone beyond it: along its own turn, the length of the neck's last bone.
      const r = rest.get(names[j])?.rotation ?? turn.identity();
      const len = Math.max(
        tiny * 3,
        parents[j] >= 0 ? pos[parents[j]].distanceTo(a) : 0.1 * height,
      );
      b = a.clone().add(new Vector3(1, 0, 0).applyQuaternion(r).multiplyScalar(len * 0.8));
    }
    if (b === null) continue;
    let parent = -1;
    for (let p = parents[j]; p >= 0; p = parents[p])
      if (partOf[p] >= 0) {
        parent = partOf[p];
        break;
      }
    if (j !== root && parent < 0) continue;
    segs.push({ joint: j, a: a.clone(), b: b.clone(), parent });
    partOf[j] = segs.length - 1;
  }
  if (segs.length === 0 || partOf[root] !== 0)
    return { why: 'its skeleton has no bones with a length to stand on from its root joint' };

  // Each part's thickness: its own points' middle distance from its bone (the points riding it,
  // by the joint that carries most of each), when the package's points are given; else a share
  // of its length (the trunk: the width between its legs).
  const radius = segs.map((g) => {
    const reg = region[g.joint];
    const length = g.a.distanceTo(g.b);
    return reg === 'hips' || reg === 'belly' || reg === 'ribs' || reg === 'chest'
      ? trunkR
      : clamp(length * (THICK[reg] ?? 0.18), 0.01 * height, trunkR);
  });
  if (points) {
    const ride = new Int32Array(J).fill(-1);
    for (let j = 0; j < J; j++) {
      let p = j;
      while (p >= 0 && partOf[p] < 0) p = parents[p];
      ride[j] = p >= 0 ? partOf[p] : -1;
    }
    const near: number[][] = segs.map(() => []);
    const ab = new Vector3();
    const ap = new Vector3();
    const c = new Vector3();
    for (let i = 0; i < points.count; i++) {
      const joint = points.joint[i];
      const k = joint < J ? ride[joint] : -1;
      if (k < 0) continue;
      const g = segs[k];
      c.set(points.centers[i * 3], points.centers[i * 3 + 1], points.centers[i * 3 + 2]);
      ab.subVectors(g.b, g.a);
      ap.subVectors(c, g.a);
      const u = clamp(ap.dot(ab) / Math.max(1e-12, ab.lengthSq()), 0, 1);
      near[k].push(ap.addScaledVector(ab, -u).length());
    }
    near.forEach((d, k) => {
      if (d.length < 8) return;
      d.sort((x, y) => x - y);
      // The points lie on the skin: a low share of their distances is the part's own thickness
      // (the higher ones are the next part's points the skin shares, and fur).
      const reg = region[segs[k].joint];
      const length = segs[k].a.distanceTo(segs[k].b);
      const most =
        reg === 'hips' || reg === 'belly' || reg === 'ribs' || reg === 'chest'
          ? 0.3 * height
          : reg === 'head'
            ? 0.25 * height
            : reg === 'neck'
              ? 0.2 * height
              : Math.max(0.45 * length, 0.02 * height);
      radius[k] = clamp(d[Math.floor(d.length * 0.35)], 0.01 * height, most);
    });
  }

  const parts: PlanPart[] = [];
  const volume: number[] = [];
  segs.forEach((g, k) => {
    const j = g.joint;
    const reg = region[j];
    const r = radius[k];
    const length = g.a.distanceTo(g.b);
    const dir = g.b.clone().sub(g.a).normalize();
    const q = rest.get(names[j])?.rotation ?? new Quaternion();
    const cone = CONES[reg];
    const plane = squareTo(dir, UP);
    const limit: RagdollLimit | null =
      j === root
        ? null
        : {
            twist: [dir.x, dir.y, dir.z],
            plane: [plane.x, plane.y, plane.z],
            centre: [0, 0, 0, 1],
            normalHalf: (cone.swing[1] * Math.PI) / 180,
            planeHalf: (cone.swing[0] * Math.PI) / 180,
            twistMin: (-cone.twist * Math.PI) / 180,
            twistMax: (cone.twist * Math.PI) / 180,
            margin: (8 * Math.PI) / 180,
            damp: 2,
            friction: 0,
            torque: 0,
          };
    parts.push({
      name: names[j],
      joint: names[j],
      region: reg,
      side: side[j],
      parent: g.parent,
      mass: 0,
      shape: { kind: 'capsule', a: [g.a.x, g.a.y, g.a.z], b: [g.b.x, g.b.y, g.b.z], radius: r },
      restPosition: [g.a.x, g.a.y, g.a.z],
      restRotation: [q.x, q.y, q.z, q.w],
      hit: { a: g.a.clone(), b: g.b.clone(), r: r * 1.15 },
      limit,
      ...(reg === 'head' || reg === 'foot' ? { linearCast: true } : {}),
    });
    // a cylinder along the bone and half a ball's worth at its ends (the next part's ball overlaps)
    volume.push(Math.PI * r * r * (length + (2 / 3) * r));
  });
  // The masses: the whole body's volume (the parts together, where they overlap counted once) at a
  // body's density, within 1 to 3000 kg, shared by each part's own volume.
  const raw = volume.map((v) => v * DENSITY);
  const sum = raw.reduce((x, y) => x + y, 0);
  const mass = clamp(unionVolume(segs, radius, height / 60) * DENSITY, 1, 3000);
  const scale = clamp(height / 1.75, 0.05, 10);
  parts.forEach((p, k) => {
    p.mass = Math.max(0.05, (raw[k] * mass) / sum);
    // The joint's tone and strength by what it carries: a heavy part's joint holds harder.
    if (p.limit) {
      p.limit.friction = 0.02 * p.mass * 9.81 * scale;
      p.limit.torque = 4 * p.mass * 9.81 * scale;
    }
  });
  const byJoint = new Map<string, number>();
  parts.forEach((p, k) => byJoint.set(p.joint, k));
  return { parts, scale, mass, floorY, byJoint };
}

/** A creature's points at rest, in the rig's frame, and the joint carrying most of each. */
export interface CreaturePoints {
  readonly count: number;
  /** xyz a point. */
  readonly centers: Float32Array;
  /** The joint with the largest of each point's weights. */
  readonly joint: Uint32Array;
}

/**
 * The creature's points as the ragdoll measures its parts' thickness from: each opaque point's
 * centre (the PLY's, moved into the rig's frame) and the joint carrying most of it (the package's
 * bindings, `AOSBND01`, as the loader wrote them from its skin).
 *
 * @param ply `character.ply`, unpacked.
 * @param bindings `bindings.bin`.
 * @param translate The PLY's translation into the character's frame (`plyToCharacter`'s).
 * @param every Read one point in this many (1, all of them, unless said).
 * @returns The points, or null when either file is not as expected.
 * @example
 * ```ts
 * const points = creaturePoints(files.get('character.ply'), files.get('bindings.bin'), [m[3], m[7], m[11]]);
 * ```
 */
export function creaturePoints(
  ply: Uint8Array | undefined,
  bindings: Uint8Array | undefined,
  translate: readonly [number, number, number],
  every = 1,
): CreaturePoints | null {
  if (!ply || !bindings || bindings.length < 32) return null;
  const head = new TextDecoder().decode(ply.subarray(0, Math.min(ply.length, 65536)));
  const endMatch = /end_header\r?\n/.exec(head);
  if (!endMatch) return null;
  const end = endMatch.index + endMatch[0].length;
  const properties: string[] = [];
  let count = 0;
  for (const line of head.slice(0, end).split(/\r?\n/)) {
    const element = /^element vertex (\d+)$/.exec(line);
    if (element) count = Number(element[1]);
    const property = /^property float (\w+)$/.exec(line);
    if (property) properties.push(property[1]);
  }
  const ix = properties.indexOf('x');
  const iy = properties.indexOf('y');
  const iz = properties.indexOf('z');
  const io = properties.indexOf('opacity');
  const stride = properties.length * 4;
  if (count === 0 || ix < 0 || iy < 0 || iz < 0 || ply.length < end + count * stride) return null;
  if (bindings.length !== 32 + count * 112) return null;
  const view = new DataView(ply.buffer, ply.byteOffset + end, count * stride);
  const bind = new DataView(bindings.buffer, bindings.byteOffset + 32, count * 112);
  const step = Math.max(1, Math.floor(every));
  const most = Math.ceil(count / step);
  const centers = new Float32Array(most * 3);
  const joint = new Uint32Array(most);
  let n = 0;
  for (let i = 0; i < count; i += step) {
    const o = i * stride;
    // the file's opacity is a logit: 0 is a half-opaque point; the faint ones say nothing of the body
    if (io >= 0 && view.getFloat32(o + io * 4, true) <= 0) continue;
    centers[n * 3] = view.getFloat32(o + ix * 4, true) + translate[0];
    centers[n * 3 + 1] = view.getFloat32(o + iy * 4, true) + translate[1];
    centers[n * 3 + 2] = view.getFloat32(o + iz * 4, true) + translate[2];
    const r = i * 112;
    let best = 0;
    for (let k = 1; k < 4; k++)
      if (bind.getFloat32(r + 16 + k * 4, true) > bind.getFloat32(r + 16 + best * 4, true))
        best = k;
    joint[n] = bind.getUint32(r + best * 4, true);
    n++;
  }
  return { count: n, centers, joint };
}

/**
 * The volume the capsules fill together, overlaps counted once: the cells of a grid whose middles
 * lie in any of them.
 *
 * @param segs Each capsule's ends.
 * @param radius Each capsule's radius.
 * @param cell The grid's cell, metres.
 * @returns Cubic metres.
 */
function unionVolume(
  segs: readonly { a: Vector3; b: Vector3 }[],
  radius: readonly number[],
  cell: number,
): number {
  const lo = new Vector3(Infinity, Infinity, Infinity);
  const hi = new Vector3(-Infinity, -Infinity, -Infinity);
  segs.forEach((g, k) => {
    const r = radius[k];
    for (const p of [g.a, g.b]) {
      lo.min(new Vector3(p.x - r, p.y - r, p.z - r));
      hi.max(new Vector3(p.x + r, p.y + r, p.z + r));
    }
  });
  const size = Math.max(0.005, cell);
  const nx = Math.ceil((hi.x - lo.x) / size);
  const ny = Math.ceil((hi.y - lo.y) / size);
  const nz = Math.ceil((hi.z - lo.z) / size);
  const ab = new Vector3();
  const ap = new Vector3();
  const c = new Vector3();
  let inside = 0;
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++)
      for (let k = 0; k < nz; k++) {
        c.set(lo.x + (i + 0.5) * size, lo.y + (j + 0.5) * size, lo.z + (k + 0.5) * size);
        for (let s = 0; s < segs.length; s++) {
          const g = segs[s];
          ab.subVectors(g.b, g.a);
          ap.subVectors(c, g.a);
          const u = clamp(ap.dot(ab) / Math.max(1e-12, ab.lengthSq()), 0, 1);
          if (ap.addScaledVector(ab, -u).lengthSq() <= radius[s] * radius[s]) {
            inside++;
            break;
          }
        }
      }
  return inside * size * size * size;
}

/**
 * Whether joint `j` hangs below joint `root`.
 *
 * @param j The joint.
 * @param root The joint above.
 * @param parents The parents.
 * @returns True when `root` is an ancestor of `j`.
 */
function isBelow(j: number, root: number, parents: readonly number[]): boolean {
  for (let p = parents[j]; p >= 0; p = parents[p]) if (p === root) return true;
  return false;
}
