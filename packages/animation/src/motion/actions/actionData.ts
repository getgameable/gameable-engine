/**
 * actionData — an action as a first-class thing in the movement system.
 *
 * An action is a range of a take of a motion set: a run-up, the act itself (the time off the
 * ground of a jump, the low part of a duck, the hands on a box), a recovery. A motion set
 * file states its actions beside its takes (`actions: [...]`, see {@link ActionSource}): the
 * ranges in seconds, the moments a hand or a foot touches something, and the object as it
 * stood in the take, placed against the performer's start (known exactly: the object is
 * drawn into the clip's first frame).
 *
 * {@link buildActions} reads those on one rig's table: where the body is against the object
 * at every frame, which foot is where in its stride (so a running body can come in on the
 * right foot at the right distance), how high the hips rise, how much room the feet leave
 * over the object. An action's take is taken out of the general search (it is entered only
 * when asked for) but stays in the table, so the way in and the way out are the same carried
 * jumps as every other move.
 */
import type { Object3D } from 'three/webgpu';

import { MOTION_FEATURES, type MotionTable } from '../motionData';
import { qmul, qrotate } from '../quat';
import type { ActionObjectKind } from './actionList';

/** A limb an action can hold to a contact point. */
export type ActionLimb = 'left-hand' | 'right-hand' | 'left-foot' | 'right-foot';

/** The limbs, in the order of every per-limb array. */
export const ACTION_LIMBS: readonly ActionLimb[] = Object.freeze([
  'left-hand',
  'right-hand',
  'left-foot',
  'right-foot',
]);

/** Points of the body an action is read by: the four limbs, the top of the head, the toes. */
export const ACTION_POINTS = 7;
/** The top of the head among an action's points. */
export const ACTION_POINT_HEAD = 4;

/** The object as it stood in the take, against the performer's start (he faces ahead). */
export interface ActionObjectSource {
  kind: ActionObjectKind;
  /** Its top over the floor, metres (a beam: its underside). */
  height: number;
  /** Across the performer's path, metres. */
  width?: number;
  /** Along his path, metres. */
  depth?: number;
  /** From the floor point under his hips at the take's start to its middle, ahead, metres. */
  ahead: number;
  /** To his left, metres. */
  left?: number;
}

/** A limb on something, from a moment to a moment of the take, seconds. */
export interface ActionContactSource {
  limb: ActionLimb;
  from: number;
  to: number;
}

/** An action as a motion set file states it. Times are seconds into its take. */
export interface ActionSource {
  /** What a game asks for by name (several takes of one kind may exist). */
  name: string;
  /** Its kind in the action list (`hurdle`, `jump` ...). */
  kind: string;
  /** The take it is a range of. */
  take: string;
  /** Where a body already moving may come in: the run-up at speed, from and to. */
  entry: readonly [number, number];
  /** The act: from leaving the floor to landing (a duck: the low part). */
  act: readonly [number, number];
  /** Where the body is handed back: the search may take it from the first, must by the second. */
  exit: readonly [number, number];
  /** Where a standing body comes in. Default: the take's start. */
  start?: number;
  /** The gathering before the act, when it has one worth naming. */
  windup?: readonly [number, number];
  /** Hands and feet on the object. */
  contacts?: readonly ActionContactSource[];
  /** The moment something held is let go (a throw). */
  release?: number;
  /** The object in the take; absent, the action is done anywhere. */
  object?: ActionObjectSource;
}

/** A limb on something, in frames of the set. */
export interface ActionContact {
  /** Its index in {@link ACTION_LIMBS}. */
  readonly limb: number;
  readonly first: number;
  readonly last: number;
}

