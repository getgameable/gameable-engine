/**
 * A character's ragdoll in the core: its parts as bodies on the engine's physics
 * ({@link ../ragdoll/parts}), led by the animation while it stands, let go by a hit, and
 * blended back when it recovers. One per exported character; the bridge
 * (`characters.ts`) runs it between the animator and the skin pass every frame, so the
 * ragdoll drives the skeleton and the skin program does the rest (the clothes and the
 * hair follow the parts as the points follow the bones).
 *
 * The studio's ragdoll (`webapp/src/viewer/ragdoll/ragdoll.ts`) in the
 * engine's frame: the parts in WORLD space on the shared physics world, the bones in the
 * RIG's space, this file the one place the two meet.
 *
 * FOUR PHASES
 *   STAND   every part is led by the pose (kinematic): each frame it is moved to where the
 *           animation has its joint, with the speed that takes. Nothing of the animation
 *           changes; the parts are there for whatever bumps into them and for the hit that
 *           lets them go with the motion they had.
 *   REACT   a small blow: the character stays on its feet and in what it was doing. The
 *           hips and the legs keep following the animation (led, swaying about the ankles as
 *           the blow's turning push asks); everything above the hips is the physics', its
 *           joints' muscles pulling each part toward the animation's pose, weakened round the
 *           hit for a moment. The blow lands, the muscles give, the flinch plays, the
 *           muscles pull the body back; then the physics' share eases out over a second and
 *           the character is exactly back in the animation.
 *   DOWN    a big blow, or a fall: every part is the physics', starting from the pose on
 *           screen and moving as it was moving. The body loses its tone the way a body does
 *           (TONE): every joint first holds the pose it was in and lets go over the first
 *           half second, the arms first, then the legs (the knees folding), then the trunk
 *           and the neck, so the character crumples down onto its legs before it tips. Then
 *           it is limp, lying on the place's collider, and stays down until `recover`. The
 *           `fell` event fires once the body has come to rest.
 *   RISE    `recover`: the parts are led again and the lying pose blends back into the
 *           animation over {@link RECOVER_S} seconds, where the character stood.
 *
 * A hit while the character lies only moves the body where it lies; a hit during a reaction
 * adds to it.
 */
import type { PhysicsWorld, Ragdoll } from '@gameable/physics-jolt';
import {
  Quaternion as FallQuaternion,
  type Vector3 as PhysicsVector3,
  type Vector3Like,
} from '@gameable/physics-jolt/ragdoll-math';
import { Matrix4, Quaternion, Vector3, type Object3D } from 'three/webgpu';

import {
  capsulesNow,
  flinchShare,
  giveBack,
  nearestPart,
  pickPart,
  planHit,
  type BlowKind,
  type BlowSize,
  type HitCapsule,
  type HitPlan,
} from './hits';
import { driveFall, fallTone, hasFallen, startFall, TONE, type FallTone } from './fall';
import { partsInWorld, type RagdollPlan, type RagdollRegion } from './parts';

export { TONE, toneAt, type ToneFade } from './fall';

/** Where a ragdoll is in its life. */
export type RagdollPhase = 'stand' | 'react' | 'down' | 'rise';

/** What a game says when it hits a character. */
export interface HitRequest {
  /** Where the blow lands, world. The nearest part takes it. */
  at: readonly [number, number, number];
  /** Which way the blow travels, world; need not be unit. Omitted: away from the character's front. */
  direction?: readonly [number, number, number];
  /**
   * How hard: `'small'` (a flinch and a recovery over about a second), `'big'` (a fall that
   * stays down), `'shot'` (a sharp blow with a flinch; floors the character when `big` is
   * also meant: `'big-shot'`), or a number of newton-seconds for a push (40 staggers, 90
   * and over floors).
   */
  strength: 'small' | 'big' | 'shot' | 'big-shot' | number;
}

/** What happened to a ragdoll, as the bridge reports it. */
export type RagdollEventName = 'hit' | 'fell' | 'recovered';

/** An event's details. */
export interface RagdollEvent {
  name: RagdollEventName;
  /** What happened, in plain words ("Big punch to the head: down"). */
  words: string;
  /** Where the hips are, world. */
  hips: readonly [number, number, number];
  /** The part hit, by its region, for a hit. */
  region?: RagdollRegion;
}

/** The reaction's timing and feel. */
export const REACT = Object.freeze({
  /** Seconds the physics holds the whole upper body before it starts to hand back (plus half the flinch). */
  holdS: 0.45,
  /** Seconds it hands back over (the physics' share easing to nothing). */
  fadeS: 1.0,
  /** How firm the muscles are: their spring over the weight they carry. */
  stiff: 10,
  /** The share of gravity a body on its feet feels in the physics (its posture muscles hold the rest). */
  gravity: 0.15,
  /** The sway about the ankles: its natural frequency (Hz) and damping, and at most how far (radians). */
  leanHz: 0.6,
  leanZeta: 0.5,
  leanMax: 0.2,
});

/** Seconds the lying pose takes to blend back into the animation on `recover`. */
export const RECOVER_S = 0.8;

/** The most a part may be moving when the physics takes it over (a glitch in a clip is not a launch). */
const MAX_LIN = 5;
const MAX_ANG = 14;

const X = new Vector3(1, 0, 0);

/** Options for {@link createCharacterRagdoll}. */
export interface CharacterRagdollOptions {
  /** Gameplay entity that owns every physics part. */
  ownerEntity?: number;
  /** The rig root, the bones under it (the animator's). */
  rig: Object3D;
  /** The body plan, in the rig's frame. */
  plan: RagdollPlan;
  /** The physics world the parts live in. */
  physics: PhysicsWorld;
  /** What the parts are and what they collide with, as layer bitsets. */
  layer: number;
  mask: number;
  /** Told what happened. */
  onEvent?: (event: RagdollEvent) => void;
}

