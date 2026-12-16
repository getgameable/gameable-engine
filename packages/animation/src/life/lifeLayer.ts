/**
 * lifeLayer — the life on a rig: a layer of its own between the body base and the head aim.
 *
 * Every frame, after the mixer has posed the bones and before the animator reads them, it
 * lays the model's numbers ({@link LifeModel}) over the pose as small turns in the
 * character's own frame, on the joints the rig names for it ({@link LifeJointNames}):
 *
 * - the breath on the middle of the spine, the chest, both collar bones and the head, and
 *   the slow sway at the base of the spine;
 * - the shift of weight and the wander of standing as the pelvis' travel and turn, the
 *   spine taking the pelvis' roll back out, and BOTH FEET KEPT WHERE THE POSE PUT THEM by a
 *   two-joint solve of each leg (the knee bends about its own hinge, one way only, the sole
 *   stays flat), so the hips move over planted feet, never the feet under the hips;
 * - the postures (the head's tilt and nods, the chest's lean, the hip's roll);
 * - the look: the head's turn shared down the neck, the body's turn on the chest, the eyes
 *   into the animator's gaze;
 * - the package's holds last: a held joint goes back to its rest under everything.
 *
 * Additive on whatever plays: a walk or a wave keeps its motion, the weight shift and the
 * feet's hold fade with the base idle's weight, the breath and a little of the head's life
 * stay. Off by a game's choice (`setOn(false)` or the setting's `on: false`): then the layer
 * writes nothing and the animator's own head aim is back in charge.
 *
 * Allocation-free after construction: the rig walk, the solves and the transports reuse
 * scratch objects.
 */
import { type Object3D, Quaternion, Vector3 } from 'three/webgpu';

import {
  GestureArms,
  SOMA_GESTURE_JOINTS,
  type GestureClips,
  type GestureJointNames,
} from './gestureClips';
import { LifeModel, type Dir, type LifeIn, type LifeOut, type LifeState } from './lifeModel';
import { lookSharesOf, type LifeSetting, type LookShares } from './lifeSetting';
import type { GestureNow } from './talkGestures';

/** One leg the life keeps planted: the thigh, the shin and the foot, by bone name. */
export interface LegNames {
  thigh: string;
  shin: string;
  foot: string;
}

/** What a rig calls the joints the life lays itself on. */
export interface LifeJointNames {
  /** The pelvis: where the weight shift travels. */
  hips: string;
  /** The base of the spine: the sway and the hip's roll. */
  spineLow: string;
  /** The middle of the spine: the breath's lower half and the chest's lean. */
  spineMid: string;
  /** The chest: the breath's upper half and the body's turn toward the look. */
  chest: string;
  /** The two collar bones, left then right. */
  clavicles: readonly [string, string];
  /** The joints a turn of the head is shared over, and each one's share (they should sum to 1). */
  neck: readonly (readonly [string, number])[];
  /** The head. */
  head: string;
  /** The two eye joints, when the rig has them: where the look is measured from. */
  eyes?: readonly [string, string];
  /** The legs the feet's hold solves. */
  legs: readonly LegNames[];
}

