/**
 * gestureClips — the talking clips a talking gesture is a stretch of, and how they are laid on
 * a rig's upper body.
 *
 * Ported from the Gameable studio's life clips. The
 * clips are the studio's own (upper-body motions made once through
 * the motion service onto the neutral body, 30 frames a second, the model's noise filtered out,
 * every clip ending where it began), parent-local rotations x y z w by SOMA joint name. Read as
 * TURNS AWAY FROM EACH CLIP'S OWN FIRST FRAME, per joint, in the joint's own frame: laid on a rig
 * that way a clip starts from nothing and adds to whatever pose the character is in.
 *
 * THE ARMS keep the posture the clip was made in (the studio's switch `posture`, on): laid as a
 * change from their first frame alone they lost it (talking clip A opens with both elbows bent
 * about 87 degrees and the hands up in front, and only moves 16 to 37 degrees from there), so the
 * collarbones, upper arms, forearms and hands are laid as the turn from the joint's REST to the
 * clip's frame: at the gesture's full amount the character holds exactly the clip's arms. The
 * spine, the neck and the head take the clip's motion alone, at the studio's talking weight.
 *
 * Because they are turns in a joint's own frame, and every SOMA rig's joint frames are SOMA's
 * T-pose orients, they mean the same on every character: nothing here is fitted to one body.
 */
import { type Object3D, Quaternion } from 'three/webgpu';

import type { GestureNow } from './talkGestures';

/** A clip as the studio's file holds it. */
export interface RawGestureClip {
  kind?: string;
  fps: number;
  frames: number;
  /** Per joint name, x y z w per frame. */
  bones: Record<string, readonly number[]>;
}

/** A clip read for laying: per bone the turn away from its first frame, and the first frame itself. */
export interface GestureClip {
  fps: number;
  frames: number;
  /** The clip's length, seconds. */
  seconds: number;
  /** Per bone: frames x (x y z w), the turn away from the clip's first frame. */
  turns: Record<string, Float32Array | undefined>;
  /** Per bone: the clip's first frame (x y z w), the joint's own rotation the clip opens in (the posture). */
  firsts: Record<string, Float32Array | undefined>;
}

/** The talking clips by name. */
export type GestureClips = Record<string, GestureClip | undefined>;

/** Which upper-body joints the talking clips move, by the rig's own names. */
export interface GestureJointNames {
  /** The spine, the neck and the head: the clip's motion alone. */
  trunk: readonly string[];
  /** Each arm, collarbone to hand: the clip's posture and its motion, at the arm's share of the gesture. */
  left: readonly string[];
  right: readonly string[];
}

/** SOMA's skeleton (`aosrig-v2`): the joints the studio's talking clips move. */
export const SOMA_GESTURE_JOINTS: GestureJointNames = Object.freeze({
  trunk: Object.freeze(['Spine1', 'Spine2', 'Chest', 'Neck1', 'Neck2', 'Head']),
  left: Object.freeze(['LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand']),
  right: Object.freeze(['RightShoulder', 'RightArm', 'RightForeArm', 'RightHand']),
});

/** The studio's weight of a talking clip's motion on the trunk (`STATES.weight.talking`). */
const TALKING_WEIGHT = 0.7;
/** Frames this close to a whole frame count as on it (the studio's `clipTime.ON_FRAME`). */
const ON_FRAME = 1e-6;

const _a = new Quaternion();
const _b = new Quaternion();

/**
 * Read the studio's clips file: each clip's turns away from its first frame, and its first frames.
 *
 * @param raw The file's `clips` (name to clip).
 * @returns The clips, ready to lay.
 * @example
 * ```ts
 * import { readGestureClips } from 'gameable/animation';
 * const clips = readGestureClips({ talking_a: { fps: 30, frames: 2, bones: { Head: [0, 0, 0, 1, 0, 0, 0, 1] } } });
 * console.log(clips.talking_a.seconds); // 0.0333...
 * ```
 */
export function readGestureClips(raw: Record<string, RawGestureClip>): GestureClips {
  const out: GestureClips = {};
  for (const [name, c] of Object.entries(raw)) {
    if (!(c.fps > 0) || !(c.frames >= 2)) continue;
    const turns: Record<string, Float32Array> = {};
    const firsts: Record<string, Float32Array> = {};
    for (const [bone, v] of Object.entries(c.bones)) {
      if (!Array.isArray(v) || v.length < c.frames * 4) continue;
      const t = new Float32Array(c.frames * 4);
      _a.fromArray(v as number[], 0).normalize();
      firsts[bone] = Float32Array.from(_a.toArray());
      _a.invert();
      let px = 0;
      let py = 0;
      let pz = 0;
      let pw = 1;
      for (let f = 0; f < c.frames; f++) {
        // inverse(first) * this: the turn in the joint's own frame
        _b.fromArray(v as number[], f * 4)
          .normalize()
          .premultiply(_a);
        // The short way round from the frame before.
        if (_b.x * px + _b.y * py + _b.z * pz + _b.w * pw < 0) _b.set(-_b.x, -_b.y, -_b.z, -_b.w);
        _b.toArray(t, f * 4);
        px = _b.x;
        py = _b.y;
        pz = _b.z;
        pw = _b.w;
      }
      turns[bone] = t;
    }
    out[name] = { fps: c.fps, frames: c.frames, seconds: (c.frames - 1) / c.fps, turns, firsts };
  }
  return out;
}