/** How a body let go from a seat moves at the moment it is let go. World, SI units. */
export interface LaunchMotion {
  /** Metres a second: the speed of what it rode, where it sat. */
  linear: readonly [number, number, number];
  /** Radians a second: the turn of what it rode. Default none. */
  angular?: readonly [number, number, number];
  /** The point the turn is about (what it rode's middle). Default the hips. */
  centre?: readonly [number, number, number];
}

/** A character's ragdoll. */
export interface CharacterRagdoll {
  readonly phase: RagdollPhase;
  /** Seconds since the phase began. */
  readonly t: number;
  /** The physics' share of the pose on screen (1 while the physics has the body, easing to 0). */
  readonly weight: number;
  /** The body plan. */
  readonly plan: RagdollPlan;
  /** The parts in the physics world. */
  readonly ragdoll: Ragdoll;
  /** What the last frame cost, milliseconds, and the most any frame cost since `resetCost`. */
  readonly cost: { frames: number; ms: number; max: number };
  /**
   * A blow. Returns what happened in words, or null when nothing was hit (the point is not
   * near the character).
   *
   * @param request Where, which way, how hard.
   */
  hit(request: HitRequest): string | null;
  /** Let the body go, where it stands: a fall that stays down. */
  fall(): void;
  /**
   * Let the body go from the pose on its bones now, moving as it is told: a rider thrown from
   * what it rode keeps the speed it rode at (the frames before it were the seat's, not the
   * body's, so they cannot say). Every part starts at `linear` plus the turn `angular` about
   * `centre`, and the body falls as {@link CharacterRagdoll.fall} lets it. Not clamped: the
   * caller says how fast the thing it rode was going.
   *
   * @param motion Metres a second and radians a second, world; `centre` defaults to the hips.
   */
  launch(motion: LaunchMotion): void;
  /** Back into the animation, over {@link RECOVER_S} seconds. */
  recover(): void;
  /**
   * Hand a body that is down to whatever poses the bones from here (a performed get-up):
   * the parts are led by the pose again at once. Nothing is blended and nothing is said:
   * whoever takes the body says `recovered` when it stands.
   *
   * @returns Whether the body was down (and is led from here).
   */
  lead(): boolean;
  /**
   * While the body is down: write the physics' pose onto the bones again, for where the rig
   * stands NOW. `update` wrote them for where the rig stood then; a host that has moved or
   * turned what the rig hangs from since (its entity put under the body before it is asked
   * up) would otherwise read the body off the bones as far from where it lies as the rig
   * was moved. For whoever reads the lying body between two frames (a performed get-up).
   *
   * @returns Whether the body was down and its bones were written.
   */
  lay(): boolean;
  /**
   * Once a frame, BEFORE the animator runs: what this ragdoll wrote on the bones last
   * frame is taken off, so the animator finds its own pose (the mixer writes a bone only
   * when its value changes; the life layer and the head aim add to what they find).
   * `update` calls it too, for a host that cannot call it earlier.
   */
  restore(): void;
  /**
   * Once a frame, after the animator wrote the bones and before the skin reads them.
   *
   * @param dt Seconds since the last frame.
   */
  update(dt: number): void;
  /** A joint's world pose now, for the parts the physics leads: the hips, when `name` is omitted. */
  hipsWorld(out: Vector3): Vector3;
  /** Zero the cost. */
  resetCost(): void;
  /** Take the parts out of the world. */
  dispose(): void;
}

/**
 * Build a character's ragdoll on the physics world, from its plan, where the rig stands now.
 *
 * @param options The rig, the plan, the world and the layers.
 * @returns The ragdoll, standing (every part led by the animation).
 */
export function createCharacterRagdoll(options: CharacterRagdollOptions): CharacterRagdoll {
  return new CharacterRagdollImpl(options);
}

/** The one implementation. */
class CharacterRagdollImpl implements CharacterRagdoll {
  readonly plan: RagdollPlan;
  readonly ragdoll: Ragdoll;
  readonly cost = { frames: 0, ms: 0, max: 0 };
  phase: RagdollPhase = 'stand';
  t = 0;

  readonly #rig: Object3D;
  readonly #onEvent: ((event: RagdollEvent) => void) | undefined;
  readonly #n: number;
  // ---- the rig's bones, parents first
  readonly #bones: Object3D[] = [];
  readonly #parentOf: Int32Array;
  /** The part each bone stands on, or -1. */
  readonly #partOf: Int32Array;
  /** The bone of each part. */
  readonly #boneOf: Int32Array;
  // ---- the animation's pose this frame, rig space
  readonly #animQ: Quaternion[];
  readonly #animP: Vector3[];
  /**
   * What the animation left on each bone this frame, before this ragdoll wrote over it.
   * The mixer writes a bone only when its value changes (a constant stance writes nothing
   * after the first frame), the life layer and the head aim add to what they find, and
   * nothing at all is written when every clip is stopped: so what this ragdoll wrote must
   * be taken off again BEFORE the animator runs ({@link CharacterRagdoll.restore}), or the
   * physics' pose would be read back as the animation and fed into itself.
   */
  readonly #base: Quaternion[];
  readonly #baseHips = new Vector3();
  /** True while the bones hold this ragdoll's writing (until `restore`). */
  #wrote = false;
  /** True once a writer ran this frame. */
  #wroteThisFrame = false;
  // ---- scratch worlds for the output walk
  readonly #wq: Quaternion[];
  readonly #wp: Vector3[];
  // ---- the rig in the world
  readonly #rigWorld = new Matrix4();
  readonly #rigPos = new Vector3();
  readonly #rigQuat = new Quaternion();
  readonly #rigQuatInv = new Quaternion();
  /** The rig's world scale (a character drawn at a real height): the bones' metres times it are the world's. */
  #rigScale = 1;
  // ---- the parts: the animation's pose in the world, the physics' pose in the world
  readonly #poses: Float32Array;
  readonly #prevPoses: Float32Array;
  readonly #physPoses: Float32Array;
  readonly #velocities: Float32Array;
  #prevDt = 1 / 60;
  #recorded = 0;
  #placed = false;
  readonly #capsules: HitCapsule[];
  // ---- a reaction
  #plan: HitPlan | null = null;
  readonly #give: Float32Array;
  readonly #lean = new Vector3();
  readonly #leanW = new Vector3();
  readonly #leanQ = new Quaternion();
  #holdS: number = REACT.holdS;
  // ---- a fall's tone
  #tone: FallTone | null = null;
  #fellSaid = false;
  // ---- the rise: the lying pose, rig space, blended back
  readonly #riseQ: Quaternion[];
  readonly #riseP = new Vector3();
  readonly #restQ: Quaternion[];
  readonly #scratchQ = new Quaternion();
  readonly #scratchQ2 = new Quaternion();
  readonly #scratchQ3 = new Quaternion();
  readonly #scratchV = new Vector3();
  readonly #scratchV2 = new Vector3();
  readonly #scratchV3 = new Vector3();
  readonly #feet = new Vector3();
  readonly #lateral = new Vector3();
  readonly #target = new Quaternion();
  readonly #fallTarget = new FallQuaternion();
  readonly #targetArray: [number, number, number, number] = [0, 0, 0, 1];
  readonly #hipsIndex: number;
  #disposed = false;