/** An action read on one rig's table. Frames are indices into the set's arrays. */
export interface ActionClip {
  readonly name: string;
  readonly kind: string;
  /** The take's index in the set. */
  readonly take: number;
  /** The first and last frame it may play. */
  readonly first: number;
  readonly last: number;
  /** Where a standing body comes in. */
  readonly start: number;
  /** Where a moving body may come in. */
  readonly entryFirst: number;
  readonly entryLast: number;
  /** The gathering before the act (the act's first frame twice when it has none). */
  readonly windupFirst: number;
  /** The act. */
  readonly actFirst: number;
  readonly actLast: number;
  /** The way out. */
  readonly exitFirst: number;
  readonly exitLast: number;
  /** The frame the body is fitted to the object at: its root over the object's middle, or the act's first. */
  readonly key: number;
  readonly contacts: readonly ActionContact[];
  /** The frame something held is let go, or -1. */
  readonly release: number;
  /** The object in the take, or null. */
  readonly object: Readonly<Required<ActionObjectSource>> | null;
  /**
   * Per frame from `first`: the root's place (x to the left, z ahead) and facing (radians)
   * in the frame of the performer's start.
   */
  readonly path: Float32Array;
  /** Per frame from `first`: metres travelled since `first`. */
  readonly travel: Float32Array;
  /**
   * Per frame from `first`: {@link ACTION_POINTS} points in the root's frame (x left, y over
   * the floor, z ahead): the hands, the feet, the top of the head, the toes.
   */
  readonly points: Float32Array;
  /** Per frame from `first`: how much of the act's rise the hips have, 0 to 1 (0 at its ends). */
  readonly rise: Float32Array;
  /** Metres the hips rise over the act. */
  readonly peak: number;
  /** Seconds the act lasts in the take. */
  readonly airSeconds: number;
  /**
   * Metres the feet pass over the object's top in the take (negative: the read has them
   * through it); `Infinity` without an object the feet go over.
   */
  readonly clearance: number;
  /**
   * Metres between the top of the head and a beam's underside as the body passes under it
   * in the take (negative: the read has the head through it); `Infinity` without a beam.
   */
  readonly headroom: number;
  /** The root's speed over the entry and at the way out, metres a second. */
  readonly speedIn: number;
  readonly speedOut: number;
}

/** A set's actions, read on one rig. */
export interface ActionSet {
  readonly table: MotionTable;
  readonly clips: readonly ActionClip[];
  /**
   * Per frame of the whole set: where the feet are in their stride, 0 to 1 (0 as the left
   * foot lands, a half as the right does), or `NaN` where no stride is under way.
   */
  readonly phase: Float32Array;
  /** Per frame of the whole set: metres the root travels over the stride around it (two steps), or 0. */
  readonly stride: Float32Array;
  /** Per frame of the whole set: metres the root has travelled since its take's start. */
  readonly travel: Float32Array;
  /** The rest height over the floor of each of an action's points on this rig, metres. */
  readonly restY: Float32Array;
  /** Actions left out, and why. */
  readonly refused: readonly { name: string; reason: string }[];
}

/** What a rig calls the joints an action is read by. */
export interface ActionRigNames {
  hips: string;
  /** In the order of {@link ACTION_POINTS}: left hand, right hand, left foot, right foot, head top, left toes, right toes. */
  points: readonly string[];
}

/** SOMA's skeleton (`aosrig-v2`). */
export const SOMA_ACTION_RIG: ActionRigNames = Object.freeze({
  hips: 'Hips',
  points: Object.freeze([
    'LeftHand',
    'RightHand',
    'LeftFoot',
    'RightFoot',
    'HeadEnd',
    'LeftToeBase',
    'RightToeBase',
  ]),
});

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const pair = (x: unknown): x is readonly [number, number] =>
  Array.isArray(x) && x.length === 2 && finite(x[0]) && finite(x[1]) && x[1] >= x[0];

/**
 * Read the `actions` list of a motion set file. An action that breaks a rule is left out and
 * said, never the whole file; a file without the list has no actions.
 *
 * @param value The parsed JSON of the whole motion set file.
 * @returns The actions that can be read, and the ones refused.
 *
 * @example
 * ```ts
 * import { parseActionSources } from 'gameable/animation';
 *
 * const { actions, refused } = parseActionSources(await (await fetch(url)).json());
 * console.log(actions.map((a) => a.name), refused);
 * ```
 */