/**
 * One bone of one clip at `time`, into `out`: on one of the clip's frames that frame, between two the
 * turn that far between them.
 *
 * @param clip The clip.
 * @param bone The joint's name.
 * @param time Seconds into the clip.
 * @param out The turn, written in place.
 * @returns `out`; identity for a bone the clip does not move.
 * @example
 * ```ts
 * import { Quaternion } from 'three/webgpu';
 * import { readGestureClips, sampleGestureTurn } from 'gameable/animation';
 * const clips = readGestureClips({ talking_a: { fps: 30, frames: 2, bones: { Head: [0, 0, 0, 1, 0, 0, 0, 1] } } });
 * console.log(sampleGestureTurn(clips.talking_a, 'Head', 0, new Quaternion()).w); // 1
 * ```
 */
export function sampleGestureTurn(
  clip: GestureClip,
  bone: string,
  time: number,
  out: Quaternion,
): Quaternion {
  const t = clip.turns[bone];
  if (t === undefined) return out.identity();
  const last = Math.max(0, clip.frames - 1);
  const at = Math.min(Math.max(time * clip.fps, 0), last);
  let i = Math.floor(at);
  let a = at - i;
  if (a >= 1 - ON_FRAME) {
    i = Math.min(last, i + 1);
    a = 0;
  } else if (a <= ON_FRAME) a = 0;
  const i2 = Math.min(last, i + 1);
  _a.fromArray(t, i * 4);
  if (a === 0) return out.copy(_a);
  _b.fromArray(t, i2 * 4);
  return out.copy(_a).slerp(_b, a);
}

/**
 * The talking clips on a rig's upper body: lays the gesture of the moment over whatever pose the
 * bones hold (call after the pose and the life's own turns are on them).
 *
 * @example
 * ```ts
 * import { GestureArms, SOMA_GESTURE_JOINTS } from 'gameable/animation';
 * const arms = new GestureArms(rigRoot, SOMA_GESTURE_JOINTS);
 * arms.setClips(clips);
 * arms.lay({ amount: 0.5, clip: 'talking_a', time: 1.2, sides: { l: 1, r: 0.2 }, energy: 0.4, head: 1 }, 1);
 * ```
 */
export class GestureArms {
  private clips: GestureClips = {};
  /** Every joint the clips may move that this rig has: its bone, its side ('l', 'r' or '' for the trunk), its arm-ness. */
  private readonly joints: {
    bone: Object3D;
    side: 'l' | 'r' | '';
    arm: boolean;
    restInv: Quaternion;
  }[] = [];
  private readonly q = new Quaternion();
  private readonly pq = new Quaternion();
  private readonly id = new Quaternion();
  /** The last amount laid (a measurement reads it). */
  last = 0;

  /**
   * @param root The rig root (the bones under it, at rest when this is made: the arms' rest is read now).
   * @param names The joints, by this rig's names.
   */
  constructor(root: Object3D, names: GestureJointNames) {
    const add = (name: string, side: 'l' | 'r' | '', arm: boolean): void => {
      const bone = root.getObjectByName(name);
      if (bone === undefined) return;
      this.joints.push({ bone, side, arm, restInv: bone.quaternion.clone().normalize().invert() });
    };
    for (const n of names.trunk) add(n, '', false);
    for (const n of names.left) add(n, 'l', true);
    for (const n of names.right) add(n, 'r', true);
  }

  /** The bones this lays on (the life layer puts them back under its writing each frame). */
  get bones(): readonly Object3D[] {
    return this.joints.map((j) => j.bone);
  }

  /** The clips (the studio's talking clips, read by {@link readGestureClips}). */
  setClips(clips: GestureClips): void {
    this.clips = clips;
  }

  /** Whether a clip of this name is here. */
  has(name: string): boolean {
    return this.clips[name] !== undefined;
  }

  /**
   * Lay the gesture of the moment.
   *
   * @param now The gesture (null or amount 0: nothing is laid).
   * @param gate 0..1: how much of it may show (the base idle's weight: a clip that has the body takes it away).
   */
  lay(now: GestureNow | null, gate = 1): void {
    this.last = 0;
    if (now === null || now.clip === null || !(now.amount > 0) || !(gate > 0)) return;
    const c = this.clips[now.clip];
    if (c === undefined) return;
    const amount = Math.min(1, now.amount * gate);
    this.last = amount;
    const time = Math.min(Math.max(0, now.time), c.seconds);
    for (const j of this.joints) {
      sampleGestureTurn(c, j.bone.name, time, this.q);
      if (j.arm) {
        // The arm: the clip's opening posture (rest -> its first frame) and its motion from there,
        // both at the gesture's amount on this side: the hands rise into the clip's arms and come
        // back down with the speech; one hand, or both, as the gesture says.
        const k = j.side === 'l' ? now.sides.l : now.sides.r;
        const share = Math.min(1, amount * k);
        if (!(share > 0)) continue;
        const first = c.firsts[j.bone.name];
        if (first !== undefined) {
          this.pq.fromArray(first).premultiply(j.restInv);
          j.bone.quaternion.multiply(this.id.identity().slerp(this.pq, share));
        }
        j.bone.quaternion.multiply(this.id.identity().slerp(this.q, share));
      } else {
        // The trunk: the clip's motion alone, at the studio's talking weight.
        j.bone.quaternion.multiply(
          this.id.identity().slerp(this.q, Math.min(1, amount * TALKING_WEIGHT)),
        );
      }
    }
  }
}
