// A fighter's body: the production skeleton (aosrig, soma space) as a game's body file has it (the joints the clips
// move, with their rest places), the measures a fight reads off it, and its scale for a real height.
// Model space is the character's own frame: metres, Y up, +Z forward, +X the character's LEFT,
// the floor at y = 0, the feet about the origin.
import { Quaternion, Vector3 } from 'three/webgpu';

export interface BodyJson {
  format: string;
  from: string;
  /** the character's own stature, metres, floor to the crown of its points as the engine measures it (tools/measure_bodies.mjs) */
  stature?: number;
  joints: { name: string; parent: number; pos: number[]; rot: number[] }[];
}

/** The joints the game reads by name. Every studio character has them. */
export const J = [
  'Root',
  'Hips',
  'Spine1',
  'Spine2',
  'Chest',
  'Neck1',
  'Neck2',
  'Head',
  'HeadEnd',
  'LeftShoulder',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightShoulder',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'LeftLeg',
  'LeftShin',
  'LeftFoot',
  'LeftToeBase',
  'LeftToeEnd',
  'RightLeg',
  'RightShin',
  'RightFoot',
  'RightToeBase',
  'RightToeEnd',
] as const;
export type JointName = (typeof J)[number];

export class Body {
  readonly n: number;
  readonly names: string[];
  readonly parent: Int16Array;
  readonly restWorldPos: Vector3[];
  readonly restWorldRot: Quaternion[];
  readonly restLocalPos: Vector3[];
  readonly restLocalRot: Quaternion[];
  readonly index = new Map<string, number>();
  readonly j: Record<JointName, number>;
  // measures (metres, after scale)
  readonly hipsY: number;
  readonly upperArm: number;
  readonly foreArm: number;
  readonly thigh: number;
  readonly shin: number;
  readonly height: number;
  /** the arms' span, fingertip to fingertip, held out (in): the figure's reach, to set against the real man's */
  readonly spanIn: number;

  /**
   * @param scale the skeleton's size over the file's (scaleFor: the real height over the file's stature)
   * @param realHeight the real height asked, metres, which the engine draws the character at (loadGameableCharacter's `height`)
   */
  constructor(
    json: BodyJson,
    readonly scale = 1,
    readonly realHeight?: number,
  ) {
    const joints = json.joints;
    this.n = joints.length;
    this.names = joints.map((x) => x.name);
    this.parent = Int16Array.from(joints.map((x) => x.parent));
    this.restWorldPos = joints.map((x) =>
      new Vector3(x.pos[0], x.pos[1], x.pos[2]).multiplyScalar(scale),
    );
    this.restWorldRot = joints.map((x) =>
      new Quaternion(x.rot[0], x.rot[1], x.rot[2], x.rot[3]).normalize(),
    );
    this.restLocalPos = [];
    this.restLocalRot = [];
    const inv = new Quaternion();
    for (let i = 0; i < this.n; i++) {
      this.index.set(this.names[i], i);
      const p = this.parent[i];
      if (p < 0) {
        this.restLocalPos.push(this.restWorldPos[i].clone());
        this.restLocalRot.push(this.restWorldRot[i].clone());
      } else {
        inv.copy(this.restWorldRot[p]).invert();
        this.restLocalPos.push(
          this.restWorldPos[i].clone().sub(this.restWorldPos[p]).applyQuaternion(inv),
        );
        this.restLocalRot.push(inv.clone().multiply(this.restWorldRot[i]));
      }
    }
    const j = {} as Record<JointName, number>;
    for (const name of J) {
      const i = this.index.get(name);
      if (i === undefined) throw new Error(`body ${json.from} has no joint ${name}`);
      j[name] = i;
    }
    this.j = j;
    const w = this.restWorldPos;
    this.hipsY = w[j.Hips].y;
    this.upperArm = w[j.LeftArm].distanceTo(w[j.LeftForeArm]);
    this.foreArm = w[j.LeftForeArm].distanceTo(w[j.LeftHand]);
    this.thigh = w[j.LeftLeg].distanceTo(w[j.LeftShin]);
    this.shin = w[j.LeftShin].distanceTo(w[j.LeftFoot]);
    this.height = w[j.HeadEnd].y;
    const arm = [
      'LeftArm',
      'LeftForeArm',
      'LeftHand',
      'LeftHandMiddle1',
      'LeftHandMiddle2',
      'LeftHandMiddle3',
      'LeftHandMiddle4',
      'LeftHandMiddleEnd',
    ]
      .map((n) => this.index.get(n))
      .filter((i): i is number => i !== undefined);
    let reach = 0;
    for (let k = 1; k < arm.length; k++) reach += w[arm[k - 1]].distanceTo(w[arm[k]]);
    // (a skeleton without fingers: the hand to the fingertips taken as 19 cm)
    if (arm.length < 5) reach = this.upperArm + this.foreArm + 0.19 * scale;
    this.spanIn = (w[j.LeftArm].distanceTo(w[j.RightArm]) + 2 * reach) / 0.0254;
  }

