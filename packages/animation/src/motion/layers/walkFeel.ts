/**
 * walkFeel — the feel pass's part on the BODY of a character sent to a spot: what
 * `createDirectedWalk` asks of the head, the chest and the lean ({@link DirectedWalk.body})
 * laid on the bones over the takes, each on a spring of its own, so the parts move in the
 * order a person's do and nothing stops dead.
 *
 * - **the head leads, the chest follows, the hips come last.** The head's turn toward the
 *   spot (or toward where a turn on the spot will have it face) is followed with a
 *   half-life of 0.12 s, the chest's with 0.26 s; the hips are the walk's own steering,
 *   whose turn rate comes on no faster than a limit. As the hips come round, the angle left to the spot shrinks
 *   and the head and chest come back over them.
 * - **a run leans into its curve.** The whole body rolls about the line on the floor under
 *   it (the hips turned and moved together, so the feet stay at the floor's height to
 *   within the roll times half their width), on a spring that rings a little: the lean
 *   comes off a curve past upright by about a sixth of what it was and settles.
 * - **the chest settles after the hips.** While the body comes back over its feet after an
 *   arrival, the chest stays behind the hips' move, passes them a little and rests: a tilt
 *   of the spine only, so the feet are not moved by it.
 *
 * The springs are the life layer's (`springTo`, and the same let ring: `springRing`). It
 * writes after the takes and under the life; with nothing asked and its springs at rest it
 * writes nothing at all. Allocation-free after construction.
 */
import { type Object3D, Quaternion, Vector3 } from 'three/webgpu';

import { SOMA_LIFE_JOINTS, type LifeJointNames } from '../../life/lifeLayer';
import { springRing, springTo, type Sprung } from '../../life/lifeModel';
import { WALK_BODY } from '../directedWalk';

/** The numbers of the feel pass's part on the body, in one place. */
export const WALK_FEEL_BODY = Object.freeze({
  /** The head follows what is asked of it with this half-life, seconds; the chest with the second. */
  headHalfLifeS: 0.12,
  chestHalfLifeS: 0.26,
  /** The lean's spring: cycles a second, and its damping (0.5: it passes its target by 16 % of the way come). */
  leanHertz: 1.3,
  leanDamping: 0.5,
  /** The chest over the hips as they settle: its spring, the share of its lag that is shown, and the most the spine tilts, radians. */
  restHertz: 1.5,
  restDamping: 0.45,
  restShare: 0.1,
  restMost: (3 * Math.PI) / 180,
  /** Under this (radians, and radians a second) a spring is at rest. */
  still: 1e-5,
});

/** Where each number of {@link WalkFeelLayer.values} is. */
export const WALK_FEEL_VALUES = Object.freeze({
  head: 0,
  chest: 1,
  lean: 2,
  /** The spine's tilt as the chest settles after the hips: forward (+), and to the left (+). */
  pitch: 3,
  roll: 4,
  numbers: 5,
});

/** Options for {@link createWalkFeelLayer}. */
export interface WalkFeelLayerOptions {
  /** The character's rig: the bones are found under it by name. */
  root: Object3D;
  /** What the rig calls its joints. Default: SOMA's. */
  joints?: LifeJointNames;
}

/** The feel pass on a character's body. */
export interface WalkFeelLayer {
  /** Whether it writes. Off, what it had on the body comes off on its springs, then nothing. */
  on: boolean;
  /** What is asked of the body: a walk's {@link DirectedWalk.body}, or null for nothing. */
  from: Float32Array | null;
  /** What is on the body now ({@link WALK_FEEL_VALUES}): radians. */
  readonly values: Float32Array;
  /**
   * Every frame, after the takes have written the pose and before the life: steps the
   * springs and lays them on the bones.
   *
   * @param dt Seconds.
   */
  update(dt: number): void;
  /** Take its writing off the bones again (before the mixer writes the next frame). */
  restore(): void;
  /** Its springs to rest at once (a character moved somewhere else). */
  reset(): void;
}

const AXIS_X = new Vector3(1, 0, 0);
const AXIS_Y = new Vector3(0, 1, 0);
const AXIS_Z = new Vector3(0, 0, 1);

