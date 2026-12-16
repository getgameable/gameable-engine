/**
 * upperBodyLayer — an action or a held pose on part of the body, over any movement underneath.
 *
 * A character waves or points while it walks, carries a box while it walks, aims while it
 * runs. The legs and the pelvis stay with whatever moves the body (the mixer, the matched
 * takes); this layer plays one take of a motion set on a **mask** of joints above the
 * pelvis (the spine and up, one arm, both arms, the head) and leaves every other joint
 * alone.
 *
 * What makes it look natural:
 *
 * - **the start and the end are carried, not cross-faded.** When a play starts, stops or is
 *   replaced, the difference in pose and in speed of each of its joints against the new
 *   source is kept as an offset and decayed by a critically damped spring (inertial
 *   blending, the same as the matched takes' jumps): no joint slides through a mix of two
 *   poses, and its speed is continuous.
 * - **the movement underneath can stay.** `swing` keeps a share of the pose underneath on
 *   the masked joints (a carried box's arms still swing a little with the walk: damped, not
 *   frozen), and `spineShare` gives the trunk only a share of the take's pose (a wave must
 *   not kill the walk's counter-turn of the trunk).
 * - **it lets go by itself.** A play that is neither looped nor held ends at its last frame:
 *   the joints go back to the movement underneath, again inertially, and `onDone` is told.
 *
 * It runs after the matched takes and before the life and the feet. Off (`on = false`) or
 * gated shut, it writes nothing and forgets. Allocation-free after construction.
 */
import type { Object3D } from 'three/webgpu';

import type { MotionTable } from '../motionData';
import { bindPoseAdjust, layPoseAdjust, type PoseAdjustRecord } from '../poseAdjust';
import { halflifeToY, qdiff, qnlerp, qturn } from '../quat';

/**
 * The masks every SOMA character has: the spine and everything above it, one arm, both
 * arms, or the neck and head.
 *
 * @example
 * ```ts
 * import type { UpperBodyMaskName } from 'gameable/animation';
 *
 * const mask: UpperBodyMaskName = 'left-arm';
 * upperBody.play({ take: 'wave', mask });
 * ```
 */
export type UpperBodyMaskName = 'spine-up' | 'left-arm' | 'right-arm' | 'both-arms' | 'head';

/**
 * One arm of SOMA's skeleton: the shoulder, the arm, the forearm, the hand and every finger.
 *
 * @param side Which arm.
 * @returns The joints' names.
 */
function somaArm(side: 'Left' | 'Right'): string[] {
  const names = [`${side}Shoulder`, `${side}Arm`, `${side}ForeArm`, `${side}Hand`];
  for (const finger of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
    // A thumb has three joints and its tip, a finger four.
    const joints = finger === 'Thumb' ? 3 : 4;
    for (let i = 1; i <= joints; i++) names.push(`${side}Hand${finger}${String(i)}`);
    names.push(`${side}Hand${finger}End`);
  }
  return names;
}

const SOMA_SPINE: readonly string[] = Object.freeze(['Spine1', 'Spine2', 'Chest']);
const SOMA_HEAD: readonly string[] = Object.freeze(['Neck1', 'Neck2', 'Head']);

/**
 * SOMA's joints per mask. `spine-up` is the spine (Spine1, Spine2, Chest), the neck and
 * head, and both arms with their shoulders, hands and fingers; an arm is its shoulder, arm,
 * forearm, hand and fingers; `head` is Neck1, Neck2 and Head. The pelvis and the legs are in
 * no mask: they stay with the movement underneath.
 *
 * @example
 * ```ts
 * import { createUpperBodyLayer, SOMA_UPPER_BODY_MASKS } from 'gameable/animation';
 *
 * // A mask of one's own beside SOMA's: the right arm without its shoulder.
 * const forearm = SOMA_UPPER_BODY_MASKS['right-arm'].filter((name) => name !== 'RightShoulder');
 * const upperBody = createUpperBodyLayer({ root: rigRoot, table, masks: { 'right-reach': forearm } });
 * ```
 */
