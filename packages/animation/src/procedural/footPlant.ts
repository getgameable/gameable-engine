/**
 * footPlant — the feet kept on the ground while a character moves.
 *
 * A locomotion clip is authored in place over a flat floor, and the character is carried
 * by its physics capsule. Wherever the two disagree the feet show it: a foot that is down
 * drifts over the ground (the blend of two gaits never carries the body at exactly the
 * capsule's speed), and on a slope or a step the feet float or sink. This layer runs after
 * the mixer and the life, and before the animator reads the pose:
 *
 * - **a foot that is down stays where it landed.** While a foot's contact is on (the clips'
 *   contact tracks, mixed on the walk blend's shared phase), the ball of the foot is held
 *   over the world point where it was when the contact began (the ankle, on a rig without
 *   a ball joint), on the ground's height there. It is the ball that is held, not the
 *   ankle: at the end of a walking step the heel lifts and the ankle travels on over the
 *   planted ball, and an ankle held back there drags the leg straight and the pelvis down.
 *   And it is held from where it comes to REST, not from where the contact begins: a
 *   contact begins while the foot is still gliding in to land, heel first with its toes
 *   up; held from that first moment, the foot stands a hand's width behind where the walk
 *   plants it for the whole stance, the leg behind cannot reach it, the pelvis dips at
 *   every step and the front knee bends at every heel strike.
 *   The hold eases in by itself (it starts at the pose's own place) and eases out when the
 *   contact ends; it never pulls the foot further than `maxPull` from where the pose puts
 *   it (the hold then drags), and it fades while the speed changes hard.
 * - **each foot stands on the ground under it.** The ground's height under the ankle (the
 *   host's `ground`, usually a physics ray) against the floor the character stands on lifts
 *   or lowers the foot, and the foot pitches to the ground's slope under it.
 * - **the ball of a foot does not sink into the ground.** While something says where the
 *   feet are (a take's contacts, the walk blend's), and for a second and a half after (a
 *   body handed back from a take settles into its own stance over about that long, and
 *   rising out of a crouched stop its feet went 5 cm under), a pose that has the ball of a
 *   foot deeper under the character's floor than `BALL_GIVE` (2.5 cm) has that foot
 *   lifted by the rest, the leg solved to the lifted foot. A landing that a blend carries
 *   in low (a jump from one take to another, a body eased out of its own stance) then
 *   stops there, and nothing pops: the lift is as deep as the pose is under, so it grows
 *   and goes as smoothly as the pose moves. Why 2.5 cm and not none: a walk's own takes
 *   have the ball up to 2 cm under for a frame or two at a landing (and the heel more, at
 *   the heel strike), and a leg that is nearly straight there bends 3 degrees at the knee
 *   for every millimetre its foot is lifted: lifting those would change the walk. Where a
 *   take stands a foot is the table's business (`buildMotionTable`: the floor per stance).
 * - **the legs are solved, the pelvis gives.** Each leg is a two-joint solve (the knee bends
 *   about its own hinge, the sole keeps the pose's turn); when a leg cannot reach its foot,
 *   the pelvis is lowered until it can.
 * - **a foot in the air is not planted, whatever says so.** A contact says what the TAKE's
 *   foot does; the foot drawn can be somewhere else for a moment: a body carried by a blend
 *   from the middle of a stride into a take that stands on that foot has it 10 to 15 cm
 *   up for half a second while it reads as down. Held there, it was pinned in the air and
 *   dragged (50 cm "while down" in a turn around to run), and a footstep was said for a
 *   foot that had not come down. So a foot lands (is held, and its step said) only once
 *   the pose has its sole within `LAND_M` of its floor (2.5 cm: a contact begins with the
 *   sole 1.2 cm up at the median and under 3 cm in nine landings of ten, and the feet left
 *   in the air never came under 3.3); until then it goes as the pose has it, and it is
 *   held from where it comes down, like any landing. Only the landing waits: a foot that
 *   is held stays held as its heel and then its ball rise at the end of its stance.
 * - **the heel at a landing, an option that is OFF** ({@link FootPlant.heel}). A walk's takes
 *   can have the heel of the landing foot some centimetres in the floor for a quarter of a
 *   second around each heel strike (the ankle itself under its standing height, the leg
 *   nearly straight). As posed (the default) the layer leaves that exactly as the take has
 *   it. `'knee'` raises that foot until the heel's pad stands on the floor and lets the
 *   knee take all of it; `'shared'` raises the pelvis by half of it as well, the other leg
 *   reaching down to keep its foot where it was, so the knee takes the other half. A leg
 *   that is nearly straight pays dearly: about 3 degrees of knee for the first millimetre
 *   and 25 for four centimetres. `'step'` raises the foot the same and sets it down
 *   further from the hip, along the ground, by as much as keeps the leg as long as the
 *   take has it: the knee and the hips stay, the step is longer (about 2.5 cm for each
 *   centimetre of heel), and the foot stays that far out until it lifts. All three change
 *   the look of a step; none is switched on anywhere.
 * - **a hold the leg cannot reach lets go.** The pelvis gives to the GROUND as far as it has
 *   to (a step down is stood on), but to a held foot only `HOLD_DROP` (4 cm: two and a
 *   half times the most a steady walk or run asks of it, and no more than a walk's own
 *   rise and fall). A hold that asks more is holding a foot the body has moved on from (a
 *   turn made over it, a take that stepped away): it is brought in to what the leg reaches
 *   at once and let go, the foot easing back to the pose's place, and is taken again at
 *   the foot's next landing. Without it the body sank onto both knees at the first step
 *   after a turn (15 cm under its standing height).
 * - **a knee is a hinge, and it bends one way.** The hinge's axis is read off the pose (the
 *   thigh across the shin) while the leg is clearly bent, and remembered in the thigh's own
 *   frame for the moments it is not: a walk's leg is straight for a third of every stride,
 *   and a straight leg says nothing about which way its knee points. The solve bends the
 *   knee about that axis, never the other way, so a held foot on a straight leg cannot
 *   flip the knee from one frame to the next.
 * - **a landing is said.** `onStep` hears every foot that comes down, for sound and dust:
 *   when the foot has come to rest on the ground (the end of the wait above), not when its
 *   contact begins. A take states a contact some frames before the foot stands (measured
 *   on a brisk walk: 88 ms before the heel stops, the ball still going a metre a second);
 *   said at the contact, a step sounded early and `measures.held` read 1 for a foot that
 *   was still travelling 5 to 7 cm with the pose. A foot that never rests (a skid) is said
 *   when its wait runs out, a quarter of a second at most; one that lifts before either,
 *   as it lifts: no landing goes unsaid.
 *
 * Off (`on = false`) or gated shut (`gate = 0`, a physics body reacting to a hit), the
 * layer writes nothing. Allocation-free after construction.
 */