  /**
   * @param options The rig, the plan, the world and the layers.
   */
  constructor(options: CharacterRagdollOptions) {
    this.plan = options.plan;
    this.#rig = options.rig;
    this.#onEvent = options.onEvent;
    const plan = options.plan;
    const n = plan.parts.length;
    this.#n = n;
    // The bones, parents first, and each one's parent index.
    const index = new Map<Object3D, number>();
    const visit = (node: Object3D): void => {
      index.set(node, this.#bones.length);
      this.#bones.push(node);
      for (const child of node.children) visit(child);
    };
    for (const child of options.rig.children) visit(child);
    const J = this.#bones.length;
    this.#parentOf = new Int32Array(J);
    this.#partOf = new Int32Array(J).fill(-1);
    for (let i = 0; i < J; i += 1) {
      const parent = this.#bones[i].parent;
      this.#parentOf[i] = parent !== null && index.has(parent) ? (index.get(parent) as number) : -1;
      const k = plan.byJoint.get(this.#bones[i].name);
      if (k !== undefined) this.#partOf[i] = k;
    }
    this.#boneOf = new Int32Array(n).fill(-1);
    for (let i = 0; i < J; i += 1) if (this.#partOf[i] >= 0) this.#boneOf[this.#partOf[i]] = i;
    for (let k = 0; k < n; k += 1) {
      if (this.#boneOf[k] < 0)
        throw new Error(`ragdoll: the rig has no joint ${plan.parts[k].joint}`);
    }
    this.#hipsIndex = this.#boneOf[0];
    this.#animQ = this.#bones.map(() => new Quaternion());
    this.#animP = this.#bones.map(() => new Vector3());
    this.#base = this.#bones.map(() => new Quaternion());
    this.#wq = this.#bones.map(() => new Quaternion());
    this.#wp = this.#bones.map(() => new Vector3());
    this.#riseQ = this.#bones.map(() => new Quaternion());
    this.#restQ = plan.parts.map((p) => new Quaternion(...p.restRotation));
    this.#poses = new Float32Array(n * 7);
    this.#prevPoses = new Float32Array(n * 7);
    this.#physPoses = new Float32Array(n * 7);
    this.#velocities = new Float32Array(n * 6);
    this.#give = new Float32Array(n).fill(1);
    this.#capsules = plan.parts.map(() => ({ a: new Vector3(), b: new Vector3(), r: 0 }));
    // The parts in the world, where the rig stands now.
    this.#readRigWorld();
    this.ragdoll = options.physics.createRagdoll({
      ownerEntity: options.ownerEntity,
      parts: partsInWorld(plan, this.#rigWorld),
      layer: options.layer,
      mask: options.mask,
    });
  }

  get weight(): number {
    if (this.phase === 'react') {
      if (this.t <= this.#holdS) return 1;
      const u = Math.min(1, (this.t - this.#holdS) / REACT.fadeS);
      return 1 - u * u * (3 - 2 * u);
    }
    if (this.phase === 'down') return 1;
    if (this.phase === 'rise') {
      const u = Math.min(1, this.t / RECOVER_S);
      return 1 - u * u * (3 - 2 * u);
    }
    return 0;
  }

  // ------------------------------------------------------------------ the game's side

  hit(request: HitRequest): string | null {
    if (this.#disposed || this.#recorded === 0) return null;
    const at = this.#scratchV.set(request.at[0], request.at[1], request.at[2]);
    // The character's own front, when the blow has no direction: the blow comes from the
    // front and travels back.
    const dir = this.#scratchV2;
    if (request.direction !== undefined) {
      dir.set(request.direction[0], request.direction[1], request.direction[2]);
    } else dir.set(0, 0, 0);
    if (dir.lengthSq() < 1e-12) dir.set(0, 0, -1).applyQuaternion(this.#rigQuat);
    dir.normalize();
    // The parts as they are shown now: led parts where the animation has them, the rest
    // where the physics has them this moment.
    const source = this.phase === 'stand' || this.phase === 'rise' ? this.#poses : this.#physPoses;
    if (source === this.#physPoses) {
      for (let k = 0; k < this.#n; k += 1) {
        if (this.ragdoll.isKinematic(k)) {
          this.#physPoses.set(this.#poses.subarray(k * 7, k * 7 + 7), k * 7);
        } else this.ragdoll.readPose(k, this.#physPoses, k * 7);
      }
    }
    capsulesNow(this.plan.parts, source, this.#capsules);
    let got = nearestPart(at, this.#capsules);
    if (got === null) {
      const from = at.clone().addScaledVector(dir, -0.4);
      got = pickPart(from, dir, this.#capsules, 1.2);
    }
    if (got === null) return null;
    const part = got.part;
    const P = this.plan.parts[part];
    // The shoulder: the top third of an upper arm.
    let nearShoulder = false;
    if (P.region === 'upperarm') {
      const c = this.#capsules[part];
      const ab = c.b.clone().sub(c.a);
      nearShoulder = got.point.clone().sub(c.a).dot(ab) / Math.max(1e-9, ab.lengthSq()) < 0.35;
    }
    const feet = this.#feetNow(source);
    const nearest = (k: number, p: PhysicsVector3): PhysicsVector3 => {
      const c = this.#capsules[k];
      const ab = c.b.clone().sub(c.a);
      const u = Math.min(
        1,
        Math.max(0, p.clone().sub(c.a).dot(ab) / Math.max(1e-9, ab.lengthSq())),
      );
      return c.a.clone().addScaledVector(ab, u);
    };
    const strength = request.strength;
    let kind: BlowKind = 'punch';
    let size: BlowSize = 'small';
    let newtonSeconds = 40;
    if (typeof strength === 'number') {
      kind = 'push';
      newtonSeconds = strength;
    } else if (strength === 'shot' || strength === 'big-shot') {
      kind = 'shot';
      size = strength === 'big-shot' ? 'big' : 'small';
    } else size = strength;
    const plan = planHit(
      this.plan,
      kind,
      size,
      part,
      got.point,
      dir,
      feet,
      nearest,
      nearShoulder,
      newtonSeconds,
    );
    let words: string;
    if (this.phase === 'down' || this.phase === 'rise') {
      // Lying down: the blow only moves the body where it lies. Rising: it goes down again.
      if (this.phase === 'rise') this.#startDown(plan);
      else for (const p of plan.pushes) this.ragdoll.impulse(p.part, toVec(p.impulse), toVec(p.at));
      words = `${plan.words}: down`;
    } else if (plan.down) {
      this.#startDown(plan);
      words = `${plan.words}: down`;
    } else {
      this.#startReact(plan);
      words = plan.words;
    }
    this.#say('hit', words, plan.region);
    return words;
  }

  fall(): void {
    if (this.#disposed || this.#recorded === 0 || this.phase === 'down') return;
    this.#startDown(null);
    this.#say('hit', 'Fall: down');
  }

  launch(motion: LaunchMotion): void {
    if (this.#disposed) return;
    // The pose on the bones now (a seat's), in the world where the rig stands now.
    this.#readRigWorld();
    this.#readAnimation();
    const poses = this.#poses;
    const velocities = this.#velocities;
    const [vx, vy, vz] = motion.linear;
    const [wx, wy, wz] = motion.angular ?? [0, 0, 0];
    const cx = motion.centre?.[0] ?? poses[0];
    const cy = motion.centre?.[1] ?? poses[1];
    const cz = motion.centre?.[2] ?? poses[2];
    for (let k = 0; k < this.#n; k += 1) {
      const o = k * 7;
      const rx = poses[o] - cx;
      const ry = poses[o + 1] - cy;
      const rz = poses[o + 2] - cz;
      // v + w x r: each part moves as the thing it rode moved at that point.
      velocities[k * 6] = vx + (wy * rz - wz * ry);
      velocities[k * 6 + 1] = vy + (wz * rx - wx * rz);
      velocities[k * 6 + 2] = vz + (wx * ry - wy * rx);
      velocities[k * 6 + 3] = wx;
      velocities[k * 6 + 4] = wy;
      velocities[k * 6 + 5] = wz;
    }
    this.#prevPoses.set(poses);
    this.#recorded = Math.max(1, this.#recorded);
    this.#placed = true;
    // From a reaction the physics' own speeds would be read: a seat has none, so start clean.
    if (this.phase === 'react') this.phase = 'stand';
    if (this.phase === 'down') {
      // Already down: the parts are placed again with the speeds asked.
      this.ragdoll.place(poses, velocities);
    } else this.#startDown(null);
    this.#say('hit', 'Thrown: down');
  }

  recover(): void {
    if (this.#disposed) return;
    if (this.phase !== 'down' && this.phase !== 'react') return;
    // The pose as it is shown now, kept, is what blends back into the animation.
    for (let i = 0; i < this.#bones.length; i += 1) this.#riseQ[i].copy(this.#bones[i].quaternion);
    this.#riseP.copy(this.#bones[this.#hipsIndex].position);
    for (let k = 0; k < this.#n; k += 1) {
      this.ragdoll.drive(k, null, 0);
      this.ragdoll.kinematic(k, true);
    }
    this.#plan = null;
    this.#tone = null;
    this.#lean.set(0, 0, 0);
    this.#leanW.set(0, 0, 0);
    this.phase = 'rise';
    this.t = 0;
  }

  lead(): boolean {
    if (this.#disposed || this.phase !== 'down') return false;
    for (let k = 0; k < this.#n; k += 1) {
      this.ragdoll.drive(k, null, 0);
      this.ragdoll.kinematic(k, true);
    }
    this.#plan = null;
    this.#tone = null;
    this.#lean.set(0, 0, 0);
    this.#leanW.set(0, 0, 0);
    this.phase = 'stand';
    this.t = 0;
    return true;
  }

  lay(): boolean {
    // (before this body's first `update` while down there is nothing of the physics' on the
    // bones to write again; what the animation left on them is kept from that update)
    if (this.#disposed || this.phase !== 'down' || !this.#wrote) return false;
    this.#readRigWorld();
    for (let k = 0; k < this.#n; k += 1) this.ragdoll.readPose(k, this.#physPoses, k * 7);
    this.#own();
    this.#wroteThisFrame = false;
    return true;
  }

  hipsWorld(out: Vector3): Vector3 {
    const source = this.phase === 'stand' || this.phase === 'rise' ? this.#poses : this.#physPoses;
    return out.set(source[0], source[1], source[2]);
  }

  resetCost(): void {
    this.cost.frames = 0;
    this.cost.ms = 0;
    this.cost.max = 0;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.restore();
    this.#disposed = true;
    this.ragdoll.dispose();
  }

  // ------------------------------------------------------------------ the frame

  restore(): void {
    if (!this.#wrote) return;
    this.#wrote = false;
    const bones = this.#bones;
    for (let i = 0; i < bones.length; i += 1) bones[i].quaternion.copy(this.#base[i]);
    bones[this.#hipsIndex].position.copy(this.#baseHips);
  }

  update(dt: number): void {
    if (this.#disposed) return;
    const t0 = performance.now();
    this.#readRigWorld();
    this.restore();
    // What the animation has on the bones now, kept for the restore before the next
    // animator run.
    const bones = this.#bones;
    for (let i = 0; i < bones.length; i += 1) this.#base[i].copy(bones[i].quaternion);
    this.#baseHips.copy(bones[this.#hipsIndex].position);
    this.#readAnimation();
    this.#record(dt);
    switch (this.phase) {
      case 'stand':
        this.#stand(dt);
        break;
      case 'react':
        this.#react(dt);
        break;
      case 'down':
        this.#down(dt);
        break;
      case 'rise':
        this.#rise(dt);
        break;
    }
    this.#wrote = this.#wroteThisFrame;
    this.#wroteThisFrame = false;
    const ms = performance.now() - t0;
    this.cost.frames += 1;
    this.cost.ms = ms;
    this.cost.max = Math.max(this.cost.max, ms);
  }

  /**
   * The rig's world matrix, fresh: the ancestors walked, so the parts stand where the
   * character is this frame, not where it was last frame.
   */
  #readRigWorld(): void {
    this.#rig.updateWorldMatrix(true, false);
    this.#rigWorld.copy(this.#rig.matrixWorld);
    this.#rigWorld.decompose(this.#rigPos, this.#rigQuat, this.#scratchV);
    this.#rigQuatInv.copy(this.#rigQuat).invert();
    this.#rigScale = this.#scratchV.y > 0 ? this.#scratchV.y : 1;
  }

  /**
   * The animation's pose this frame: every bone's place and turn in the rig's frame, and
   * every part's joint in the world (`#poses`).
   */
  #readAnimation(): void {
    const bones = this.#bones;
    for (let i = 0; i < bones.length; i += 1) {
      const p = this.#parentOf[i];
      const bone = bones[i];
      if (p < 0) {
        this.#animQ[i].copy(bone.quaternion);
        this.#animP[i].copy(bone.position);
      } else {
        this.#animQ[i].copy(this.#animQ[p]).multiply(bone.quaternion);
        this.#animP[i].copy(bone.position).applyQuaternion(this.#animQ[p]).add(this.#animP[p]);
      }
    }
    for (let k = 0; k < this.#n; k += 1) {
      const i = this.#boneOf[k];
      const o = k * 7;
      this.#scratchV
        .copy(this.#animP[i])
        .multiplyScalar(this.#rigScale)
        .applyQuaternion(this.#rigQuat)
        .add(this.#rigPos);
      this.#scratchQ.copy(this.#rigQuat).multiply(this.#animQ[i]);
      this.#poses[o] = this.#scratchV.x;
      this.#poses[o + 1] = this.#scratchV.y;
      this.#poses[o + 2] = this.#scratchV.z;
      this.#poses[o + 3] = this.#scratchQ.x;
      this.#poses[o + 4] = this.#scratchQ.y;
      this.#poses[o + 5] = this.#scratchQ.z;
      this.#poses[o + 6] = this.#scratchQ.w;
    }
  }

  /**
   * The speeds each part had over the last frame (world), kept for the hit that lets it go.
   *
   * @param dt This frame's length.
   */
  #record(dt: number): void {
    if (this.#recorded > 0) {
      const inv = 1 / Math.max(1 / 240, this.#prevDt);
      for (let k = 0; k < this.#n; k += 1) {
        const o = k * 7;
        const v = k * 6;
        const lin = this.#scratchV.set(
          this.#poses[o] - this.#prevPoses[o],
          this.#poses[o + 1] - this.#prevPoses[o + 1],
          this.#poses[o + 2] - this.#prevPoses[o + 2],
        );
        lin.multiplyScalar(inv).clampLength(0, MAX_LIN);
        this.#scratchQ.set(
          this.#poses[o + 3],
          this.#poses[o + 4],
          this.#poses[o + 5],
          this.#poses[o + 6],
        );
        this.#scratchQ2
          .set(
            this.#prevPoses[o + 3],
            this.#prevPoses[o + 4],
            this.#prevPoses[o + 5],
            this.#prevPoses[o + 6],
          )
          .invert();
        this.#scratchQ.multiply(this.#scratchQ2);
        if (this.#scratchQ.w < 0) {
          this.#scratchQ.set(
            -this.#scratchQ.x,
            -this.#scratchQ.y,
            -this.#scratchQ.z,
            -this.#scratchQ.w,
          );
        }
        const angle = 2 * Math.acos(Math.min(1, this.#scratchQ.w));
        const s = Math.sqrt(Math.max(0, 1 - this.#scratchQ.w * this.#scratchQ.w));
        const ang = this.#scratchV2.set(0, 0, 0);
        if (s > 1e-6) {
          ang
            .set(this.#scratchQ.x / s, this.#scratchQ.y / s, this.#scratchQ.z / s)
            .multiplyScalar(angle * inv)
            .clampLength(0, MAX_ANG);
        }
        this.#velocities[v] = lin.x;
        this.#velocities[v + 1] = lin.y;
        this.#velocities[v + 2] = lin.z;
        this.#velocities[v + 3] = ang.x;
        this.#velocities[v + 4] = ang.y;
        this.#velocities[v + 5] = ang.z;
      }
    }
    this.#prevPoses.set(this.#poses);
    this.#prevDt = dt;
    this.#recorded += 1;
  }

  /**
   * Standing: every part led to where the animation has it.
   *
   * @param dt Seconds.
   */
  #stand(dt: number): void {
    if (!this.#placed) {
      this.ragdoll.place(this.#poses);
      this.#placed = true;
      return;
    }
    for (let k = 0; k < this.#n; k += 1) this.ragdoll.moveKinematic(k, this.#poses, k * 7, dt);
  }

  /**
   * The physics takes the whole body: from the pose on screen, moving as it was.
   *
   * @param plan The blow, or null for a fall.
   */
  #startDown(plan: HitPlan | null): void {
    const n = this.#n;
    const ragdoll = this.ragdoll;
    // The speeds: a reaction in flight hands over the physics' own; otherwise what the last
    // frames showed.
    const velocities = this.#velocities;
    const poses = this.#poses;
    if (this.phase === 'react') {
      for (let k = 0; k < n; k += 1) {
        if (ragdoll.isKinematic(k)) continue;
        ragdoll.readVelocity(k, velocities, k * 6);
        ragdoll.readPose(k, poses, k * 7);
      }
    }
    startFall(ragdoll, this.plan.parts, poses, velocities);
    // The tone it lets go of (TONE): every joint holds the pose it is in now, the knees
    // (and, in a fall, the hips) folding; a knock-out's hips stay.
    this.#tone = fallTone(this.plan.parts, poses, this.#restQ, plan ? TONE.knockdown : TONE.fall);
    if (plan) for (const p of plan.pushes) ragdoll.impulse(p.part, toVec(p.impulse), toVec(p.at));
    this.#plan = plan;
    this.#fellSaid = false;
    this.phase = 'down';
    this.t = 0;
  }

  /**
   * A blow the character takes on its feet: the physics' upper body over the animation for
   * a moment.
   *
   * @param plan The blow.
   */
  #startReact(plan: HitPlan): void {
    const n = this.#n;
    const ragdoll = this.ragdoll;
    const parts = this.plan.parts;
    if (this.phase !== 'react') {
      for (let k = 0; k < n; k += 1) ragdoll.kinematic(k, ledOnFeet(parts[k].region));
      ragdoll.place(this.#poses, this.#velocities);
      for (let k = 0; k < n; k += 1) {
        ragdoll.tone(k, parts[k].limit?.friction ?? 0);
        ragdoll.damping(k, 0.05);
        // On its feet the character holds its own weight: the springs pull toward the pose,
        // gravity only leans on them a little.
        ragdoll.gravity(k, REACT.gravity);
      }
      this.#give.fill(1);
      this.#lean.set(0, 0, 0);
      this.#leanW.set(0, 0, 0);
    }
    // A blow on a leg: that leg is the physics' too for the reaction (its muscles bring it back).
    const hitP = parts[plan.pushes[0].part];
    if (hitP.region === 'thigh' || hitP.region === 'shin' || hitP.region === 'foot') {
      parts.forEach((p, k) => {
        if (
          p.side === hitP.side &&
          (p.region === 'thigh' || p.region === 'shin' || p.region === 'foot')
        ) {
          ragdoll.kinematic(k, false);
        }
      });
    }
    // The muscles give round the hit from wherever they are now.
    const tNow = this.t;
    for (let k = 0; k < n; k += 1) {
      this.#give[k] = Math.min(
        this.phase === 'react' ? giveBack(this.#give[k], tNow) : 1,
        plan.give[k],
      );
    }
    for (const p of plan.pushes) {
      // A push on the led hips goes to the belly above them (the hips follow the animation).
      const k = ragdoll.isKinematic(p.part) ? parts.findIndex((q) => q.region === 'belly') : p.part;
      if (k >= 0) ragdoll.impulse(k, toVec(p.impulse), toVec(p.at));
    }
    this.#leanW.addScaledVector(plan.lean.axis, plan.lean.speed);
    this.#plan = plan;
    this.#holdS = REACT.holdS + plan.flinch.seconds * 0.5;
    this.phase = 'react';
    this.t = 0;
  }

  /**
   * A reaction, one frame: the led parts moved with the sway, the muscles driven toward the
   * animation, the physics' pose read back and laid over the animation by the weight.
   *
   * @param dt Seconds.
   */
  #react(dt: number): void {
    this.t += dt;
    const ragdoll = this.ragdoll;
    const parts = this.plan.parts;
    // The sway about the ankles: a damped spring from the blow's push.
    const w0 = 2 * Math.PI * REACT.leanHz;
    this.#scratchV
      .copy(this.#lean)
      .multiplyScalar(-w0 * w0)
      .addScaledVector(this.#leanW, -2 * REACT.leanZeta * w0);
    this.#leanW.addScaledVector(this.#scratchV, dt);
    this.#lean.addScaledVector(this.#leanW, dt).clampLength(0, REACT.leanMax);
    const feet = this.#feetNow(this.#poses);
    const fl = this.#plan?.flinch;
    const f = fl ? flinchShare(this.t, fl.seconds) : 0;
    let spineParts = 0;
    for (const p of parts)
      if (p.region === 'belly' || p.region === 'ribs' || p.region === 'chest') spineParts += 1;
    if (spineParts === 0) spineParts = 1;
    // The character's own left, as the animation has the hips now, in the world.
    const hipsQ = this.#scratchQ.set(
      this.#poses[3],
      this.#poses[4],
      this.#poses[5],
      this.#poses[6],
    );
    this.#lateral
      .copy(X)
      .applyQuaternion(hipsQ.multiply(this.#scratchQ2.copy(this.#restQ[0]).invert()));
    const leanLen = this.#lean.length();
    if (leanLen > 1e-9)
      this.#leanQ.setFromAxisAngle(this.#scratchV2.copy(this.#lean).normalize(), leanLen);
    else this.#leanQ.identity();
    for (let k = 0; k < this.#n; k += 1) {
      const p = parts[k];
      const o = k * 7;
      if (ragdoll.isKinematic(k)) {
        // The led part's place and turn: the animation's, swayed about the ankles.
        this.#leaned(o, feet, this.#physPoses, o);
        ragdoll.moveKinematic(k, this.#physPoses, o, dt);
        continue;
      }
      if (p.parent < 0) continue;
      // The muscles pull toward the animation's turn against the parent part, the flinch
      // bending it on the way.
      const target = this.#target.set(
        this.#poses[o + 3],
        this.#poses[o + 4],
        this.#poses[o + 5],
        this.#poses[o + 6],
      );
      if (f > 0 && fl) {
        let deg = 0;
        const axis = this.#scratchV3.copy(this.#lateral);
        if (p.region === 'belly' || p.region === 'ribs' || p.region === 'chest')
          deg = fl.spine / spineParts;
        else if (p.region === 'neck') deg = fl.neck;
        else if (p.region === 'head') deg = fl.head;
        else if (p.region === 'upperarm') {
          deg = fl.arms;
          axis.negate();
        }
        if (deg) target.premultiply(this.#scratchQ3.setFromAxisAngle(axis, deg * f));
      }
      const po = p.parent * 7;
      target.premultiply(
        this.#scratchQ2
          .set(this.#poses[po + 3], this.#poses[po + 4], this.#poses[po + 5], this.#poses[po + 6])
          .invert(),
      );
      this.#targetArray[0] = target.x;
      this.#targetArray[1] = target.y;
      this.#targetArray[2] = target.z;
      this.#targetArray[3] = target.w;
      ragdoll.drive(k, this.#targetArray, giveBack(this.#give[k], this.t), REACT.stiff);
    }
    // The physics' parts as they are now, over the animation.
    for (let k = 0; k < this.#n; k += 1) {
      if (!ragdoll.isKinematic(k)) ragdoll.readPose(k, this.#physPoses, k * 7);
    }
    this.#over(this.weight);
    if (this.t >= this.#holdS + REACT.fadeS) {
      // Back in the animation: the physics lets go, the parts are led again.
      for (let k = 0; k < this.#n; k += 1) {
        ragdoll.drive(k, null, 0);
        ragdoll.kinematic(k, true);
        ragdoll.gravity(k, 1);
      }
      this.#plan = null;
      this.#lean.set(0, 0, 0);
      this.#leanW.set(0, 0, 0);
      this.phase = 'stand';
      this.t = 0;
      this.#say('recovered', 'Back in the animation');
    }
  }

  /**
   * Down, one frame: the tone fading, the physics' pose written onto every joint.
   *
   * @param dt Seconds.
   */
  #down(dt: number): void {
    this.t += dt;
    const ragdoll = this.ragdoll;
    const tn = this.#tone;
    if (tn) {
      const over = driveFall(
        ragdoll,
        this.plan.parts,
        tn,
        this.t,
        this.#fallTarget,
        this.#targetArray,
      );
      if (over) this.#tone = null;
    }
    for (let k = 0; k < this.#n; k += 1) ragdoll.readPose(k, this.#physPoses, k * 7);
    this.#own();
    if (!this.#fellSaid && hasFallen(ragdoll, this.t)) {
      this.#fellSaid = true;
      this.#say('fell', this.#plan ? `${this.#plan.words}: on the floor` : 'On the floor');
    }
  }

  /**
   * Rising, one frame: the lying pose blended back into the animation.
   *
   * @param dt Seconds.
   */
  #rise(dt: number): void {
    this.t += dt;
    for (let k = 0; k < this.#n; k += 1) this.ragdoll.moveKinematic(k, this.#poses, k * 7, dt);
    const w = this.weight;
    const bones = this.#bones;
    this.#wroteThisFrame = true;
    for (let i = 0; i < bones.length; i += 1) {
      const bone = bones[i];
      // The animation's local is on the bone; the lying pose's local is kept.
      const local = this.#scratchQ.copy(bone.quaternion);
      const lying = this.#riseQ[i];
      if (local.dot(lying) < 0) this.#scratchQ2.set(-lying.x, -lying.y, -lying.z, -lying.w);
      else this.#scratchQ2.copy(lying);
      bone.quaternion.copy(local.slerp(this.#scratchQ2, w));
      if (i === this.#hipsIndex) bone.position.lerp(this.#riseP, w);
    }
    if (this.t >= RECOVER_S) {
      this.phase = 'stand';
      this.t = 0;
      this.#say('recovered', 'Up, back in the animation');
    }
  }

  // ------------------------------------------------------------------ writing the bones

  /**
   * Down: every joint the physics has a part on takes the part's turn; the rest ride their
   * part as they were. The hips' place is the physics', in the rig's frame.
   */
  #own(): void {
    const bones = this.#bones;
    const wq = this.#wq;
    const wp = this.#wp;
    this.#wroteThisFrame = true;
    for (let i = 0; i < bones.length; i += 1) {
      const p = this.#parentOf[i];
      const k = this.#partOf[i];
      const bone = bones[i];
      if (k >= 0) {
        // The part's pose into the rig's frame.
        const o = k * 7;
        this.#scratchQ
          .copy(this.#rigQuatInv)
          .multiply(
            this.#scratchQ2.set(
              this.#physPoses[o + 3],
              this.#physPoses[o + 4],
              this.#physPoses[o + 5],
              this.#physPoses[o + 6],
            ),
          );
        wq[i].copy(this.#scratchQ);
        if (p < 0) bone.quaternion.copy(wq[i]);
        else bone.quaternion.copy(this.#scratchQ2.copy(wq[p]).invert().multiply(wq[i])).normalize();
        if (k === 0) {
          // The hips' place in the rig, then in the parent's frame.
          this.#scratchV
            .set(this.#physPoses[o], this.#physPoses[o + 1], this.#physPoses[o + 2])
            .sub(this.#rigPos)
            .applyQuaternion(this.#rigQuatInv)
            .divideScalar(this.#rigScale);
          wp[i].copy(this.#scratchV);
          if (p < 0) bone.position.copy(wp[i]);
          else
            bone.position.copy(
              this.#scratchV.sub(wp[p]).applyQuaternion(this.#scratchQ2.copy(wq[p]).invert()),
            );
        } else if (p < 0) wp[i].copy(bone.position);
        else wp[i].copy(bone.position).applyQuaternion(wq[p]).add(wp[p]);
      } else if (p < 0) {
        wq[i].copy(bone.quaternion);
        wp[i].copy(bone.position);
      } else {
        wq[i].copy(wq[p]).multiply(bone.quaternion);
        wp[i].copy(bone.position).applyQuaternion(wq[p]).add(wp[p]);
      }
    }
  }

  /**
   * A reaction: the physics' parts laid over the animation by `w`, joint by joint, as turns
   * against the parent; the hips' place too.
   *
   * @param w The physics' share, 0..1.
   */
  #over(w: number): void {
    if (w <= 0) return;
    const bones = this.#bones;
    const wq = this.#wq;
    const wp = this.#wp;
    this.#wroteThisFrame = true;
    for (let i = 0; i < bones.length; i += 1) {
      const p = this.#parentOf[i];
      const k = this.#partOf[i];
      const bone = bones[i];
      // The animation's own local is on the bone.
      const local = this.#scratchQ.copy(bone.quaternion);
      if (k >= 0) {
        const o = k * 7;
        // The physics' turn in the rig's frame, against the parent as written so far.
        const phys = this.#scratchQ2
          .copy(this.#rigQuatInv)
          .multiply(
            this.#scratchQ3.set(
              this.#physPoses[o + 3],
              this.#physPoses[o + 4],
              this.#physPoses[o + 5],
              this.#physPoses[o + 6],
            ),
          );
        if (p >= 0) phys.premultiply(this.#scratchQ3.copy(wq[p]).invert());
        if (local.dot(phys) < 0) phys.set(-phys.x, -phys.y, -phys.z, -phys.w);
        local.slerp(phys, w);
        bone.quaternion.copy(local).normalize();
        if (k === 0) {
          // The hips: where the sway (or the physics) has them.
          this.#scratchV
            .set(this.#physPoses[o], this.#physPoses[o + 1], this.#physPoses[o + 2])
            .sub(this.#rigPos)
            .applyQuaternion(this.#rigQuatInv)
            .divideScalar(this.#rigScale);
          if (p >= 0)
            this.#scratchV.sub(wp[p]).applyQuaternion(this.#scratchQ3.copy(wq[p]).invert());
          bone.position.lerp(this.#scratchV, w);
        }
      }
      if (p < 0) {
        wq[i].copy(bone.quaternion);
        wp[i].copy(bone.position);
      } else {
        wq[i].copy(wq[p]).multiply(bone.quaternion);
        wp[i].copy(bone.position).applyQuaternion(wq[p]).add(wp[p]);
      }
    }
  }

  // ------------------------------------------------------------------ helpers

  /**
   * A led part's place and turn: the animation's, swayed about the ankles.
   *
   * @param o The part's offset in `#poses`.
   * @param feet The middle between the ankles, world.
   * @param out Where to write.
   * @param oo The offset in `out`.
   */
  #leaned(o: number, feet: Vector3, out: Float32Array, oo: number): void {
    const poses = this.#poses;
    this.#scratchV
      .set(poses[o], poses[o + 1], poses[o + 2])
      .sub(feet)
      .applyQuaternion(this.#leanQ)
      .add(feet);
    this.#scratchQ2
      .copy(this.#leanQ)
      .multiply(this.#scratchQ3.set(poses[o + 3], poses[o + 4], poses[o + 5], poses[o + 6]));
    out[oo] = this.#scratchV.x;
    out[oo + 1] = this.#scratchV.y;
    out[oo + 2] = this.#scratchV.z;
    out[oo + 3] = this.#scratchQ2.x;
    out[oo + 4] = this.#scratchQ2.y;
    out[oo + 5] = this.#scratchQ2.z;
    out[oo + 6] = this.#scratchQ2.w;
  }

  /**
   * The middle between the ankles now, world.
   *
   * @param poses Where the parts are.
   * @returns The point (a scratch, valid until the next call).
   */
  #feetNow(poses: Float32Array): Vector3 {
    const out = this.#feet.set(0, 0, 0);
    let n = 0;
    for (let k = 0; k < this.#n; k += 1) {
      if (this.plan.parts[k].region !== 'foot') continue;
      out.x += poses[k * 7];
      out.y += poses[k * 7 + 1];
      out.z += poses[k * 7 + 2];
      n += 1;
    }
    return n > 0 ? out.multiplyScalar(1 / n) : out;
  }

  /**
   * Tell the bridge.
   *
   * @param name What happened.
   * @param words In plain words.
   * @param region The part hit, for a hit.
   */
  #say(name: RagdollEventName, words: string, region?: RagdollRegion): void {
    if (this.#onEvent === undefined) return;
    const source = this.phase === 'stand' ? this.#poses : this.#physPoses;
    this.#onEvent({
      name,
      words,
      hips: [source[0], source[1], source[2]],
      ...(region !== undefined ? { region } : {}),
    });
  }
}

/**
 * On its feet under a small blow, the parts the animation leads: the hips and the legs.
 *
 * @param region A part's region.
 * @returns True for a led part.
 */
function ledOnFeet(region: RagdollRegion): boolean {
  return region === 'hips' || region === 'thigh' || region === 'shin' || region === 'foot';
}

/**
 * A three vector as a tuple.
 *
 * @param v The vector.
 * @returns `[x, y, z]`.
 */
function toVec(v: Vector3Like): [number, number, number] {
  return [v.x, v.y, v.z];
}