export const SOMA_UPPER_BODY_MASKS: Readonly<Record<UpperBodyMaskName, readonly string[]>> =
  Object.freeze({
    'spine-up': Object.freeze([
      ...SOMA_SPINE,
      ...SOMA_HEAD,
      ...somaArm('Left'),
      ...somaArm('Right'),
    ]),
    'left-arm': Object.freeze(somaArm('Left')),
    'right-arm': Object.freeze(somaArm('Right')),
    'both-arms': Object.freeze([...somaArm('Left'), ...somaArm('Right')]),
    head: SOMA_HEAD,
  });

/**
 * Options for {@link createUpperBodyLayer}.
 *
 * @example
 * ```ts
 * import { createUpperBodyLayer, type UpperBodyLayerOptions } from 'gameable/animation';
 *
 * const options: UpperBodyLayerOptions = { root: rigRoot, table, blendSeconds: 0.3 };
 * const upperBody = createUpperBodyLayer(options);
 * ```
 */
export interface UpperBodyLayerOptions {
  /** The rig root: the character's own frame, the bones under it. */
  root: Object3D;
  /**
   * The set whose takes are played, read on this rig ({@link buildMotionTable}). The layer
   * reads the set itself (`data`) and which of its joints is the pelvis (`hipsJoint`), no
   * more: a set that is only played over another pose (a seated rider's moves) can be given
   * as those two, without a whole table.
   */
  table: Pick<MotionTable, 'data' | 'hipsJoint'>;
  /**
   * Masks beside SOMA's ({@link SOMA_UPPER_BODY_MASKS}), by name: the joints each one takes.
   * A name SOMA already has replaces SOMA's. Joints above the pelvis only: the pelvis itself
   * is never written.
   */
  masks?: Record<string, readonly string[]>;
  /**
   * Seconds a start or a stop takes to settle. Default 0.3. (A pose carried far takes up to
   * twice as long, as the matched takes' jumps do.)
   */
  blendSeconds?: number;
  /**
   * The character's own pose adjustment (its package's `poseAdjust`): laid on the take's
   * pose of each masked joint, as the matched takes' layer lays it. Omit for none.
   */
  poseAdjust?: PoseAdjustRecord | null;
}

/**
 * One play: a take (or a part of it) on a mask.
 *
 * @example
 * ```ts
 * import type { UpperBodyPlay } from 'gameable/animation';
 *
 * // Carry a box: both arms hold the take's last pose, a quarter of the walk's swing stays.
 * const carry: UpperBodyPlay = { take: 'carry-box', mask: 'both-arms', hold: true, swing: 0.25 };
 * upperBody.play(carry);
 * ```
 */
export interface UpperBodyPlay {
  /** A take's name in the table's set. */
  take: string;
  /** Where in the take the play starts, seconds. Default 0. */
  from?: number;
  /** Where in the take it ends, seconds. Default the take's end. */
  to?: number;
  /** The mask: one of SOMA's, or one given in {@link UpperBodyLayerOptions.masks}. */
  mask: UpperBodyMaskName | (string & {});
  /** Play round and round from `from` to `to`. Default false: at `to` the layer lets go by itself. */
  loop?: boolean;
  /** At `to`, hold the last pose until `stop()`. Default false. */
  hold?: boolean;
  /**
   * How much of the movement underneath stays on the masked joints, 0 to 1 (the arms' swing
   * damped, not frozen). Default 0: the take's pose wholly. A carry uses about 0.25.
   */
  swing?: number;
  /**
   * The share of the take's pose the masked spine joints (Spine1, Spine2, Chest) take, 0 to
   * 1; they keep the rest of the movement underneath. Default 0.5.
   */
  spineShare?: number;
  /** How fast the take is played. Default 1 (and 1 for anything that is not a number over 0). */
  rate?: number;
  /**
   * Lay the take's TURN on the pose underneath, instead of the take's pose itself: each
   * masked joint is turned, as its parent sees it, by what the take has turned it since the
   * play's `from`. For a pose underneath that was solved for this body and this place (a
   * seated rider's trunk, leaned as far as its own grips need) and must not be pulled to the
   * performer's own posture. The share a joint takes of that turn is what `swing` and
   * `spineShare` leave it (`swing: 0.5` on a head: half the take's turn of the head). The
   * character's pose adjustment is not laid on it (the pose underneath carries its own).
   * Default false.
   */
  relative?: boolean;
  /**
   * With `relative`: the pose the take's turn is counted FROM, when it is not the play's
   * own `from`: a moment of another take of the set, or another moment of this one. A take
   * that starts from a held pose (a punch's way back, its first frame the arm-out pose with
   * the chest already turned) is counted from the first frame of the take that led into the
   * pose, so it ends where that take began; a take whose still lead-in is skipped (`from`
   * past its first frame) is still counted from its first frame. `at` is seconds into that
   * take (default 0, its first frame). Left out: the play's `from`, as before. A take the
   * set does not have refuses the play. Without `relative` it is not read.
   */
  relativeTo?: { take: string; at?: number };
}