import { Matrix4, type Object3D, Quaternion, Vector3 } from 'three/webgpu';

/** One leg the layer solves, by bone name. */
export interface FootPlantLeg {
  /** The thigh (the hip joint). */
  thigh: string;
  /** The shin (the knee). */
  shin: string;
  /** The foot (the ankle): what is held. */
  foot: string;
  /** The ball of the foot, when the rig has it: where the ground's slope is read to. */
  toe?: string;
}

/** SOMA's skeleton (`aosrig-v2`): its legs, left then right, as the feet's layer takes them. */
export const SOMA_FOOT_PLANT_LEGS: readonly FootPlantLeg[] = Object.freeze([
  Object.freeze({ thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' }),
  Object.freeze({ thigh: 'RightLeg', shin: 'RightShin', foot: 'RightFoot', toe: 'RightToeBase' }),
]);

/**
 * The ground's height under a world point: the world y of the ground at `(x, z)`, looked
 * for around the height `y` (the floor the character stands on); `NaN` when there is none.
 */
export type FootGround = (x: number, y: number, z: number) => number;

/** Options for {@link createFootPlant}. */
export interface FootPlantOptions {
  /** The rig root: the character's own frame (+Y up), its origin on the floor, the bones under it. */
  root: Object3D;
  /** The pelvis, by this rig's name. */
  hips: string;
  /** The legs, left then right (the order of the contacts). */
  legs: readonly FootPlantLeg[];
  /** The ground under a point; absent or null, the ground is the flat floor under the root. */
  ground?: FootGround | null;
  /**
   * Told when a foot comes down: the leg's index (0 left, 1 right) and the world point
   * where it landed (on the ground).
   */
  onStep?: (leg: number, x: number, y: number, z: number) => void;
  /** Seconds a released foot takes back to the pose's own place. Default 0.12. */
  easeOut?: number;
  /** The furthest a held foot is kept from where the pose puts it, metres. Default 0.12. */
  maxPull?: number;
  /** The most the ground may lift or lower a foot against the character's floor, metres. Default 0.5. */
  maxStep?: number;
  /** The most the pelvis is lowered for a leg that cannot reach, metres. Default 0.3. */
  maxDrop?: number;
}

/** What `update` needs from the frame. */
export interface FootPlantContext {
  /** Seconds since the last update. */
  dt: number;
  /**
   * Per leg, how much its foot is down (0 to 1; down from three quarters, so a foot is held
   * only while the clips of a blend agree it is down), or null when nothing says (an
   * explicit clip has the body): then no foot is held, the ground still lifts them.
   */
  contacts: ArrayLike<number> | null;
  /** The character's ground speed, metres a second. */
  speed: number;
  /**
   * Hold the feet that are down while the character stands too. Absent or false, no foot is
   * held under 0.15 m/s (a standing foot is the idle's own business). True when whole takes
   * move the body: a take says which feet are down while it stands, shifts its weight and
   * comes to rest, and those are the moments a foot must not creep.
   */
  holdAtRest?: boolean;
  /**
   * The furthest a held foot is kept from where the pose puts it this frame, metres, in
   * place of the layer's own `maxPull`. Whole takes joined by jumps need a longer leash
   * than a blend of cycles: at a jump the new take has the planted foot somewhere else, and
   * a foot let go there slides through the blend instead of staying down until it lifts.
   */
  maxPull?: number;
  /**
   * Whether the pose is still being carried from one take to another (a jump's blend dying
   * away). A foot that is down then is held from where it is at once, the leg taking what
   * is left of the blend, instead of going on with the pose until the pose's own foot has
   * come to rest: inside a blend it does not for a quarter of a second, and a foot on the
   * floor travels 8 to 12 cm at the first step of a walk. Not given: as without it.
   */
  carried?: boolean;
}

/** What the layer did this frame, for a measurement. */
export interface FootPlantMeasures {
  /** Per leg, 1 while its foot is held. */
  readonly held: Uint8Array;
  /** Per leg, how far the hold has the foot from the pose's place, metres. */
  readonly pull: Float32Array;
  /** Per leg, how far the ground lifts (+) or lowers the foot, metres. */
  readonly lift: Float32Array;
  /** Per leg, the ankle's world place after the solve: x, y, z. */
  readonly foot: Float32Array;
  /** How far the pelvis is lowered, metres. */
  pelvisDrop: number;
  /** How far the pelvis is raised for a sunk heel, metres (only with {@link FootPlant.heel} `'shared'`). */
  pelvisRise: number;
  /** Landings since the layer was made. */
  steps: number;
}

/** The feet's layer on a rig. */
export interface FootPlant {
  /** The switch: off, the layer writes nothing. */
  on: boolean;
  /** 1 lets the layer work; 0 shuts it at once (a physics body reacting to a hit). */
  gate: number;
  /** The ground under a point; null for the flat floor under the root. */
  ground: FootGround | null;
  /**
   * What is done about a heel the pose has under the floor at a landing. `'as-posed'` (the
   * default): nothing, the foot is where the take has it. `'knee'`: the foot is raised
   * until the heel's pad stands on the floor, the knee taking all of it. `'shared'`: the
   * same, with the pelvis raised by half the depth and the other leg reaching down.
   * `'step'`: the foot is raised the same and set down further from the hip, the leg as
   * long as the take has it, so the step is longer and the knee and the hips stay. An
   * option for a rehearsal: it changes the look of a step, and nothing switches it on.
   */
  heel: 'as-posed' | 'knee' | 'shared' | 'step';
  /**
   * How straight a leg the layer solves may be. `'bent'` (the default; left unset is the
   * same, to the last number): never over 0.995 of its length, so a leg the pose has
   * straighter than that is bent a little as soon as the layer moves it, and the pelvis is
   * lowered by what the bending takes (about 4 mm once a walking step, for the front leg
   * just before its heel lands). `'performed'`: where the pose has a leg straighter than
   * 0.995, as straight as the pose has it at that update and no straighter: the knee is
   * bent no more than the move bends it, and the pelvis is not lowered for it. A leg the
   * pose has more bent is bounded at 0.995 as always, and a leg is never asked to be
   * longer than its bones. Nothing switches it on.
   */
  legs: 'bent' | 'performed';
  /** What the layer did, after the last update. */
  readonly measures: FootPlantMeasures;
  /** Take last frame's writing off the bones the mixer did not write since. Before the mixer. */
  restore(): void;
  /**
   * Hold the feet and solve the legs over the posed bones. After the mixer and the life.
   *
   * @param context The frame.
   */
  update(context: FootPlantContext): void;
  /** Let every hold go at once (a teleport). */
  reset(): void;
}

/** A foot is down from this much contact: both clips of an even blend must say so. */
const DOWN_FROM = 0.75;
/** Slower than this the character stands: no foot is held (the life keeps a standing foot). */
const MOVING_MPS = 0.15;
/** A speed change gentler than this leaves the hold whole; `ACCEL_NONE` and over, none of it. */
const ACCEL_FULL = 3;
const ACCEL_NONE = 9;
/** Seconds the hold takes to fade when the speed changes hard, and to come back after. */
const HOLD_FADE_S = 0.06;
const HOLD_BACK_S = 0.15;
/**
 * The fastest the ground's lift moves a foot, metres a second: a slope is followed exactly
 * (a foot's ground changes at up to twice the speed times the slope), a step's edge is
 * taken over a twentieth of a second.
 */
const LIFT_MPS = 4;
/** Seconds the foot's pitch takes to follow the ground's slope. */
const PITCH_S = 0.07;
/**
 * The ball of a foot this far under the floor is left alone, metres (as deep as a walk's
 * own takes have it at a landing); what is deeper is lifted by the rest.
 */
const BALL_GIVE = 0.025;
/** Seconds the lift of a sunk foot takes to come and go when the feet become known or unknown. */
const SOLE_EASE_S = 0.12;
/**
 * A foot lands (is held, its step said) only once the pose has its sole this near its
 * floor, metres: higher, it is still in the air, whatever its contact says.
 */
const LAND_M = 0.025;
/** With {@link FootPlant.heel} `'shared'`: the share of a sunk heel's depth the pelvis is raised by. */
const HEEL_SHARE = 0.5;
/** ... and the seconds the pelvis takes to follow it, up and back. */
const HEEL_RISE_S = 0.05;
/** With {@link FootPlant.heel} `'step'`: how fast a foot goes out to its longer step and back, metres a second. */
const HEEL_STEP_MPS = 1.5;
/** The heel's pad: this share of the ankle-to-ball distance behind the ankle, on the sole. */
const HEEL_BACK = 0.35;
/** Seconds a sunk foot goes on being lifted after the feet were last known. */
const SOLE_AFTER_S = 1.5;
/** An ankle at rest is taken to stand between these heights over the rig's floor, metres. */
const ANKLE_LOWEST = 0.01;
const ANKLE_HIGHEST = 0.4;
/**
 * The most the pelvis is lowered for a HELD foot beyond what the ground itself asks, metres:
 * a hold that needs more lets go.
 */
const HOLD_DROP = 0.04;
/** The fastest the pelvis goes down, and comes back up, metres a second. */
const DROP_MPS = 2.5;
const RISE_MPS = 1;
/**
 * A foot that has touched is held from where the pose has the ball of it at rest: slower
 * over the ground than this (metres a second) or than this share of the body's speed,
 * whichever is more, or after this many seconds at the latest.
 */
const SETTLED_MPS = 0.15;
/** Slower than this the body stands, and a foot that is down is planted. Metres a second. */
const STANDING_MPS = 0.3;
const SETTLED_SHARE = 0.2;
const SETTLE_S = 0.25;
/**
 * A leg is solved only as far as this share of its full length (with `legs: 'performed'`,
 * as far as the pose has it where the pose has it straighter).
 */
const REACH = 0.995;
/** The steepest ground a foot pitches to, radians. */
const MAX_PITCH = (35 * Math.PI) / 180;
/**
 * How much the remembered hinge counts beside the pose's own reading, as the sine of a
 * bend: a knee bent 12 degrees or more says its own axis, a straighter one leans on the
 * axis remembered.
 */
const HINGE_KEEP = 0.2;
/** A knee bent at least this (the sine of 15 degrees) teaches the remembered hinge. */
const HINGE_CLEAR = 0.26;
/** Seconds the remembered hinge takes to follow a clearly bent knee. */
const HINGE_LEARN_S = 0.25;

/**
 * Create the feet's layer on a rig.
 *
 * @param options See {@link FootPlantOptions}.
 * @returns The layer.
 *
 * @example
 * ```ts
 * import { createAnimator, createFootPlant } from 'gameable/animation';
 *
 * const footPlant = createFootPlant({
 *   root: rigRoot,
 *   hips: 'Hips',
 *   legs: [
 *     { thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' },
 *     { thigh: 'RightLeg', shin: 'RightShin', foot: 'RightFoot', toe: 'RightToeBase' },
 *   ],
 *   ground: (x, y, z) => heightOfTheGround(x, z),
 *   onStep: (leg) => playStep(leg),
 * });
 * footPlant.on = true;
 * const animator = createAnimator({ root: rigRoot, expressionSpace, locomotion, footPlant });
 * ```
 */
export function createFootPlant(options: FootPlantOptions): FootPlant {
  const root = options.root;
  const easeOut = options.easeOut ?? 0.12;
  const maxPull = options.maxPull ?? 0.12;
  const maxStep = options.maxStep ?? 0.5;
  const maxDrop = options.maxDrop ?? 0.3;
  const onStep = options.onStep;

  // ---- the bones the layer reads and writes: the legs' chains up to the root, parents first
  const bones: Object3D[] = [];
  const parentOf: number[] = [];
  const add = (node: Object3D): number => {
    const at = bones.indexOf(node);
    if (at >= 0) return at;
    const parent = node.parent !== null && node.parent !== root ? add(node.parent) : -1;
    bones.push(node);
    parentOf.push(parent);
    return bones.length - 1;
  };
  const find = (name: string | undefined): number => {
    if (name === undefined) return -1;
    const node = root.getObjectByName(name);
    return node === undefined || node === root ? -1 : add(node);
  };
  const hips = find(options.hips);
  const legs = options.legs
    .map((l) => ({
      thigh: find(l.thigh),
      shin: find(l.shin),
      foot: find(l.foot),
      toe: find(l.toe),
    }))
    .filter(
      (l) =>
        l.thigh >= 0 &&
        l.shin >= 0 &&
        l.foot >= 0 &&
        parentOf[l.shin] === l.thigh &&
        parentOf[l.foot] === l.shin,
    );
  const N = bones.length;
  const L = legs.length;
  const rot = Array.from({ length: N }, () => new Quaternion());
  const pos = Array.from({ length: N }, () => new Vector3());

  // ---- what was written, and what was under it (see `restore`)
  const written: number[] = [];
  for (const l of legs)
    for (const i of [l.thigh, l.shin, l.foot]) if (!written.includes(i)) written.push(i);
  const baseQ = written.map(() => new Quaternion());
  const appliedQ = written.map(() => new Quaternion(NaN, NaN, NaN, NaN));
  const hipsBase = new Vector3();
  const hipsApplied = new Vector3(NaN, NaN, NaN);

  // ---- per leg
  const held = new Uint8Array(L);
  /** Per leg: 1 from when its hold let go (the leg could not reach it) until its contact ends. */
  const loose = new Uint8Array(L);
  /** Per leg: where the ankle goes with no hold on it (the pose's place, lifted), rig space. */
  const freePos = Array.from({ length: L }, () => new Vector3());
  const lockX = new Float32Array(L);
  const lockZ = new Float32Array(L);
  const lockLift = new Float32Array(L);
  /** Per leg: whether a held foot has come to rest, how long since it touched, and where the pose had the ball of it last frame. */
  const settled = new Uint8Array(L);
  const landed = new Float32Array(L);
  /** Per leg, 1 from a landing until its step has been said. */
  const unsaid = new Uint8Array(L);
  const wasX = new Float32Array(L);
  const wasZ = new Float32Array(L);
  const offX = new Float32Array(L);
  const offZ = new Float32Array(L);
  const lift = new Float32Array(L);
  const pitch = new Float32Array(L);
  const needsSolve = new Uint8Array(L);
  /**
   * Per leg, the sole as the rig stands at rest on its floor: the heel (the point of the
   * sole under the ankle) in the foot's own frame, how high the ball of the foot stands,
   * and whether the rig said (an ankle on the floor or far over it says nothing).
   */
  const heelAt = Array.from({ length: L }, () => new Vector3());
  /** Per leg, the heel's pad in the foot's own frame: on the sole, a little behind the ankle. */
  const padAt = Array.from({ length: L }, () => new Vector3());
  /** Per leg, with the heel option `'step'`: how far out over the ground the foot is set, world. */
  const stepX = new Float32Array(L);
  const stepZ = new Float32Array(L);
  const ballRest = new Float32Array(L);
  const soleKnown = new Uint8Array(L);
  const footPos = Array.from({ length: L }, () => new Vector3());
  const footRot = Array.from({ length: L }, () => new Quaternion());
  /** Per leg: the knee's hinge axis this frame (rig space), and remembered (the thigh's frame). */
  const hinge = Array.from({ length: L }, () => new Vector3());
  const hingeKept = Array.from({ length: L }, () => new Vector3());
  /** Per leg: 1 while the pose has the knee bent the wrong way about its hinge. */
  const kneeBack = new Uint8Array(L);
  const targetPos = Array.from({ length: L }, () => new Vector3());
  const pitchAxis = Array.from({ length: L }, () => new Vector3());
  const measures: FootPlantMeasures = {
    held: new Uint8Array(L),
    pull: new Float32Array(L),
    lift: new Float32Array(L),
    foot: new Float32Array(L * 3),
    pelvisDrop: 0,
    pelvisRise: 0,
    steps: 0,
  };
  /**
   * How straight a leg the layer solves may be this update, as a share of its length:
   * `REACH`, or the pose's own where the pose has it straighter and `legs` says so.
   */
  const straight = new Float64Array(L).fill(REACH);
  let drop = 0;
  /** How far the pelvis is raised for a sunk heel (the `'shared'` option), metres. */
  let rise = 0;
  let hold = 1;
  let lastSpeed = NaN;
  /** How much of a sunk foot's depth is lifted, 0 to 1: eased in while the feet are known. */
  let solid = 0;
  /** Seconds since something last said where the feet are. */
  let sinceKnown = Infinity;

  // ---- scratch
  const world = new Matrix4();
  const inverse = new Matrix4();
  const v = new Vector3();
  const v2 = new Vector3();
  const v3 = new Vector3();
  const q = new Quaternion();
  const q2 = new Quaternion();
  const delta = new Quaternion();
  const UP = new Vector3(0, 1, 0);
  const FWD = new Vector3(0, 0, 1);

  // The hinges as the rig stands now (at rest): a knee bends forward, about the rig's own
  // left-to-right axis, until a clearly bent leg says its axis better.
  for (let i = 0; i < N; i++) place(i);
  for (let k = 0; k < L; k++)
    hingeKept[k].set(1, 0, 0).applyQuaternion(q.copy(rot[legs[k].thigh]).invert());
  // The soles as the rig stands now (at rest, on its floor: the root's origin).
  for (let k = 0; k < L; k++) {
    const leg = legs[k];
    const ankleY = pos[leg.foot].y;
    if (!(ankleY > ANKLE_LOWEST && ankleY < ANKLE_HIGHEST)) continue;
    soleKnown[k] = 1;
    heelAt[k].set(0, -ankleY, 0).applyQuaternion(q.copy(rot[leg.foot]).invert());
    ballRest[k] = leg.toe >= 0 ? Math.max(0, Math.min(ankleY, pos[leg.toe].y)) : 0;
    padAt[k].set(0, -ankleY, 0);
    if (leg.toe >= 0) {
      padAt[k].x = -HEEL_BACK * (pos[leg.toe].x - pos[leg.foot].x);
      padAt[k].z = -HEEL_BACK * (pos[leg.toe].z - pos[leg.foot].z);
    }
    padAt[k].applyQuaternion(q.copy(rot[leg.foot]).invert());
  }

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

  /**
   * Turn bone `i` so that the rig-space direction from it to `from` points to `to`.
   *
   * @param i The bone.
   * @param from A point below the bone, rig space.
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
   * Solve leg `k` so its ankle stands at `targetPos[k]` (rig space), the knee staying in the
   * plane the pose had it in, the sole keeping the pose's turn and the ground's pitch.
   *
   * @param k The leg.
   */
  function solve(k: number): void {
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
    v.copy(targetPos[k]).sub(A);
    const dist = Math.min(v.length(), (l1 + l2) * straight[k]);
    if (dist < 1e-6) return;
    v.normalize();
    // The knee's side: off the line from the hip to the foot, at right angles to the hinge
    // (never "where the pose had the knee against that line": on a straight leg that is
    // noise, and it changes side when a held foot pulls the line across the knee).
    v3.copy(hinge[k]).addScaledVector(v, -hinge[k].dot(v));
    if (v3.lengthSq() < 1e-10) {
      v2.copy(FWD).addScaledVector(v, -FWD.dot(v));
      if (v2.lengthSq() < 1e-10) v2.set(1, 0, 0);
    } else v2.crossVectors(v, v3);
    v2.normalize();
    const cosA = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist);
    const along = l1 * Math.max(-1, Math.min(1, cosA));
    const up = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    v3.copy(A).addScaledVector(v, along).addScaledVector(v2, up);
    swing(leg.thigh, B, v3);
    place(leg.shin);
    place(leg.foot);
    v3.copy(A).addScaledVector(v, dist);
    swing(leg.shin, pos[leg.foot], v3);
    place(leg.foot);
    // The sole as the pose had it, pitched to the ground under it.
    q.copy(footRot[k]);
    if (Math.abs(pitch[k]) > 1e-5) q.premultiply(q2.setFromAxisAngle(pitchAxis[k], pitch[k]));
    bones[leg.foot].quaternion.copy(rot[leg.shin]).invert().multiply(q);
    place(leg.foot);
  }

  /** Nothing held, nothing lifted, nothing written. */
  function letGo(): void {
    held.fill(0);
    loose.fill(0);
    unsaid.fill(0);
    offX.fill(0);
    offZ.fill(0);
    lift.fill(0);
    pitch.fill(0);
    drop = 0;
    hold = 1;
    lastSpeed = NaN;
    solid = 0;
    sinceKnown = Infinity;
    measures.held.fill(0);
    measures.pull.fill(0);
    measures.lift.fill(0);
    measures.pelvisDrop = 0;
    measures.pelvisRise = 0;
    rise = 0;
    stepX.fill(0);
    stepZ.fill(0);
    for (const applied of appliedQ) applied.set(NaN, NaN, NaN, NaN);
    hipsApplied.set(NaN, NaN, NaN);
  }

  const layer: FootPlant = {
    on: false,
    gate: 1,
    ground: options.ground ?? null,
    heel: 'as-posed',
    legs: 'bent',
    measures,

    restore() {
      for (let w = 0; w < written.length; w++) {
        const b = bones[written[w]];
        if (b.quaternion.equals(appliedQ[w])) b.quaternion.copy(baseQ[w]);
      }
      if (hips >= 0 && bones[hips].position.equals(hipsApplied))
        bones[hips].position.copy(hipsBase);
    },

    reset() {
      letGo();
    },

    update(context) {
      if (!layer.on || layer.gate <= 0 || L === 0) {
        letGo();
        return;
      }
      const dt = context.dt > 0 ? context.dt : 0;
      root.updateWorldMatrix(true, false);
      world.copy(root.matrixWorld);
      inverse.copy(world).invert();
      // The pose as the mixer and the life left it.
      for (let i = 0; i < N; i++) place(i);
      for (let w = 0; w < written.length; w++) baseQ[w].copy(bones[written[w]].quaternion);
      if (hips >= 0) hipsBase.copy(bones[hips].position);
      // The floor the character stands on: the root's own origin.
      const floorY = v.set(0, 0, 0).applyMatrix4(world).y;

      // The hold fades while the speed changes hard, and comes back after.
      const speed = context.speed > 0 ? context.speed : 0;
      const accel = dt > 0 && !Number.isNaN(lastSpeed) ? Math.abs(speed - lastSpeed) / dt : 0;
      lastSpeed = speed;
      const wanted = 1 - Math.min(1, Math.max(0, (accel - ACCEL_FULL) / (ACCEL_NONE - ACCEL_FULL)));
      // (Eased both ways: a hold dropped in one frame is a foot, and its knee, jumping.)
      hold += (wanted - hold) * (1 - Math.exp(-dt / (wanted < hold ? HOLD_FADE_S : HOLD_BACK_S)));
      const moving = speed > MOVING_MPS || context.holdAtRest === true;
      const ground = layer.ground;
      const follow = dt > 0 ? 1 - Math.exp(-dt / PITCH_S) : 1;
      const liftStep = LIFT_MPS * dt;
      const release = dt > 0 ? Math.exp(-dt / easeOut) : 0;
      const leash =
        context.maxPull !== undefined && context.maxPull > 0 ? context.maxPull : maxPull;
      /** The deepest a heel's pad is under the floor this frame (only with the heel option on). */
      let heelDeepest = 0;
      // A sunk foot is lifted while something says where the feet are, and a little after
      // (eased in and out: the feet becoming known or unknown must not move a foot at once).
      sinceKnown = context.contacts !== null ? 0 : sinceKnown + dt;
      solid +=
        ((sinceKnown < SOLE_AFTER_S ? 1 : 0) - solid) *
        (dt > 0 ? 1 - Math.exp(-dt / SOLE_EASE_S) : 0);
      if (solid < 1e-4) solid = 0;

      for (let k = 0; k < L; k++) {
        const leg = legs[k];
        footPos[k].copy(pos[leg.foot]);
        footRot[k].copy(rot[leg.foot]);
        // How straight this leg may be solved: `REACH` of its length, or with
        // `legs: 'performed'` as straight as the pose has it now where that is straighter
        // (never longer than its bones).
        straight[k] = REACH;
        if (layer.legs === 'performed') {
          const whole =
            pos[leg.thigh].distanceTo(pos[leg.shin]) + pos[leg.shin].distanceTo(pos[leg.foot]);
          const own = whole > 1e-9 ? pos[leg.thigh].distanceTo(pos[leg.foot]) / whole : 0;
          if (own > REACH) straight[k] = Math.min(1, own);
        }
        // The knee's hinge: the pose's own reading (the thigh across the shin: as long as
        // the sine of the bend) beside the one remembered. What the pose reads ALONG the
        // remembered axis counts only when it bends the right way; what it reads across it
        // (the thigh's twist) always counts.
        v2.copy(pos[leg.shin]).sub(pos[leg.thigh]);
        v3.copy(pos[leg.foot]).sub(pos[leg.shin]);
        const lengths = v2.length() * v3.length();
        hinge[k].crossVectors(v2, v3);
        if (lengths > 1e-10) hinge[k].multiplyScalar(1 / lengths);
        else hinge[k].set(0, 0, 0);
        v.copy(hingeKept[k]).applyQuaternion(rot[leg.thigh]);
        const along = hinge[k].dot(v);
        kneeBack[k] = along < -1e-4 ? 1 : 0;
        if (along > HINGE_CLEAR && dt > 0) {
          // A clearly bent knee teaches the axis, in the thigh's own frame.
          v2.copy(hinge[k]).normalize().applyQuaternion(q.copy(rot[leg.thigh]).invert());
          hingeKept[k].lerp(v2, 1 - Math.exp(-dt / HINGE_LEARN_S)).normalize();
        }
        hinge[k].addScaledVector(v, Math.max(0, along) - along + HINGE_KEEP).normalize();
        // The ankle in the world, and the ground under it against the character's floor.
        v.copy(pos[leg.foot]).applyMatrix4(world);
        const ax = v.x;
        const ay = v.y;
        const az = v.z;
        let under = ground === null ? floorY : ground(ax, floorY, az);
        if (!Number.isFinite(under)) under = floorY;
        const groundLift = Math.max(-maxStep, Math.min(maxStep, under - floorY));
        const down = moving && context.contacts !== null && context.contacts[k] >= DOWN_FROM;
        // What is held over the ground: the ball of the foot, where the rig has one.
        let hx = ax;
        let hz = az;
        if (leg.toe >= 0) {
          v2.copy(pos[leg.toe]).applyMatrix4(world);
          hx = v2.x;
          hz = v2.z;
        }
        // The pose's sole against the character's floor: the heel, and the ball of the foot
        // against its height at rest (straight down, however the foot is pitched). Over 0
        // it is up off the floor, under 0 sunk into it. `up` is the lower of the two;
        // `ballUp` the ball's alone (the heel's, on a rig without a ball joint).
        let up = 0;
        let ballUp = 0;
        if (soleKnown[k] === 1) {
          v2.copy(heelAt[k]).applyQuaternion(rot[leg.foot]).add(pos[leg.foot]);
          up = v2.applyMatrix4(world).y - floorY;
          ballUp = up;
          if (leg.toe >= 0) {
            v2.copy(pos[leg.toe]);
            v2.y -= ballRest[k];
            ballUp = v2.applyMatrix4(world).y - floorY;
            up = Math.min(up, ballUp);
          }
        }
        if (down && held[k] === 0 && loose[k] === 0 && up <= LAND_M) {
          // It lands: held from now on where it is DRAWN, which is the pose's place plus
          // whatever is left of its last hold easing out (a foot that comes down again
          // within a tenth of a second of lifting must not snap back to the pose).
          held[k] = 1;
          lockX[k] = hx + offX[k];
          lockZ[k] = hz + offZ[k];
          lockLift[k] = under;
          settled[k] = 0;
          landed[k] = 0;
          unsaid[k] = 1;
        } else if (!down) {
          // (a foot that lifts before it ever came to rest: its step is said as it lifts)
          if (unsaid[k] === 1) {
            unsaid[k] = 0;
            measures.steps += 1;
            onStep?.(k, ax + offX[k], lockLift[k], az + offZ[k]);
          }
          held[k] = 0;
          loose[k] = 0;
        }
        // Where the ball of the foot comes to rest: a contact begins while the foot is
        // still gliding in to land (and, heel first, coming flat). Until the pose has the
        // ball of it slower over the ground than a fifth of the body's speed (and for
        // `SETTLE_S` at most), the foot goes as the pose has it, and what is left of its
        // last hold goes on easing out.
        if (held[k] === 1 && settled[k] === 0) {
          const over = dt > 0 ? Math.hypot(hx - wasX[k], hz - wasZ[k]) / dt : 0;
          // (A body that stands has its feet planted already: held where they are at once,
          // whatever a change of standing pose is doing to the pose's feet.)
          if (
            speed > STANDING_MPS &&
            over > Math.max(SETTLED_MPS, SETTLED_SHARE * speed) &&
            landed[k] < SETTLE_S &&
            context.carried !== true
          ) {
            landed[k] += dt;
            offX[k] *= release;
            offZ[k] *= release;
            lockX[k] = hx + offX[k];
            lockZ[k] = hz + offZ[k];
          } else {
            // It has come to rest (or its wait has run out): held here, and its step said.
            settled[k] = 1;
            if (unsaid[k] === 1) {
              unsaid[k] = 0;
              measures.steps += 1;
              onStep?.(k, ax + offX[k], lockLift[k], az + offZ[k]);
            }
          }
        }
        wasX[k] = hx;
        wasZ[k] = hz;
        // How far the pose has the ball of the foot under the character's floor, past what
        // is left alone.
        const sunk = Math.max(0, -ballUp - BALL_GIVE) * solid;
        // The heel option (off unless asked): how far the pose has the heel's pad under
        // the character's floor.
        let heelSunk = 0;
        if (layer.heel !== 'as-posed' && soleKnown[k] === 1 && solid > 0) {
          v2.copy(padAt[k]).applyQuaternion(rot[leg.foot]).add(pos[leg.foot]);
          heelSunk = Math.max(0, floorY - v2.applyMatrix4(world).y) * solid;
          if (heelSunk > heelDeepest) heelDeepest = heelSunk;
        }
        let wantLift = groundLift;
        if (held[k] === 1) {
          let dx = lockX[k] - hx;
          let dz = lockZ[k] - hz;
          const far = Math.hypot(dx, dz);
          if (far > leash) {
            // Too far to hold: the hold drags behind the pose.
            dx *= leash / far;
            dz *= leash / far;
            lockX[k] = hx + dx;
            lockZ[k] = hz + dz;
          }
          offX[k] = dx;
          offZ[k] = dz;
          // The ground where it landed, as the character's floor moves under it.
          wantLift = Math.max(-maxStep, Math.min(maxStep, lockLift[k] - floorY));
        } else {
          offX[k] *= release;
          offZ[k] *= release;
        }
        // (the ground carries the pose's own height over its floor; a sole the pose has
        // under its floor is as far under the ground, and is lifted by that much more)
        wantLift += Math.max(sunk, heelSunk);
        lift[k] += Math.max(-liftStep, Math.min(liftStep, wantLift - lift[k]));
        // The ground's slope from the ankle to the ball of the foot.
        let slope = 0;
        if (ground !== null && leg.toe >= 0) {
          v2.copy(pos[leg.toe]).applyMatrix4(world);
          const run = Math.hypot(v2.x - ax, v2.z - az);
          if (run > 0.03) {
            const ahead = ground(v2.x, floorY, v2.z);
            if (Number.isFinite(ahead))
              slope = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, Math.atan2(ahead - under, run)));
            // Toe up by `slope`: a turn about (foot's way) x up, in the rig's frame.
            v3.set(v2.x - ax, 0, v2.z - az).transformDirection(inverse);
            pitchAxis[k].copy(v3).cross(UP).normalize();
          }
        }
        pitch[k] += (slope - pitch[k]) * follow;
        // The heel option `'step'` (off unless asked): the raised foot goes out from the hip
        // over the ground until the leg is as long as the pose has it (never past its
        // reach). A held foot keeps what it landed with and only ever goes further out.
        if (layer.heel === 'step' || stepX[k] !== 0 || stepZ[k] !== 0) {
          let wantX = held[k] === 1 ? stepX[k] : 0;
          let wantZ = held[k] === 1 ? stepZ[k] : 0;
          const raised = layer.heel === 'step' ? Math.min(heelSunk, Math.max(0, lift[k])) : 0;
          if (raised > 1e-5) {
            v2.copy(pos[leg.thigh]).applyMatrix4(world);
            const dx = ax - v2.x;
            const dy = ay - v2.y;
            const dz = az - v2.z;
            const across = Math.hypot(dx, dz);
            const reach =
              (pos[leg.thigh].distanceTo(pos[leg.shin]) + pos[leg.foot].distanceTo(pos[leg.shin])) *
              REACH;
            const long = Math.min(reach, Math.hypot(across, dy));
            const out =
              Math.sqrt(Math.max(0, long * long - (dy + raised) * (dy + raised))) - across;
            if (across > 0.02 && out > Math.hypot(wantX, wantZ)) {
              wantX = (dx / across) * out;
              wantZ = (dz / across) * out;
            }
          }
          const far = Math.hypot(wantX - stepX[k], wantZ - stepZ[k]);
          const go = far > 1e-6 ? Math.min(1, (HEEL_STEP_MPS * dt) / far) : 1;
          stepX[k] += (wantX - stepX[k]) * go;
          stepZ[k] += (wantZ - stepZ[k]) * go;
        }
        // Where the ankle goes: the hold over the ground (world), then into the rig's frame.
        const gx = offX[k] * hold;
        const gz = offZ[k] * hold;
        // (A knee the pose bends the wrong way is always solved: it bends the right way by
        // as much, with the foot where it was, so nothing jumps when a hold begins.)
        needsSolve[k] =
          Math.abs(gx) > 1e-5 ||
          Math.abs(gz) > 1e-5 ||
          Math.abs(lift[k]) > 1e-5 ||
          Math.abs(pitch[k]) > 1e-5 ||
          stepX[k] !== 0 ||
          stepZ[k] !== 0 ||
          kneeBack[k] === 1
            ? 1
            : 0;
        targetPos[k]
          .set(ax + gx + stepX[k], ay + lift[k], az + gz + stepZ[k])
          .applyMatrix4(inverse);
        freePos[k].set(ax + stepX[k], ay + lift[k], az + stepZ[k]).applyMatrix4(inverse);
        // (held: in place. Until it has come to rest it goes with the pose.)
        measures.held[k] = held[k] === 1 && settled[k] === 1 ? 1 : 0;
        measures.pull[k] = Math.hypot(gx, gz);
        measures.lift[k] = lift[k];
      }

      // A hold the leg cannot reach lets go: the pelvis gives to the ground as far as it
      // must, to a held foot `HOLD_DROP` more and no further.
      let free = 0;
      for (let k = 0; k < L; k++) {
        const leg = legs[k];
        const reach =
          (pos[leg.thigh].distanceTo(pos[leg.shin]) + footPos[k].distanceTo(pos[leg.shin])) *
          straight[k];
        v.copy(freePos[k]).sub(pos[leg.thigh]);
        const across = v.x * v.x + v.z * v.z;
        if (across < reach * reach) free = Math.max(free, -v.y - Math.sqrt(reach * reach - across));
      }
      const most = Math.min(maxDrop, Math.max(0, free)) + HOLD_DROP;
      for (let k = 0; k < L; k++) {
        if (held[k] === 0 || measures.pull[k] < 1e-4) continue;
        const leg = legs[k];
        const reach =
          (pos[leg.thigh].distanceTo(pos[leg.shin]) + footPos[k].distanceTo(pos[leg.shin])) *
          straight[k];
        v.copy(targetPos[k]).sub(pos[leg.thigh]);
        const across = v.x * v.x + v.z * v.z;
        // (how far out the leg reaches with the pelvis lowered by `most`)
        const down = -v.y - most;
        const out = down < reach ? reach * reach - down * down : 0;
        if (across <= out) continue;
        // The share of the pull the leg does reach: |p + share x g| = sqrt(out), p the pose's
        // place against the hip and g the pull, over the ground.
        v2.copy(freePos[k]).sub(pos[leg.thigh]);
        v3.copy(targetPos[k]).sub(freePos[k]);
        const a = v3.x * v3.x + v3.z * v3.z;
        const half = v2.x * v3.x + v2.z * v3.z;
        const c = v2.x * v2.x + v2.z * v2.z - out;
        let share = 0;
        if (c < 0 && a > 1e-12)
          share = Math.min(1, Math.max(0, (-half + Math.sqrt(half * half - a * c)) / a));
        targetPos[k].copy(freePos[k]).addScaledVector(v3, share);
        offX[k] *= share;
        offZ[k] *= share;
        measures.pull[k] *= share;
        held[k] = 0;
        loose[k] = 1;
        measures.held[k] = 0;
      }

      // The heel option `'shared'`: the pelvis is raised by a share of the deepest heel,
      // eased; every leg is then solved to where its foot was (0 unless the option is on).
      const riseWanted = layer.heel === 'shared' ? HEEL_SHARE * heelDeepest : 0;
      rise += (riseWanted - rise) * (dt > 0 ? 1 - Math.exp(-dt / HEEL_RISE_S) : 0);
      if (rise < 1e-5) rise = 0;
      measures.pelvisRise = rise;

      // The pelvis gives when a leg cannot reach its foot.
      let need = 0;
      for (let k = 0; k < L; k++) {
        // (A leg nothing pulls reaches its foot as the pose has it, however straight.)
        if (needsSolve[k] === 0 && rise === 0) continue;
        const leg = legs[k];
        const reach =
          (pos[leg.thigh].distanceTo(pos[leg.shin]) + footPos[k].distanceTo(pos[leg.shin])) *
          straight[k];
        v.copy(targetPos[k]).sub(pos[leg.thigh]);
        const across = v.x * v.x + v.z * v.z;
        if (across >= reach * reach) continue;
        need = Math.max(need, -v.y + rise - Math.sqrt(reach * reach - across));
      }
      need = Math.min(maxDrop, Math.max(0, need));
      drop +=
        need > drop ? Math.min(DROP_MPS * dt, need - drop) : Math.max(-RISE_MPS * dt, need - drop);
      if (drop < 1e-5) drop = 0;
      measures.pelvisDrop = drop;
      if ((drop > 0 || rise > 0) && hips >= 0) {
        const p = parentOf[hips];
        v.set(0, rise - drop, 0);
        if (p >= 0) v.applyQuaternion(q.copy(rot[p]).invert());
        bones[hips].position.add(v);
        for (let i = 0; i < N; i++) place(i);
      }
      for (let k = 0; k < L; k++) {
        if (needsSolve[k] === 1 || drop > 0 || rise > 0) solve(k);
        v.copy(pos[legs[k].foot]).applyMatrix4(world);
        measures.foot[k * 3] = v.x;
        measures.foot[k * 3 + 1] = v.y;
        measures.foot[k * 3 + 2] = v.z;
      }
      // What was written, for the next frame's `restore`.
      for (let w = 0; w < written.length; w++) appliedQ[w].copy(bones[written[w]].quaternion);
      if (hips >= 0) hipsApplied.copy(bones[hips].position);
    },
  };
  return layer;
}