  get armLen(): number {
    return this.upperArm + this.foreArm;
  }
  get legLen(): number {
    return this.thigh + this.shin;
  }
  /** lengths authored for a 0.97 m hips height are multiplied by this */
  get unit(): number {
    return this.hipsY / 0.97;
  }
}

/**
 * The skeleton's scale for a fighter drawn at a real height: the height over the character's own stature (floor to
 * the crown of its points, hair included, as the engine measures it: `stature` in the body file, written by
 * tools/measure_bodies.mjs with the engine's own measure). The same factor the engine draws the character by
 * (`loadGameableCharacter(..., { height })`), so the skeleton the fight poses and the character drawn on it are one size.
 */
export function scaleFor(json: BodyJson, height?: number): number {
  if (height === undefined) return 1;
  if (!json.stature)
    throw new Error(
      `${json.from}: the body file has no stature; run node tools/measure_bodies.mjs`,
    );
  return height / json.stature;
}

export function bodyOf(json: BodyJson, height?: number): Body {
  return new Body(json, scaleFor(json, height), height);
}

/** a skeleton as a character package has it: each joint's rest place and turn in its parent's frame */
export interface SkeletonLike {
  readonly joints: readonly {
    readonly name: string;
    /** the parent's index, -1 for the root; parents before their children */
    readonly parent: number;
    readonly localPosition: { readonly x: number; readonly y: number; readonly z: number };
    readonly localRotation: { readonly x: number; readonly y: number; readonly z: number; readonly w: number };
  }[];
}

/**
 * A fighter's body file from a character package's own skeleton (the fight kit's script door): the joints
 * named in `keep` (the pack's, with the root), each re-parented to its nearest kept ancestor, with its rest place and
 * turn in the world; `stature` the character's own (floor to the crown of its points, as the engine measures it).
 */
export function bodyFromSkeleton(
  skeleton: SkeletonLike,
  keep: readonly string[],
  stature: number,
  from = 'package',
): BodyJson {
  const wanted = new Set(keep);
  wanted.add('Root');
  const src = skeleton.joints;
  const worldPos: Vector3[] = [];
  const worldRot: Quaternion[] = [];
  const index = new Map<number, number>();
  const joints: BodyJson['joints'] = [];
  const r5 = (x: number) => Math.round(x * 1e5) / 1e5;
  for (let i = 0; i < src.length; i++) {
    const s = src[i];
    const lp = new Vector3(s.localPosition.x, s.localPosition.y, s.localPosition.z);
    const lr = new Quaternion(s.localRotation.x, s.localRotation.y, s.localRotation.z, s.localRotation.w);
    if (s.parent >= 0 && s.parent < i) {
      worldRot.push(worldRot[s.parent].clone().multiply(lr));
      worldPos.push(lp.applyQuaternion(worldRot[s.parent]).add(worldPos[s.parent]));
    } else {
      worldRot.push(lr);
      worldPos.push(lp);
    }
    if (!wanted.has(s.name)) continue;
    let p = s.parent;
    while (p >= 0 && !wanted.has(src[p].name)) p = src[p].parent;
    const parent = p >= 0 ? (index.get(p) ?? -1) : -1;
    index.set(i, joints.length);
    const w = worldPos[i],
      q = worldRot[i];
    joints.push({ name: s.name, parent, pos: [r5(w.x), r5(w.y), r5(w.z)], rot: [r5(q.x), r5(q.y), r5(q.z), r5(q.w)] });
  }
  return { format: 'fight-body-1', from, stature, joints };
}

/** the joint names a motion set's takes move (every take of the fight pack carries every joint) */
export function jointNamesOf(set: { takes: readonly { bones: Readonly<Record<string, unknown>> }[] }): string[] {
  const names = new Set<string>();
  for (const take of set.takes) for (const name of Object.keys(take.bones)) names.add(name);
  return [...names];
}