/**
 * An action or a held pose on part of the body, over any movement underneath.
 *
 * @example
 * ```ts
 * import type { UpperBodyLayer } from 'gameable/animation';
 *
 * function wave(upperBody: UpperBodyLayer): void {
 *   upperBody.onDone = () => console.log('waved');
 *   if (!upperBody.play({ take: 'wave', mask: 'right-arm' })) console.warn('no wave in this set');
 * }
 * ```
 */
export interface UpperBodyLayer {
  /** The switch: off, the layer writes nothing and forgets its play. */
  on: boolean;
  /** 1 lets the layer work; 0 shuts it at once (a physics body reacting to a hit). */
  gate: number;
  /** True while a play has the masked joints (not while only an offset dies away). */
  readonly playing: boolean;
  /** The take playing, `''` when none is. */
  readonly take: string;
  /**
   * Seconds of the take played so far, counted from the play's `from` in the take's own
   * time (`rate` speeds it; a loop starts again from 0).
   */
  readonly seconds: number;
  /**
   * Start a play. It replaces the one under way, if any: the joints are carried over, never
   * cut. A joint of the mask the rig lacks or the set does not move stays with the movement
   * underneath. Ask while the layer is on: off or gated shut, it forgets the play at its
   * next update.
   *
   * @param request The take, the mask and how it is played.
   * @returns False (and nothing changes) when the set has no such take or the layer no such mask.
   */
  play(request: UpperBodyPlay): boolean;
  /** Let go: the masked joints go back to the movement underneath, inertially. */
  stop(): void;
  /**
   * Told once when a play that is neither looped nor held reaches its end. (Not told when
   * the play is stopped, replaced or forgotten.) It may start the next play.
   */
  onDone: (() => void) | null;
  /** Take last frame's writing off the bones nothing else wrote since. Before the mixer. */
  restore(): void;
  /**
   * Play on and write the masked joints. After the matched takes, before the life and the feet.
   *
   * @param dt Seconds since the last update.
   */
  update(dt: number): void;
  /** Forget everything at once (a teleport): no play, no offset, nothing written. */
  reset(): void;
  /**
   * Another set (a table read on this rig). A play under way is let go, inertially: its take
   * belongs to the set before.
   *
   * @param table The table.
   */
  setTable(table: Pick<MotionTable, 'data' | 'hipsJoint'>): void;
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/**
 * Put an upper-body layer on a rig.
 *
 * @param options See {@link UpperBodyLayerOptions}.
 * @returns The layer; set `on` to let it work.
 *
 * @example
 * ```ts
 * import { buildMotionTable, createUpperBodyLayer, parseMotionSet } from 'gameable/animation';
 *
 * const table = buildMotionTable(parseMotionSet(json), rigRoot);
 * const upperBody = createUpperBodyLayer({ root: rigRoot, table });
 * upperBody.on = true;
 * upperBody.play({ take: 'wave', mask: 'right-arm' });
 * // every frame: restore before the mixer, update after the matched takes
 * upperBody.restore();
 * mixer.update(dt);
 * upperBody.update(dt);
 * ```
 */
export function createUpperBodyLayer(options: UpperBodyLayerOptions): UpperBodyLayer {
  const root = options.root;
  let table = options.table;
  let data = table.data;
  const blendSeconds = options.blendSeconds ?? 0.3;

  // ---- the joints the layer may write: every mask's joints this rig has, each once
  const lists: Record<string, readonly string[]> = { ...SOMA_UPPER_BODY_MASKS, ...options.masks };
  const names: string[] = [];
  const bones: Object3D[] = [];
  for (const list of Object.values(lists))
    for (const name of list) {
      if (names.includes(name)) continue;
      const bone = root.getObjectByName(name);
      if (bone === undefined) continue;
      names.push(name);
      bones.push(bone);
    }
  const N = names.length;
  /** Per mask: 1 for each of the layer's joints it takes. */
  const masks = new Map<string, Uint8Array>();
  for (const [mask, list] of Object.entries(lists)) {
    const takes = new Uint8Array(N);
    for (const name of list) {
      const at = names.indexOf(name);
      if (at >= 0) takes[at] = 1;
    }
    masks.set(mask, takes);
  }
  const spine = new Uint8Array(N);
  for (let j = 0; j < N; j++) spine[j] = SOMA_SPINE.includes(names[j]) ? 1 : 0;

  /** The character's own pose adjustment on the layer's joints, or null when it has none. */
  const bound =
    options.poseAdjust !== undefined && options.poseAdjust !== null
      ? bindPoseAdjust(options.poseAdjust, names)
      : null;
  const adjust = bound !== null && bound.count > 0 ? bound : null;

  // ---- the set: where each of the layer's joints is in it, and its takes by name
  const tableJ = new Int32Array(N);
  const takeAt = new Map<string, number>();
  /**
   * Find the layer's joints and the takes in the set in force.
   */
  function bind(): void {
    for (let j = 0; j < N; j++) {
      const at = data.joints.indexOf(names[j]);
      // (The pelvis is the root's in a table: never this layer's.)
      tableJ[j] = at === table.hipsJoint ? -1 : at;
    }
    takeAt.clear();
    for (const [index, take] of data.takes.entries())
      if (!takeAt.has(take.name)) takeAt.set(take.name, index);
  }
  bind();

  // ---- per joint
  /** The pose underneath (what the bone held when `update` began), this frame and the last. */
  const underR = new Float32Array(N * 4);
  const under1R = new Float32Array(N * 4);
  const srcR = new Float32Array(N * 4);
  const outR = new Float32Array(N * 4);
  const prevR = new Float32Array(N * 4);
  const prev2R = new Float32Array(N * 4);
  const offR = new Float32Array(N * 3);
  const velR = new Float32Array(N * 3);
  const baseR = new Float64Array(N * 4);
  const written = new Uint8Array(N);
  /** 1 while the play has the joint (as of the last update), and as the play asked for wants it. */
  const active = new Uint8Array(N);
  const want = new Uint8Array(N);
  /** The share of the pose underneath a joint of the play keeps. */
  const keep = new Float32Array(N);
  /** Seconds since the joint was let go, and how long its offset is still written. */
  const since = new Float32Array(N).fill(Infinity);
  const lasts = new Float32Array(N);
  /** The decay of the joint's offset: set at each carry from how far the pose is carried. */
  const decay = new Float32Array(N).fill(halflifeToY(blendSeconds * 0.4));
  const carried = new Uint8Array(N);
  const tmp3 = new Float32Array(3);
  const tmp4 = new Float32Array(4);
  /** A play that lays the take's turn on the pose underneath: the take's pose at its `from`, per joint. */
  const refR = new Float32Array(N * 4);
  const rel3 = new Float32Array(3);
  const rel4 = new Float32Array(4);

  // ---- the state
  let started = false;
  let havePrev = false;
  let prevDt = 1 / 60;
  let playing = false;
  let takeName = '';
  /** The play: its take's first and last frame in the set, and its span in the take, seconds. */
  let first = 0;
  let last = 0;
  let from = 0;
  let to = 0;
  /** Where the play is in the take, seconds. */
  let cursor = 0;
  let loop = false;
  let hold = false;
  let rate = 1;
  /** The play lays the take's turn on the pose underneath ({@link UpperBodyPlay.relative}). */
  let relative = false;
  /** The play changed (started, stopped, replaced) since the last update: a carry is due. */
  let changed = false;

  /**
   * The take's own pose of joint `j` at a moment of the play.
   *
   * @param j The joint.
   * @param at Where in the take, seconds.
   * @param out Filled with the rotation.
   * @param o Offset into `out`.
   */
  function taken(j: number, at: number, out: Float32Array, o: number): void {
    const frame = first + at * data.fps;
    const f0 = Math.min(last, Math.max(first, Math.floor(frame)));
    const f1 = Math.min(last, f0 + 1);
    const J = data.joints.length;
    const R = data.rotations;
    const tj = tableJ[j];
    qnlerp(R, (f0 * J + tj) * 4, R, (f1 * J + tj) * 4, clamp01(frame - f0), out, o);
  }

  /**
   * Another take's own pose of joint `j` at a moment of it (a play's `relativeTo`).
   *
   * @param index The take's place in the set.
   * @param j The joint.
   * @param at Where in that take, seconds.
   * @param out Filled with the rotation.
   * @param o Offset into `out`.
   */
  function takenOf(index: number, j: number, at: number, out: Float32Array, o: number): void {
    const take = data.takes[index];
    const frame = take.first + Math.max(0, at) * data.fps;
    const f0 = Math.min(take.last, Math.max(take.first, Math.floor(frame)));
    const f1 = Math.min(take.last, f0 + 1);
    const J = data.joints.length;
    const R = data.rotations;
    const tj = tableJ[j];
    qnlerp(R, (f0 * J + tj) * 4, R, (f1 * J + tj) * 4, clamp01(frame - f0), out, o);
  }

  /**
   * Joint `j`'s source: the take's pose mixed with the pose underneath for a joint of the
   * play, the pose underneath alone for any other.
   *
   * @param j The joint.
   * @param at Where in the take, seconds.
   * @param under The pose underneath, per joint.
   * @param out Filled with the source's rotation.
   * @param o Offset into `out`.
   */
  function source(j: number, at: number, under: Float32Array, out: Float32Array, o: number): void {
    const u = j * 4;
    if (want[j] === 0) {
      out[o] = under[u];
      out[o + 1] = under[u + 1];
      out[o + 2] = under[u + 2];
      out[o + 3] = under[u + 3];
      return;
    }
    if (relative) {
      // The take's turn since the play began, as the joint's parent sees it, by the share
      // the joint takes of it, laid on the pose underneath.
      taken(j, at, rel4, 0);
      qdiff(rel4, 0, refR, u, rel3, 0);
      const share = 1 - keep[j];
      rel3[0] *= share;
      rel3[1] *= share;
      rel3[2] *= share;
      qturn(rel3, 0, under, u, out, o);
      return;
    }
    const frame = first + at * data.fps;
    const f0 = Math.min(last, Math.max(first, Math.floor(frame)));
    const f1 = Math.min(last, f0 + 1);
    const J = data.joints.length;
    const R = data.rotations;
    const tj = tableJ[j];
    qnlerp(R, (f0 * J + tj) * 4, R, (f1 * J + tj) * 4, clamp01(frame - f0), out, o);
    // (the character's own adjustment, on the take's pose: what lies underneath carries it)
    if (adjust !== null) layPoseAdjust(adjust, j, out, o);
    if (keep[j] > 0) qnlerp(out, o, under, u, keep[j], out, o);
  }

  /**
   * Carry joint `j` over to its new source: its offset becomes what the pose it showed last
   * frame, and that pose's speed, differ from the new source's by. `srcR` holds the new
   * source as it stands this frame; the offset is taken against the new source as it stood
   * a frame ago (when the last pose was shown), so the frame's own step of the source is
   * not counted twice.
   *
   * @param j The joint.
   * @param dt Seconds since the last update.
   * @param before Where in the take the new source stood a frame ago, seconds.
   * @returns How far the pose is carried, radians.
   */
  function carry(j: number, dt: number, before: number): number {
    const o = j * 4;
    const v = j * 3;
    source(j, before, under1R, tmp4, 0);
    // the pose: what was shown last against the new source
    qdiff(prevR, o, tmp4, 0, offR, v);
    // the speed: the shown pose's own, less the new source's
    qdiff(prevR, o, prev2R, o, tmp3, 0);
    velR[v] = tmp3[0] / prevDt;
    velR[v + 1] = tmp3[1] / prevDt;
    velR[v + 2] = tmp3[2] / prevDt;
    if (dt > 1e-5) {
      qdiff(srcR, o, tmp4, 0, tmp3, 0);
      velR[v] -= tmp3[0] / dt;
      velR[v + 1] -= tmp3[1] / dt;
      velR[v + 2] -= tmp3[2] / dt;
    }
    return Math.hypot(offR[v], offR[v + 1], offR[v + 2]);
  }

  /** The play lets go of its joints: carried back to the movement underneath at the next update. */
  function release(): void {
    if (!playing) return;
    playing = false;
    takeName = '';
    want.fill(0);
    changed = true;
  }

  /** No play, nothing carried, nothing written. */
  function forget(): void {
    started = false;
    havePrev = false;
    playing = false;
    takeName = '';
    changed = false;
    want.fill(0);
    active.fill(0);
    offR.fill(0);
    velR.fill(0);
    since.fill(Infinity);
    lasts.fill(0);
    written.fill(0);
  }

  const layer: UpperBodyLayer = {
    on: false,
    gate: 1,
    onDone: null,
    get playing() {
      return playing;
    },
    get take() {
      return takeName;
    },
    get seconds() {
      return playing ? cursor - from : 0;
    },

    play(request) {
      const index = takeAt.get(request.take);
      const mask = masks.get(request.mask);
      if (index === undefined || mask === undefined) return false;
      // (the pose a relative play is counted from, when it is another take's: asked before anything changes)
      const zero = request.relative === true ? request.relativeTo : undefined;
      const zeroIndex = zero !== undefined ? takeAt.get(zero.take) : undefined;
      if (zero !== undefined && zeroIndex === undefined) return false;
      const take = data.takes[index];
      const length = (take.last - take.first) / data.fps;
      first = take.first;
      last = take.last;
      from = Math.min(length, Math.max(0, request.from ?? 0));
      to = Math.min(length, Math.max(from, request.to ?? length));
      cursor = from;
      loop = request.loop === true;
      hold = request.hold === true;
      const asked = request.rate ?? 1;
      rate = asked > 0 && Number.isFinite(asked) ? asked : 1;
      const swing = clamp01(request.swing ?? 0);
      const spineShare = clamp01(request.spineShare ?? 0.5);
      for (let j = 0; j < N; j++) {
        // (A joint the set does not move stays with the movement underneath.)
        want[j] = mask[j] === 1 && tableJ[j] >= 0 ? 1 : 0;
        keep[j] = 1 - (1 - swing) * (spine[j] === 1 ? spineShare : 1);
      }
      relative = request.relative === true;
      if (relative)
        for (let j = 0; j < N; j++) {
          if (want[j] === 0) continue;
          if (zero === undefined || zeroIndex === undefined) taken(j, from, refR, j * 4);
          else takenOf(zeroIndex, j, zero.at ?? 0, refR, j * 4);
        }
      takeName = take.name;
      playing = true;
      changed = true;
      return true;
    },

    stop() {
      release();
    },

    setTable(next) {
      if (next === table) return;
      release();
      table = next;
      data = next.data;
      bind();
    },

    restore() {
      for (let j = 0; j < N; j++) {
        if (written[j] === 0) continue;
        const o = j * 4;
        const q = bones[j].quaternion;
        if (q.x === outR[o] && q.y === outR[o + 1] && q.z === outR[o + 2] && q.w === outR[o + 3])
          q.set(baseR[o], baseR[o + 1], baseR[o + 2], baseR[o + 3]);
        written[j] = 0;
      }
    },

    reset() {
      forget();
    },

    update(dt) {
      if (!layer.on || layer.gate <= 0) {
        if (started || playing || changed) forget();
        return;
      }
      const step = dt > 0 ? dt : 0;
      // ---- the pose underneath: what the mixer and the matched takes left, for the mix,
      //      for the carry's speed and for `restore`
      if (started) under1R.set(underR);
      for (let j = 0; j < N; j++) {
        const q = bones[j].quaternion;
        const o = j * 4;
        baseR[o] = q.x;
        baseR[o + 1] = q.y;
        baseR[o + 2] = q.z;
        baseR[o + 3] = q.w;
        underR[o] = q.x;
        underR[o + 1] = q.y;
        underR[o + 2] = q.z;
        underR[o + 3] = q.w;
      }
      if (!started) under1R.set(underR);
      started = true;
      if (!havePrev) {
        // Nothing shown before: the last pose is the bones' own, at rest.
        prevR.set(underR);
        prev2R.set(underR);
        havePrev = true;
      }

      // ---- the play moves on
      let before = cursor;
      let wrapped = false;
      let ended = false;
      if (playing) {
        cursor += step * rate;
        if (cursor >= to) {
          if (loop && to > from) {
            cursor = from + ((cursor - to) % (to - from));
            wrapped = true;
            // (A play that comes round is carried like one that starts: from a frame before.)
            if (!changed) before = Math.max(0, cursor - step * rate);
          } else {
            cursor = to;
            ended = !hold && !loop;
          }
        }
      }

      // ---- each joint's source: the take's pose mixed with the pose underneath, or the
      //      pose underneath alone
      for (let j = 0; j < N; j++) source(j, cursor, underR, srcR, j * 4);

      // ---- a start, a stop, another play, a loop coming round: the joints are carried
      if (changed || wrapped) {
        let furthest = 0;
        for (let j = 0; j < N; j++) {
          carried[j] = active[j] === 1 || (changed && want[j] === 1) ? 1 : 0;
          if (carried[j] === 1) furthest = Math.max(furthest, carry(j, step, before));
        }
        // The further the pose is carried, the longer it takes: the stated blend for a joint
        // 15 degrees off or less, up to twice that for one 60 degrees off or more.
        const far = clamp01((furthest - 0.26) / 0.79);
        const y = halflifeToY(blendSeconds * 0.4 * (1 + far));
        for (let j = 0; j < N; j++) {
          if (carried[j] === 0) continue;
          decay[j] = y;
          if (!changed) continue;
          if (want[j] === 0) {
            // Let go: its offset is written until it has died (four blend times, as many
            // again when the pose is carried far).
            since[j] = 0;
            lasts[j] = blendSeconds * 4 * (1 + far);
          }
          active[j] = want[j];
        }
        changed = false;
      }

      // ---- decay the offsets, lay them over the sources and write the bones
      for (let j = 0; j < N; j++) {
        const o = j * 4;
        if (active[j] === 0 && !(since[j] < lasts[j])) {
          // Nothing of the layer's is on the joint: the pose shown is the one underneath.
          // It is remembered, so a start is carried from what was shown last frame.
          if (since[j] !== Infinity) {
            since[j] = Infinity;
            offR.fill(0, j * 3, j * 3 + 3);
            velR.fill(0, j * 3, j * 3 + 3);
          }
          for (let i = 0; i < 4; i++) {
            prev2R[o + i] = prevR[o + i];
            prevR[o + i] = underR[o + i];
          }
          continue;
        }
        const v = j * 3;
        const y = decay[j];
        const e = Math.exp(-y * step);
        for (let i = 0; i < 3; i++) {
          const j1 = velR[v + i] + offR[v + i] * y;
          offR[v + i] = e * (offR[v + i] + j1 * step);
          velR[v + i] = e * (velR[v + i] - j1 * y * step);
        }
        qturn(offR, v, srcR, o, outR, o);
        bones[j].quaternion.set(outR[o], outR[o + 1], outR[o + 2], outR[o + 3]);
        written[j] = 1;
        if (active[j] === 0) since[j] += step;
        for (let i = 0; i < 4; i++) {
          prev2R[o + i] = prevR[o + i];
          prevR[o + i] = outR[o + i];
        }
      }
      if (step > 1e-5) prevDt = step;

      // ---- the end of a play that is neither looped nor held: it lets go, and says so
      if (ended) {
        release();
        const told = layer.onDone;
        if (told !== null) told();
      }
    },
  };
  return layer;
}