/** SOMA's skeleton (`aosrig-v2`): the studio's split of a head turn (head 0.65, Neck2 0.2, Neck1 0.15). */
export const SOMA_LIFE_JOINTS: LifeJointNames = Object.freeze({
  hips: 'Hips',
  spineLow: 'Spine1',
  spineMid: 'Spine2',
  chest: 'Chest',
  clavicles: ['LeftShoulder', 'RightShoulder'] as const,
  neck: Object.freeze([
    Object.freeze(['Neck1', 0.15] as const),
    Object.freeze(['Neck2', 0.2] as const),
    Object.freeze(['Head', 0.65] as const),
  ]),
  head: 'Head',
  eyes: ['LeftEye', 'RightEye'] as const,
  legs: Object.freeze([
    Object.freeze({ thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot' }),
    Object.freeze({ thigh: 'RightLeg', shin: 'RightShin', foot: 'RightFoot' }),
  ]),
});

/** Options for {@link createLifeLayer}. */
export interface LifeLayerOptions {
  /** The rig root: the character's own frame (+Z forward, +Y up), the bones under it. */
  root: Object3D;
  /** The joints, by this rig's names. */
  joints: LifeJointNames;
  /** The character's Life setting. */
  setting: LifeSetting;
  /** Joints the package holds at their rest under every clip (`holds.joints`), or none. */
  holds?: readonly string[];
  /** The seed of every choice the model makes. */
  seed?: number;
  /** The base clip whose weight says how much the life has the body (default `idle`). */
  idleClip?: string;
  /** The joints the talking gestures lay on, by this rig's names (default SOMA's). */
  gestureJoints?: GestureJointNames;
}

/** What `update` needs from the frame. */
export interface LifeUpdateContext {
  /** Seconds since the last update. */
  dt: number;
  /** A world point to look at, or null. */
  lookAt: readonly [number, number, number] | null;
  /** The camera, looked at when nothing else is; null for nobody. */
  camera: Object3D | null;
  /** The base layer's weights by clip name, this frame. */
  baseWeights: ReadonlyMap<string, number>;
  /** The animator's gaze buffer (`[pitchL, yawL, pitchR, yawR]`, radians), written when the life owns the look. */
  gaze: Float32Array;
  /** The character is walking. */
  walking: boolean;
}

/** Where the character's pelvis and feet are this frame, in the rig's own frame (metres). */
export interface LifeMeasures {
  hipsX: number;
  hipsY: number;
  hipsZ: number;
  leftFootY: number;
  rightFootY: number;
  /** How far each foot is from where the pose put it before the life moved the pelvis (metres). */
  footSlip: number;
}

/** The life on a rig. */
export interface LifeLayer {
  /** The model behind it (a measurement reads its counts). */
  readonly model: LifeModel;
  /** The setting in force. */
  readonly setting: LifeSetting;
  /** Whether the layer writes anything: the game's switch AND the setting's `on`. */
  readonly on: boolean;
  /** Where the pelvis and the feet are, after the last update. */
  readonly measures: LifeMeasures;
  /** The look's target this frame. */
  readonly target: LifeOut['target'];
  /** A game's switch: off, the layer writes nothing and the animator's own head aim is back. */
  setOn(on: boolean): void;
  /** A new setting (a page's Calm / Natural / Lively), in force from the next frame. */
  setSetting(setting: LifeSetting): void;
  /** The conversation's state and the voice's loudness (0..1), from the host. */
  setState(state: LifeState, voice?: number): void;
  /**
   * The talking clips (the studio's `talking_a/b/c`, read by `readGestureClips`): until they are
   * here no talking gesture is laid.
   */
  setGestureClips(clips: GestureClips): void;
  /**
   * The talking gesture of this moment (`TalkGestures.now()`, planned from the voice and the
   * words), laid on the upper body this frame at its amount; null: the arms at rest. A clip that
   * has the body (the base idle's weight below 1) takes it away by as much.
   */
  setGesture(now: GestureNow | null): void;
  /** How much of a talking gesture was laid last frame, 0..1 (a measurement reads it). */
  readonly gestureAmount: number;
  /** Whether the layer owns the look this frame (on, with a target): the head aim parks. */
  ownsAim(): boolean;
  /** The blink channel's gate: 0 when the setting says the character does not blink. */
  blinkGate(): number;
  /**
   * Take last frame's writing off the bones the mixer did not write since. `update` does it
   * itself; an animator with a layer under the life calls it first, before that layer's own.
   */
  restore(): void;
  /** Lay the life over the posed bones. */
  update(context: LifeUpdateContext): void;
}

const DEG = Math.PI / 180;
/** The studio's eye point when a rig has no eye joints: a little above the head joint. */
const EYE_ABOVE_HEAD = 0.09;
/**
 * The knee's hinge: how much the remembered axis counts beside the pose's own reading (as
 * the sine of a bend), the bend from which a knee teaches the axis (the sine of 15
 * degrees), and the seconds the axis takes to follow it.
 */
const HINGE_KEEP = 0.2;
const HINGE_CLEAR = 0.26;
const HINGE_LEARN_S = 0.25;

/**
 * Create the life on a rig.
 *
 * @param options See {@link LifeLayerOptions}.
 * @returns The layer.
 *
 * @example
 * ```ts
 * import { createLifeLayer, readLifeSetting, SOMA_LIFE_JOINTS } from 'gameable/animation';
 *
 * const life = createLifeLayer({
 *   root: rigRoot,
 *   joints: SOMA_LIFE_JOINTS,
 *   setting: readLifeSetting(descriptor.life),
 *   holds: ['LeftShoulder', 'LeftArm'],
 * });
 * const animator = createAnimator({ root: rigRoot, expressionSpace: { kind: 'arkit52', dim: 52 }, life });
 * ```
 */
export function createLifeLayer(options: LifeLayerOptions): LifeLayer {
  const root = options.root;
  const J = options.joints;
  const idleClip = options.idleClip ?? 'idle';
  let setting = options.setting;
  let shares: LookShares = lookSharesOf(setting);
  let switchedOn = true;
  let state: LifeState = 'idle';
  let voice = 0;
  const model = new LifeModel(options.seed ?? 1);

  // ---- the bones, in parents-first order, and their rig-space frames
  const bones: Object3D[] = [];
  const parentOf: number[] = [];
  const byName = new Map<string, number>();
  const collect = (node: Object3D, parent: number): void => {
    for (const child of node.children) {
      const i = bones.length;
      bones.push(child);
      parentOf.push(parent);
      if (!byName.has(child.name)) byName.set(child.name, i);
      collect(child, i);
    }
  };
  collect(root, -1);
  const N = bones.length;
  const rot = Array.from({ length: N }, () => new Quaternion());
  const pos = Array.from({ length: N }, () => new Vector3());
  /** The rest local rotation of every bone, read once: what the holds go back to. */
  const restLocal = bones.map((b) => b.quaternion.clone());
  const index = (name: string): number => byName.get(name) ?? -1;

  const hips = index(J.hips);
  const spineLow = index(J.spineLow);
  const spineMid = index(J.spineMid);
  const chest = index(J.chest);
  const clavL = index(J.clavicles[0]);
  const clavR = index(J.clavicles[1]);
  const head = index(J.head);
  const eyeL = J.eyes ? index(J.eyes[0]) : -1;
  const eyeR = J.eyes ? index(J.eyes[1]) : -1;
  const neck = J.neck.map(([name, share]) => [index(name), share] as const).filter(([i]) => i >= 0);
  const legs = J.legs
    .map((l) => ({ thigh: index(l.thigh), shin: index(l.shin), foot: index(l.foot) }))
    .filter(
      (l) =>
        l.thigh >= 0 &&
        l.shin >= 0 &&
        l.foot >= 0 &&
        parentOf[l.shin] === l.thigh &&
        parentOf[l.foot] === l.shin,
    );
  const held = (options.holds ?? []).map(index).filter((i) => i >= 0);
  // The talking gestures' joints (the trunk and both arms), read while the bones stand at rest.
  const gestureArms = new GestureArms(root, options.gestureJoints ?? SOMA_GESTURE_JOINTS);
  const gestureBones = gestureArms.bones.map((b) => bones.indexOf(b)).filter((i) => i >= 0);
  let gesture: GestureNow | null = null;

  /** What the life turns each bone by this frame: the character-frame axis turns, collected per bone. */
  const turnOf = new Map<number, { yaw: number; pitch: number; roll: number }>();
  for (const i of [spineLow, spineMid, chest, clavL, clavR, head, ...neck.map(([i]) => i)])
    if (i >= 0 && !turnOf.has(i)) turnOf.set(i, { yaw: 0, pitch: 0, roll: 0 });
  /**
   * Every bone the life writes, with what it last wrote and what was under it. A bone the
   * mixer did not touch since (every action stopped, or a clip that never names it) still
   * holds last frame's life, not a pose; it is put back before this frame's is laid, so
   * nothing accumulates.
   */
  const touched: number[] = [];
  for (const i of [
    hips,
    ...turnOf.keys(),
    ...legs.flatMap((l) => [l.thigh, l.shin, l.foot]),
    ...held,
    ...gestureBones,
  ])
    if (i >= 0 && !touched.includes(i)) touched.push(i);
  const baseQ = new Map(touched.map((i) => [i, new Quaternion()] as const));
  const appliedQ = new Map(touched.map((i) => [i, new Quaternion(NaN, NaN, NaN, NaN)] as const));
  const hipsBase = new Vector3();
  const hipsApplied = new Vector3(NaN, NaN, NaN);

  // ---- scratch
  const UP = new Vector3(0, 1, 0);
  const RIGHT = new Vector3(1, 0, 0);
  const FWD = new Vector3(0, 0, 1);
  const q = new Quaternion();
  const q2 = new Quaternion();
  const delta = new Quaternion();
  const v = new Vector3();
  const v2 = new Vector3();
  const v3 = new Vector3();
  const rootInverse = new Quaternion();
  const eye = new Vector3();
  const target = new Vector3();
  const footPos = legs.map(() => new Vector3());
  const footRot = legs.map(() => new Quaternion());
  const kneePos = legs.map(() => new Vector3());
  /**
   * Per leg: the knee's hinge axis this frame (rig space), and the axis remembered in the
   * thigh's own frame. A standing leg is nearly straight, and a straight leg says nothing
   * about which way its knee points: read from where the knee stands against the line from
   * the hip to the foot, its side is noise, and the knee flips when the pelvis' shift moves
   * that line across it. The hinge is read off the pose while the leg is clearly bent and
   * remembered for when it is not (the same rule as the feet's layer, `footPlant.ts`).
   */
  const hinge = legs.map(() => new Vector3());
  const hingeKept = legs.map(() => new Vector3());
  const look: Dir = { yaw: 0, pitch: 0 };
  const input: LifeIn = {
    dt: 0,
    state: 'idle',
    voice: 0,
    clip: 0,
    look: null,
    walking: false,
    shares,
  };
  const measures: LifeMeasures = {
    hipsX: 0,
    hipsY: 0,
    hipsZ: 0,
    leftFootY: 0,
    rightFootY: 0,
    footSlip: 0,
  };
  let lastTarget: LifeOut['target'] = 'none';

  /**
   * The rig-space frame of bone `i` from its parent's (the parents come first).
   *
   * @param i The bone.
   */
  function place(i: number): void {
    const b = bones[i];
    const p = parentOf[i];
    if (p < 0) {
      rot[i].copy(b.quaternion);
      pos[i].copy(b.position);
      return;
    }
    rot[i].copy(rot[p]).multiply(b.quaternion);
    pos[i].copy(b.position).applyQuaternion(rot[p]).add(pos[p]);
  }

  // The hinges as the rig stands now (at rest): a knee bends forward, about the rig's own
  // left-to-right axis, until a clearly bent leg says its axis better.
  for (let i = 0; i < N; i++) place(i);
  for (let k = 0; k < legs.length; k++)
    hingeKept[k].set(1, 0, 0).applyQuaternion(q.copy(rot[legs[k].thigh]).invert());

  /**
   * Turn bone `i` about a character-frame axis, on top of its pose: the turn is transported
   * into the bone's parent frame and pre-multiplied. The parent's frame must be current.
   *
   * @param i The bone.
   * @param axis The character-frame axis (unit).
   * @param radians The angle.
   */
  function turnAbout(i: number, axis: Vector3, radians: number): void {
    if (Math.abs(radians) < 1e-7) return;
    const p = parentOf[i];
    q.setFromAxisAngle(axis, radians);
    if (p < 0) {
      bones[i].quaternion.premultiply(q);
      return;
    }
    delta.copy(rot[p]).invert().multiply(q).multiply(rot[p]);
    bones[i].quaternion.premultiply(delta);
  }

  /**
   * Turn bone `i` so that the rig-space direction from it to `from` points to `to`.
   *
   * @param i The bone.
   * @param from A point below the bone (its child's place), rig space.
   * @param to Where that point should be, rig space.
   */
  function swing(i: number, from: Vector3, to: Vector3): void {
    v2.copy(from).sub(pos[i]);
    v3.copy(to).sub(pos[i]);
    if (v2.lengthSq() < 1e-10 || v3.lengthSq() < 1e-10) return;
    v2.normalize();
    v3.normalize();
    q2.setFromUnitVectors(v2, v3);
    const p = parentOf[i];
    if (p < 0) bones[i].quaternion.premultiply(q2);
    else {
      delta.copy(rot[p]).invert().multiply(q2).multiply(rot[p]);
      bones[i].quaternion.premultiply(delta);
    }
    place(i);
  }

  /**
   * Solve one leg so its foot returns to `footAt` with the rotation `footQ`, the knee
   * staying in the plane it was in.
   *
   * @param k The leg's index.
   */
  function plant(k: number): void {
    const leg = legs[k];
    place(leg.thigh);
    place(leg.shin);
    place(leg.foot);
    const A = pos[leg.thigh];
    const B = pos[leg.shin];
    const C = pos[leg.foot];
    const l1 = A.distanceTo(B);
    const l2 = B.distanceTo(C);
    if (l1 < 1e-6 || l2 < 1e-6) return;
    const T = footPos[k];
    v.copy(T).sub(A);
    const dist = Math.min(v.length(), (l1 + l2) * 0.9995);
    if (dist < 1e-6) return;
    v.normalize();
    // The knee's side: off the thigh-to-foot line, at right angles to the knee's hinge.
    v3.copy(hinge[k]).addScaledVector(v, -hinge[k].dot(v));
    if (v3.lengthSq() < 1e-10) {
      // (no hinge to go by: where the knee was before the pelvis moved)
      v2.copy(kneePos[k]).sub(A);
      v2.addScaledVector(v, -v2.dot(v));
      if (v2.lengthSq() < 1e-10) v2.copy(FWD).addScaledVector(v, -FWD.dot(v));
    } else v2.crossVectors(v, v3);
    v2.normalize();
    const cosA = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist);
    const along = l1 * Math.max(-1, Math.min(1, cosA));
    const up = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    // The knee's new place, then the thigh toward it and the shin toward the foot.
    v3.copy(A).addScaledVector(v, along).addScaledVector(v2, up);
    swing(leg.thigh, B, v3);
    place(leg.shin);
    place(leg.foot);
    v3.copy(A).addScaledVector(v, dist);
    swing(leg.shin, pos[leg.foot], v3);
    place(leg.foot);
    // The sole as the pose had it.
    bones[leg.foot].quaternion.copy(rot[leg.shin]).invert().multiply(footRot[k]);
    place(leg.foot);
  }

  /**
   * Where the person (or the look target) is from the face, in the character's frame.
   *
   * @param context The frame.
   * @returns Whether there is a target; the direction is in `look`.
   */
  function resolveLook(context: LifeUpdateContext): boolean {
    if (context.lookAt !== null)
      target.set(context.lookAt[0], context.lookAt[1], context.lookAt[2]);
    else if (context.camera !== null) context.camera.getWorldPosition(target);
    else return false;
    // Into the rig's frame: the character's own facing is in its parents.
    root.worldToLocal(target);
    if (eyeL >= 0 && eyeR >= 0) eye.copy(pos[eyeL]).add(pos[eyeR]).multiplyScalar(0.5);
    else if (head >= 0) eye.copy(pos[head]).addScaledVector(UP, EYE_ABOVE_HEAD);
    else eye.set(0, 1.5, 0);
    const dx = target.x - eye.x;
    const dy = target.y - eye.y;
    const dz = target.z - eye.z;
    look.yaw = Math.atan2(dx, dz) / DEG;
    look.pitch = Math.atan2(dy, Math.hypot(dx, dz)) / DEG;
    // The target pitch is measured from the face's rest direction.
    if (setting.restPitch) look.pitch += setting.restPitch;
    return true;
  }

  const layer: LifeLayer = {
    model,
    get setting() {
      return setting;
    },
    get on() {
      return switchedOn && setting.on;
    },
    measures,
    get target() {
      return lastTarget;
    },
    setOn(on) {
      switchedOn = on;
    },
    setSetting(next) {
      setting = next;
      shares = lookSharesOf(next);
      input.shares = shares;
    },
    setState(next, loudness = 0) {
      state = next;
      voice = Math.min(1, Math.max(0, loudness));
    },
    setGestureClips(clips) {
      gestureArms.setClips(clips);
    },
    setGesture(now) {
      gesture = now;
    },
    get gestureAmount() {
      return gestureArms.last;
    },
    ownsAim() {
      return switchedOn && setting.on && lastTarget !== 'none';
    },
    blinkGate() {
      return switchedOn && setting.on && setting.blink ? 1 : 0;
    },
    restore() {
      for (const i of touched) {
        const b = bones[i];
        const applied = appliedQ.get(i) as Quaternion;
        if (b.quaternion.equals(applied)) b.quaternion.copy(baseQ.get(i) as Quaternion);
      }
      if (hips >= 0 && bones[hips].position.equals(hipsApplied))
        bones[hips].position.copy(hipsBase);
    },
    update(context) {
      // A bone the mixer did not write since the life last did goes back under it first.
      layer.restore();
      // The pose as the mixer left it: every frame, and the feet where it put them.
      for (let i = 0; i < N; i++) place(i);
      for (const i of touched) (baseQ.get(i) as Quaternion).copy(bones[i].quaternion);
      if (hips >= 0) hipsBase.copy(bones[hips].position);
      for (let k = 0; k < legs.length; k++) {
        footPos[k].copy(pos[legs[k].foot]);
        footRot[k].copy(rot[legs[k].foot]);
        kneePos[k].copy(pos[legs[k].shin]);
        // The knee's hinge: the pose's own reading (the thigh across the shin, as long as
        // the sine of the bend) beside the one remembered; never bent the other way.
        const thigh = legs[k].thigh;
        v2.copy(kneePos[k]).sub(pos[thigh]);
        v3.copy(footPos[k]).sub(kneePos[k]);
        const lengths = v2.length() * v3.length();
        hinge[k].crossVectors(v2, v3);
        if (lengths > 1e-10) hinge[k].multiplyScalar(1 / lengths);
        else hinge[k].set(0, 0, 0);
        v.copy(hingeKept[k]).applyQuaternion(rot[thigh]);
        const along = hinge[k].dot(v);
        if (along > HINGE_CLEAR && context.dt > 0) {
          v2.copy(hinge[k]).normalize().applyQuaternion(q.copy(rot[thigh]).invert());
          hingeKept[k].lerp(v2, 1 - Math.exp(-context.dt / HINGE_LEARN_S)).normalize();
        }
        hinge[k].addScaledVector(v, Math.max(0, along) - along + HINGE_KEEP).normalize();
      }
      if (!(switchedOn && setting.on)) {
        lastTarget = 'none';
        gestureArms.last = 0;
        applyHolds();
        measure();
        return;
      }
      const idleWeight = context.baseWeights.get(idleClip) ?? 0;
      input.dt = context.dt;
      input.state = state;
      input.voice = voice;
      input.clip = Math.min(1, Math.max(0, 1 - idleWeight));
      input.look = resolveLook(context) ? look : null;
      input.restPitch = setting.restPitch;
      input.walking = context.walking;
      input.shares = shares;
      input.head = state === 'speaking' && gesture !== null ? gesture.head : 1;
      const o = model.step(input);
      lastTarget = o.target;

      // The turns per joint, in degrees about the character's axes.
      for (const t of turnOf.values()) t.yaw = t.pitch = t.roll = 0;
      const add = (i: number, yaw: number, pitch: number, roll: number): void => {
        const t = turnOf.get(i);
        if (t === undefined) return;
        t.yaw += yaw;
        t.pitch += pitch;
        t.roll += roll;
      };
      // As the studio lays them (talkLife.ts, rigPose.ts): the base of the spine takes the
      // pelvis' roll back out (a little more than all of it) and its yaw; the middle of the
      // spine carries the conversation's lean (+ toward the listener: a turn of + about the
      // right axis, so it enters as - pitch here) and the body's turn toward the look.
      const P = o.pelvis;
      add(spineLow, -P.yaw, 0, o.spineSway + o.hipRoll - P.roll * 1.15);
      add(spineMid, o.chestYaw, o.chestBreath - o.chestPitch, 0);
      add(chest, 0, o.chestBreath, 0);
      add(clavL, 0, 0, o.clavBreath);
      add(clavR, 0, 0, -o.clavBreath);
      for (const [i, share] of neck)
        add(i, o.head.yaw * share, o.head.pitch * share, o.headRoll * share);
      add(head, 0, o.headBreath + o.headPitch, 0);

      // The pelvis' travel and turn, in its parent's frame (the studio's `stand`: the turn
      // about up by its yaw, about forward by its roll, about right by its pitch).
      if (hips >= 0) {
        const b = bones[hips];
        const p = parentOf[hips];
        v.set(P.side / 1000, P.up / 1000, P.fwd / 1000);
        if (p >= 0) v.applyQuaternion(rootInverse.copy(rot[p]).invert());
        b.position.add(v);
        turnAbout(hips, UP, P.yaw * DEG);
        turnAbout(hips, FWD, P.roll * DEG);
        turnAbout(hips, RIGHT, P.pitch * DEG);
      }
      // Every joint's turns, top down, each parent's frame current before its children.
      for (let i = 0; i < N; i++) {
        const t = turnOf.get(i);
        if (t !== undefined) {
          turnAbout(i, UP, t.yaw * DEG);
          turnAbout(i, RIGHT, -t.pitch * DEG);
          turnAbout(i, FWD, t.roll * DEG);
        }
        place(i);
      }
      // The talking gesture of the moment on the upper body, only while the character speaks (the
      // studio's `beats`: a stretch of a talking clip at the gesture's amount); a clip that has the
      // body (the idle's weight below 1) takes it away by as much.
      gestureArms.lay(state === 'speaking' ? gesture : null, Math.min(1, Math.max(0, idleWeight)));
      if (gestureArms.last > 0) for (const i of gestureBones) place(i);
      // The feet back where the pose put them.
      for (let k = 0; k < legs.length; k++) plant(k);
      // The eyes.
      const g = context.gaze;
      g[0] = o.eyes.pitch * DEG;
      g[1] = o.eyes.yaw * DEG;
      g[2] = o.eyes.pitch * DEG;
      g[3] = o.eyes.yaw * DEG;
      applyHolds();
      measure();
    },
  };

  /** The held joints back to their rest, the last thing on the way out. */
  function applyHolds(): void {
    for (const i of held) bones[i].quaternion.copy(restLocal[i]);
  }

  /** Where the pelvis and the feet ended up, for a measurement; and what was written, for next frame. */
  function measure(): void {
    for (const i of touched) (appliedQ.get(i) as Quaternion).copy(bones[i].quaternion);
    if (hips >= 0) hipsApplied.copy(bones[hips].position);
    for (let i = 0; i < N; i++) place(i);
    if (hips >= 0) {
      measures.hipsX = pos[hips].x;
      measures.hipsY = pos[hips].y;
      measures.hipsZ = pos[hips].z;
    }
    let slip = 0;
    for (let k = 0; k < legs.length; k++) {
      const y = pos[legs[k].foot].y;
      if (k === 0) measures.leftFootY = y;
      else if (k === 1) measures.rightFootY = y;
      slip = Math.max(slip, pos[legs[k].foot].distanceTo(footPos[k]));
    }
    measures.footSlip = slip;
  }

  return layer;
}