export function parseActionSources(value: unknown): {
  actions: ActionSource[];
  refused: { name: string; reason: string }[];
} {
  const actions: ActionSource[] = [];
  const refused: { name: string; reason: string }[] = [];
  const list = (value as { actions?: unknown } | null)?.actions;
  if (!Array.isArray(list)) return { actions, refused };
  for (const [k, raw] of (list as unknown[]).entries()) {
    const a = raw as Partial<ActionSource> | null;
    const name = typeof a?.name === 'string' && a.name ? a.name : `action ${String(k)}`;
    try {
      if (!a || typeof a !== 'object') throw new Error('is not an object');
      if (typeof a.kind !== 'string' || !a.kind) throw new Error('has no kind');
      if (typeof a.take !== 'string' || !a.take) throw new Error('names no take');
      if (!pair(a.entry)) throw new Error('has no entry range');
      if (!pair(a.act)) throw new Error('has no act range');
      if (!pair(a.exit)) throw new Error('has no exit range');
      if (a.entry[0] > a.act[0] || a.act[1] > a.exit[1])
        throw new Error('has its entry after its act, or its act after its exit');
      if (a.start !== undefined && !finite(a.start)) throw new Error('has a start that is no time');
      if (a.windup !== undefined && !pair(a.windup))
        throw new Error('has a windup that is no range');
      if (a.release !== undefined && !finite(a.release))
        throw new Error('has a release that is no time');
      const contacts: ActionContactSource[] = [];
      if (a.contacts !== undefined) {
        if (!Array.isArray(a.contacts)) throw new Error('has contacts that are no list');
        for (const c of a.contacts as Partial<ActionContactSource>[]) {
          if (
            typeof c.limb !== 'string' ||
            !ACTION_LIMBS.includes(c.limb) ||
            !finite(c.from) ||
            !finite(c.to) ||
            c.to < c.from
          )
            throw new Error('has a contact without a limb or a time');
          contacts.push({ limb: c.limb, from: c.from, to: c.to });
        }
      }
      let object: ActionObjectSource | undefined;
      if (a.object !== undefined) {
        const o = a.object as Partial<ActionObjectSource>;
        if (typeof o.kind !== 'string' || !finite(o.height) || !finite(o.ahead))
          throw new Error('has an object without a kind, a height or a place');
        object = {
          kind: o.kind,
          height: o.height,
          ahead: o.ahead,
          width: finite(o.width) ? o.width : 1,
          depth: finite(o.depth) ? o.depth : 0.05,
          left: finite(o.left) ? o.left : 0,
        };
      }
      actions.push({
        name,
        kind: a.kind,
        take: a.take,
        entry: [a.entry[0], a.entry[1]],
        act: [a.act[0], a.act[1]],
        exit: [a.exit[0], a.exit[1]],
        ...(a.start !== undefined ? { start: a.start } : {}),
        ...(a.windup !== undefined ? { windup: [a.windup[0], a.windup[1]] as const } : {}),
        ...(contacts.length > 0 ? { contacts } : {}),
        ...(a.release !== undefined ? { release: a.release } : {}),
        ...(object !== undefined ? { object } : {}),
      });
    } catch (error) {
      refused.push({ name, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  return { actions, refused };
}

/**
 * Read a set's actions on one rig's table. Call with the rig at rest (as
 * `buildMotionTable` is): the limbs' lengths are read off it. The takes the actions are
 * ranges of are taken out of the table's general search (`table.matchable` is cleared over
 * them): they are entered only when asked for.
 *
 * @param sources The actions as the file states them.
 * @param table The set, read on this rig.
 * @param root The rig's root.
 * @param names What the rig calls the joints an action is read by.
 * @returns The actions, with every frame's place in its stride.
 *
 * @example
 * ```ts
 * import { buildActions, buildMotionTable, parseActionSources, parseMotionSet } from 'gameable/animation';
 *
 * const table = buildMotionTable(parseMotionSet(json), rigRoot);
 * const actions = buildActions(parseActionSources(json).actions, table, rigRoot);
 * console.log(actions.clips.map((clip) => `${clip.name}: ${clip.airSeconds.toFixed(2)} s in the air`));
 * ```
 */
export function buildActions(
  sources: readonly ActionSource[],
  table: MotionTable,
  root: Object3D,
  names: ActionRigNames = SOMA_ACTION_RIG,
): ActionSet {
  const data = table.data;
  const J = data.joints.length;
  const F = data.frames;
  const fps = data.fps;
  const refused: { name: string; reason: string }[] = [];
  const clips: ActionClip[] = [];

  // ---- every frame's place in its stride, from the feet's landings
  const phase = new Float32Array(F).fill(NaN);
  const stride = new Float32Array(F);
  const travelAll = new Float32Array(F);
  for (const take of data.takes) {
    let run = 0;
    for (let f = take.first; f <= take.last; f++) {
      travelAll[f] = run;
      run += Math.hypot(table.rootStep[f * 3], table.rootStep[f * 3 + 1]);
    }
    // The landings: a foot that was up comes down. (frame, foot)
    const landings: number[] = [];
    for (let f = take.first + 1; f <= take.last; f++)
      for (let k = 0; k < 2; k++)
        if (table.contacts[f * 2 + k] === 1 && table.contacts[(f - 1) * 2 + k] === 0)
          landings.push(f, k);
    for (let i = 0; i + 3 < landings.length; i += 2) {
      const f0 = landings[i];
      const k0 = landings[i + 1];
      const f1 = landings[i + 2];
      const k1 = landings[i + 3];
      // Only a stride under way: the feet take turns, the body travels, a step is no longer
      // than a second.
      const moved = travelAll[f1] - travelAll[f0];
      if (k0 === k1 || f1 - f0 > fps || moved < 0.15) continue;
      const from = k0 === 0 ? 0 : 0.5;
      for (let f = f0; f < f1; f++) {
        phase[f] = (from + (0.5 * (f - f0)) / (f1 - f0)) % 1;
        stride[f] = 2 * moved;
      }
    }
  }

  // ---- the rig at rest: each point's chain from the hips down, and its height
  const bone = (name: string): Object3D | null => root.getObjectByName(name) ?? null;
  const hipsBone = bone(names.hips);
  root.updateWorldMatrix(true, true);
  const restY = new Float32Array(ACTION_POINTS);
  const chains: { offset: number[]; rest: number[]; joint: number }[][] = [];
  for (let i = 0; i < ACTION_POINTS; i++) {
    const end = bone(names.points[i] ?? '');
    const chain: { offset: number[]; rest: number[]; joint: number }[] = [];
    if (end !== null && hipsBone !== null) {
      restY[i] = end.matrixWorld.elements[13] - root.matrixWorld.elements[13];
      for (let b: Object3D | null = end; b !== null && b !== hipsBone && b !== root; b = b.parent)
        chain.unshift({
          offset: [b.position.x, b.position.y, b.position.z],
          rest: [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w],
          joint: data.joints.indexOf(b.name),
        });
    }
    chains.push(chain);
  }
  const q = [0, 0, 0, 1];
  const q2 = [0, 0, 0, 1];
  const v = [0, 0, 0];
  const R = data.rotations;
  /**
   * A point of the body at a frame, in the root's frame.
   *
   * @param f The frame.
   * @param i The point.
   * @param out Where it is written.
   * @param o The offset into `out`.
   */
  function pointAt(f: number, i: number, out: Float32Array, o: number): void {
    q[0] = table.hipsRotation[f * 4];
    q[1] = table.hipsRotation[f * 4 + 1];
    q[2] = table.hipsRotation[f * 4 + 2];
    q[3] = table.hipsRotation[f * 4 + 3];
    let x = table.hipsPosition[f * 3];
    let y = table.hipsPosition[f * 3 + 1];
    let z = table.hipsPosition[f * 3 + 2];
    for (const link of chains[i]) {
      qrotate(q, 0, link.offset[0], link.offset[1], link.offset[2], v, 0);
      x += v[0];
      y += v[1];
      z += v[2];
      if (link.joint >= 0) qmul(q, 0, R, (f * J + link.joint) * 4, q2, 0);
      else qmul(q, 0, link.rest, 0, q2, 0);
      q[0] = q2[0];
      q[1] = q2[1];
      q[2] = q2[2];
      q[3] = q2[3];
    }
    out[o] = x;
    out[o + 1] = y;
    out[o + 2] = z;
  }

  for (const source of sources) {
    try {
      const takeIndex = data.takes.findIndex((t) => t.name === source.take);
      if (takeIndex < 0) throw new Error(`names the take ${source.take}, which the set lacks`);
      const take = data.takes[takeIndex];
      const frame = (seconds: number): number =>
        Math.min(take.last, Math.max(take.first, take.first + Math.round(seconds * fps)));
      const entryFirst = frame(source.entry[0]);
      const entryLast = frame(source.entry[1]);
      const actFirst = frame(source.act[0]);
      const actLast = frame(source.act[1]);
      const exitFirst = frame(source.exit[0]);
      const exitLast = frame(source.exit[1]);
      const start = frame(source.start ?? 0);
      const first = Math.min(start, entryFirst);
      const last = exitLast;
      if (last - first < 4) throw new Error('is shorter than four frames');
      const n = last - first + 1;

      // The root's path from the take's start, the performer facing ahead there.
      const path = new Float32Array(n * 3);
      const travel = new Float32Array(n);
      let x = 0;
      let z = 0;
      let yaw = 0;
      for (let f = take.first; f <= last; f++) {
        if (f >= first) {
          const o = (f - first) * 3;
          path[o] = x;
          path[o + 1] = z;
          path[o + 2] = yaw;
          travel[f - first] = travelAll[f] - travelAll[first];
        }
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        const lx = table.rootStep[f * 3];
        const lz = table.rootStep[f * 3 + 1];
        x += lx * cos + lz * sin;
        z += -lx * sin + lz * cos;
        yaw += table.rootStep[f * 3 + 2];
      }

      const points = new Float32Array(n * ACTION_POINTS * 3);
      for (let f = first; f <= last; f++)
        for (let i = 0; i < ACTION_POINTS; i++)
          pointAt(f, i, points, ((f - first) * ACTION_POINTS + i) * 3);

      // The hips' rise over the act, against a straight line between its ends.
      const rise = new Float32Array(n);
      let peak = 0;
      const y0 = table.hipsPosition[actFirst * 3 + 1];
      const y1 = table.hipsPosition[actLast * 3 + 1];
      for (let f = actFirst; f <= actLast; f++) {
        const t = actLast > actFirst ? (f - actFirst) / (actLast - actFirst) : 0;
        const over = table.hipsPosition[f * 3 + 1] - (y0 + (y1 - y0) * t);
        rise[f - first] = Math.max(0, over);
        peak = Math.max(peak, over);
      }
      if (peak > 1e-3) for (let i = 0; i < n; i++) rise[i] /= peak;
      else rise.fill(0);

      const object: Required<ActionObjectSource> | null = source.object
        ? {
            kind: source.object.kind,
            height: source.object.height,
            width: source.object.width ?? 1,
            depth: source.object.depth ?? 0.05,
            ahead: source.object.ahead,
            left: source.object.left ?? 0,
          }
        : null;

      // Where the body is fitted to the object: its root over the object's middle.
      let key = actFirst;
      let clearance = Infinity;
      let headroom = Infinity;
      if (object !== null) {
        let crossed = -1;
        for (let f = entryFirst; f <= exitLast; f++)
          if (path[(f - first) * 3 + 1] >= object.ahead) {
            crossed = f;
            break;
          }
        if (crossed >= 0 && object.kind === 'beam') {
          key = crossed;
          // Gone under: the room the head leaves under it.
          const half = object.depth / 2 + 0.15;
          for (let f = actFirst; f <= actLast; f++) {
            const o = (f - first) * 3;
            const p = ((f - first) * ACTION_POINTS + ACTION_POINT_HEAD) * 3;
            const ahead =
              path[o + 1] -
              points[p] * Math.sin(path[o + 2]) +
              points[p + 2] * Math.cos(path[o + 2]);
            if (Math.abs(ahead - object.ahead) > half) continue;
            headroom = Math.min(headroom, object.height - points[p + 1]);
          }
        } else if (crossed >= 0) {
          key = crossed;
          // The room the feet leave over it: the lowest a sole passes over its depth.
          const half = object.depth / 2 + 0.08;
          for (let f = actFirst; f <= actLast; f++) {
            const o = (f - first) * 3;
            const cos = Math.cos(path[o + 2]);
            const sin = Math.sin(path[o + 2]);
            for (const i of [2, 3, 5, 6]) {
              const p = ((f - first) * ACTION_POINTS + i) * 3;
              const ahead = path[o + 1] - points[p] * sin + points[p + 2] * cos;
              if (Math.abs(ahead - object.ahead) > half) continue;
              clearance = Math.min(clearance, points[p + 1] - restY[i] - object.height);
            }
          }
        }
      }

      let speedIn = 0;
      for (let f = entryFirst; f <= entryLast; f++) speedIn += table.rootSpeed[f];
      speedIn /= entryLast - entryFirst + 1;

      clips.push({
        name: source.name,
        kind: source.kind,
        take: takeIndex,
        first,
        last,
        start,
        entryFirst,
        entryLast,
        windupFirst: source.windup ? frame(source.windup[0]) : actFirst,
        actFirst,
        actLast,
        exitFirst,
        exitLast,
        key,
        contacts: (source.contacts ?? []).map((c) => ({
          limb: ACTION_LIMBS.indexOf(c.limb),
          first: frame(c.from),
          last: frame(c.to),
        })),
        release: source.release !== undefined ? frame(source.release) : -1,
        object,
        path,
        travel,
        points,
        rise,
        peak: Math.max(0, peak),
        airSeconds: (actLast - actFirst) / fps,
        clearance,
        headroom,
        speedIn,
        speedOut: table.rootSpeed[exitFirst],
      });
      // Out of the general search: entered only when asked for.
      table.matchable.fill(0, take.first, take.last + 1);
    } catch (error) {
      refused.push({
        name: source.name,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { table, clips, phase, stride, travel: travelAll, restY, refused };
}

/**
 * How far apart two frames' bodies are, by the feet and the hips alone (their places and
 * speeds against the root): the part of a search's cost that says whether the feet are in
 * step. `-1` for `a` stands for the rig standing at rest.
 *
 * @param table The table.
 * @param a The first frame, or -1 for standing.
 * @param b The second frame.
 * @returns The squared distance, in the table's own scaled units.
 *
 * @example
 * ```ts
 * import { poseCost } from 'gameable/animation';
 *
 * // is frame 120 in step with the frame playing?
 * console.log(poseCost(table, Math.floor(motion.cursor), 120));
 * ```
 */
export function poseCost(table: MotionTable, a: number, b: number): number {
  const N = MOTION_FEATURES;
  let cost = 0;
  for (let i = 12; i < N; i++) {
    const mine =
      a >= 0
        ? table.features[a * N + i]
        : ((i < 18 ? table.standing[i - 12] : 0) - table.mean[i]) * table.scale[i];
    const d = table.features[b * N + i] - mine;
    cost += d * d;
  }
  return cost;
}