/**
 * Make the feel pass's layer for a character.
 *
 * @param options See {@link WalkFeelLayerOptions}.
 * @returns The layer.
 *
 * @example
 * ```ts
 * import { createDirectedWalk, createWalkFeelLayer } from 'gameable/animation';
 *
 * const walk = createDirectedWalk({ motion, feel: true });
 * const feel = createWalkFeelLayer({ root: rig });
 * feel.from = walk.body;
 * // every frame: restore before the mixer, update after the motion layer
 * feel.restore();
 * feel.update(dt);
 * ```
 */
export function createWalkFeelLayer(options: WalkFeelLayerOptions): WalkFeelLayer {
  const root = options.root;
  const J = options.joints ?? SOMA_LIFE_JOINTS;
  const find = (name: string): Object3D | null => root.getObjectByName(name) ?? null;
  const hips = find(J.hips);
  const spine = [find(J.spineLow), find(J.spineMid), find(J.chest)].filter(
    (b): b is Object3D => b !== null,
  );
  const neck: { bone: Object3D; share: number }[] = [];
  for (const [name, share] of J.neck) {
    const bone = find(name);
    if (bone !== null) neck.push({ bone, share });
  }
  // (how far the chest is above the hips: what a lag of the chest is a tilt of)
  let tall = 0;
  for (const b of spine) tall += b.position.length();
  if (!(tall > 0.1)) tall = 0.4;

  const head: Sprung = { x: 0, v: 0 };
  const chest: Sprung = { x: 0, v: 0 };
  const lean: Sprung = { x: 0, v: 0 };
  const restX: Sprung = { x: 0, v: 0 };
  const restZ: Sprung = { x: 0, v: 0 };
  let settling = false;
  const values = new Float32Array(WALK_FEEL_VALUES.numbers);

  // ---- what was written, and what was under it (see `restore`)
  const touched: Object3D[] = [];
  const baseQ: Quaternion[] = [];
  const appliedQ: Quaternion[] = [];
  const all = [...(hips !== null ? [hips] : []), ...spine, ...neck.map((n) => n.bone)];
  for (let i = 0; i < all.length; i++) {
    baseQ.push(new Quaternion());
    appliedQ.push(new Quaternion());
  }
  const hipsBase = new Vector3();
  const hipsApplied = new Vector3();
  let hipsMoved = false;

  const P = new Quaternion();
  const Pi = new Quaternion();
  const R = new Quaternion();
  const R2 = new Quaternion();
  const origin = new Vector3();
  const v = new Vector3();

  /**
   * A bone's parent against the rig: its turn into `P`, and where it is into `origin`.
   *
   * @param bone The bone.
   */
  function frame(bone: Object3D): void {
    P.identity();
    origin.set(0, 0, 0);
    let p = bone.parent;
    while (p !== null && p !== root) {
      P.premultiply(p.quaternion);
      origin.applyQuaternion(p.quaternion).add(p.position);
      p = p.parent;
    }
  }

  /**
   * Turn a bone by a turn stated in the rig's own axes, and remember it for `restore`.
   *
   * @param bone The bone.
   * @param turn The turn, about the rig's axes.
   */
  function turnBone(bone: Object3D, turn: Quaternion): void {
    const i = all.indexOf(bone);
    if (!touched.includes(bone)) {
      baseQ[i].copy(bone.quaternion);
      touched.push(bone);
    }
    frame(bone);
    Pi.copy(P).invert();
    bone.quaternion.premultiply(P).premultiply(turn).premultiply(Pi);
    appliedQ[i].copy(bone.quaternion);
  }

  const layer: WalkFeelLayer = {
    on: true,
    from: null,
    values,
    restore() {
      for (const bone of touched) {
        const i = all.indexOf(bone);
        if (bone.quaternion.equals(appliedQ[i])) bone.quaternion.copy(baseQ[i]);
      }
      touched.length = 0;
      if (hipsMoved && hips !== null && hips.position.equals(hipsApplied))
        hips.position.copy(hipsBase);
      hipsMoved = false;
    },
    reset() {
      head.x = head.v = chest.x = chest.v = lean.x = lean.v = 0;
      restX.x = restX.v = restZ.x = restZ.v = 0;
      settling = false;
      values.fill(0);
    },
    update(dt) {
      layer.restore();
      const B = WALK_FEEL_BODY;
      const t = layer.on ? layer.from : null;
      const toHead = t !== null ? t[WALK_BODY.head] : 0;
      const toChest = t !== null ? t[WALK_BODY.chest] : 0;
      const toLean = t !== null ? t[WALK_BODY.lean] : 0;
      const atX = t !== null ? t[WALK_BODY.restX] : 0;
      const atZ = t !== null ? t[WALK_BODY.restZ] : 0;
      const settles = t !== null && t[WALK_BODY.settling] > 0;
      // (the chest begins where the hips are: it is their MOVE it comes after)
      if (settles && !settling) {
        restX.x = atX;
        restZ.x = atZ;
        restX.v = restZ.v = 0;
      }
      settling = settles;
      const quiet =
        toHead === 0 &&
        toChest === 0 &&
        toLean === 0 &&
        atX === 0 &&
        atZ === 0 &&
        Math.abs(head.x) < B.still &&
        Math.abs(head.v) < B.still &&
        Math.abs(chest.x) < B.still &&
        Math.abs(chest.v) < B.still &&
        Math.abs(lean.x) < B.still &&
        Math.abs(lean.v) < B.still &&
        Math.abs(restX.x) < B.still &&
        Math.abs(restX.v) < B.still &&
        Math.abs(restZ.x) < B.still &&
        Math.abs(restZ.v) < B.still;
      if (quiet) {
        // At rest with nothing asked: nothing is written, and the pose under it is untouched.
        if (values[0] !== 0 || values[1] !== 0 || values[2] !== 0 || values[3] !== 0) layer.reset();
        values.fill(0);
        return;
      }
      springTo(head, toHead, dt, B.headHalfLifeS);
      springTo(chest, toChest, dt, B.chestHalfLifeS);
      springRing(lean, toLean, dt, B.leanHertz, B.leanDamping);
      springRing(restX, atX, dt, B.restHertz, B.restDamping);
      springRing(restZ, atZ, dt, B.restHertz, B.restDamping);
      const clampTilt = (x: number): number => Math.min(B.restMost, Math.max(-B.restMost, x));
      // (the chest against the hips, as a tilt of the spine: ahead of them is a tilt forward)
      const pitch = clampTilt((B.restShare * (restZ.x - atZ)) / tall);
      const roll = clampTilt((B.restShare * (restX.x - atX)) / tall);
      values[WALK_FEEL_VALUES.head] = head.x;
      values[WALK_FEEL_VALUES.chest] = chest.x;
      values[WALK_FEEL_VALUES.lean] = lean.x;
      values[WALK_FEEL_VALUES.pitch] = pitch;
      values[WALK_FEEL_VALUES.roll] = roll;

      // The lean: the whole body about the line on the floor under it (+ to its left: the
      // top of the body toward +x, a turn of minus that about the way it faces).
      if (hips !== null && lean.x !== 0) {
        R.setFromAxisAngle(AXIS_Z, -lean.x);
        frame(hips);
        // (where the hips are against the rig, turned about the floor line, and back)
        v.copy(hips.position).applyQuaternion(P).add(origin).applyQuaternion(R).sub(origin);
        Pi.copy(P).invert();
        v.applyQuaternion(Pi);
        hipsBase.copy(hips.position);
        hips.position.copy(v);
        hipsApplied.copy(hips.position);
        hipsMoved = true;
        turnBone(hips, R);
      }
      // The spine: the chest's turn shared over its joints, and the tilt on the lowest.
      const twist = spine.length > 0 ? chest.x / spine.length : 0;
      for (let i = 0; i < spine.length; i++) {
        R.setFromAxisAngle(AXIS_Y, twist);
        if (i === 0 && (pitch !== 0 || roll !== 0)) {
          R2.setFromAxisAngle(AXIS_X, pitch);
          R.multiply(R2);
          R2.setFromAxisAngle(AXIS_Z, -roll);
          R.multiply(R2);
        }
        turnBone(spine[i], R);
      }
      // The head: what it turns beyond the chest, shared down the neck.
      const beyond = head.x - (spine.length > 0 ? chest.x : 0);
      for (const n of neck) {
        R.setFromAxisAngle(AXIS_Y, beyond * n.share);
        turnBone(n.bone, R);
      }
    },
  };
  return layer;
}
