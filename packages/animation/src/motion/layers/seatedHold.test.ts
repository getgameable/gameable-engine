import { Bone, Group, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  createSeatedPose,
  type SeatedPose,
  type SeatedSpot,
  type SeatedSpots,
} from '../../procedural/seated';
import { parseMotionSet, type MotionTakeSource } from '../motionData';
import {
  createSeatedMoves,
  parseSeatedMoveSources,
  SEATED_MOVES_MODULE,
  type SeatedMoveEvent,
  type SeatedMoves,
} from './seatedMoves';
import { createUpperBodyLayer, type UpperBodyPlay } from './upperBodyLayer';

// A take that ends in a HELD pose, and what follows it. (The body, the bike and the way a
// take is written are the same as in seatedMoves.test.ts; they are repeated here so this
// file stands alone.)

const FPS = 30;
const DT = 1 / 60;
const DEG = Math.PI / 180;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

/** The joints the test set moves. */
const JOINTS = [
  'Hips',
  'Spine1',
  'Spine2',
  'Chest',
  'Neck1',
  'Neck2',
  'Head',
  ...['Left', 'Right'].flatMap((side) => [
    `${side}Shoulder`,
    `${side}Arm`,
    `${side}ForeArm`,
    `${side}Hand`,
    `${side}Leg`,
    `${side}Shin`,
    `${side}Foot`,
    `${side}ToeBase`,
  ]),
];

/**
 * A small SOMA-shaped body at rest, standing on the rig's origin and facing +z.
 *
 * @returns The rig root and its bones by name.
 */
function rig(): { root: Group; bone: (name: string) => Bone } {
  const root = new Group();
  const bones = new Map<string, Bone>();
  const add = (name: string, parent: Object3D, x: number, y: number, z: number): Bone => {
    const b = new Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    bones.set(name, b);
    return b;
  };
  const world = add('Root', root, 0, 0, 0);
  const hips = add('Hips', world, 0, 0.95, 0);
  const spine1 = add('Spine1', hips, 0, 0.1, 0);
  const spine2 = add('Spine2', spine1, 0, 0.12, 0);
  const chest = add('Chest', spine2, 0, 0.16, 0);
  const neck1 = add('Neck1', chest, 0, 0.14, 0);
  const neck2 = add('Neck2', neck1, 0, 0.05, 0);
  add('Head', neck2, 0, 0.06, 0);
  for (const [side, x] of [
    ['Left', 1],
    ['Right', -1],
  ] as const) {
    const collar = add(`${side}Shoulder`, chest, 0.04 * x, 0.1, 0);
    const arm = add(`${side}Arm`, collar, 0.15 * x, 0, 0);
    const fore = add(`${side}ForeArm`, arm, 0.02 * x, -0.28, 0);
    const hand = add(`${side}Hand`, fore, 0, -0.26, 0.02);
    const index = add(`${side}HandIndex1`, hand, 0, -0.085, 0.03);
    const middle = add(`${side}HandMiddle1`, hand, 0, -0.09, 0.005);
    add(`${side}HandPinky1`, hand, 0, -0.08, -0.03);
    add(`${side}HandMiddle2`, middle, 0, -0.04, 0);
    add(`${side}HandIndex2`, index, 0, -0.035, 0);
    const leg = add(`${side}Leg`, hips, 0.09 * x, -0.04, 0);
    const shin = add(`${side}Shin`, leg, 0.01 * x, -0.42, 0.01);
    const foot = add(`${side}Foot`, shin, 0, -0.41, -0.02);
    add(`${side}ToeBase`, foot, 0, -0.06, 0.13);
  }
  return {
    root,
    bone: (name) => {
      const found = bones.get(name);
      if (found === undefined) throw new Error(`no bone ${name}`);
      return found;
    },
  };
}

const spot = (x: number, y: number, z: number): SeatedSpot => ({
  position: new Vector3(x, y, z),
  quaternion: new Quaternion(),
});

/**
 * A motorbike's five spots, its seat 0.8 m up: the grips half a metre ahead, the rests
 * under the seat.
 *
 * @param ahead Metres the whole machine has gone ahead.
 * @returns The spots.
 */
function bike(ahead = 0): SeatedSpots {
  return {
    seat: spot(0, 0.8, ahead),
    hands: [spot(0.3, 0.82, 0.5 + ahead), spot(-0.3, 0.82, 0.5 + ahead)],
    feet: [spot(0.25, 0.35, -0.05 + ahead), spot(-0.25, 0.35, -0.05 + ahead)],
  };
}

/** A pose: each joint it names turned by a rotation; the rest as a body sat on a stool. */
type Pose = Record<string, Quaternion>;
const turn = (axis: Vector3, degrees: number): Quaternion =>
  new Quaternion().setFromAxisAngle(axis, degrees * DEG);
/** A body sat on a stool: the thighs forward, the shins down, the arms forward and down. */
const SAT: Pose = {
  LeftLeg: turn(X, -80),
  RightLeg: turn(X, -80),
  LeftShin: turn(X, 80),
  RightShin: turn(X, 80),
  LeftArm: turn(X, -55),
  RightArm: turn(X, -55),
};
/**
 * A swing out and back: 0 at a take's two ends, 1 at its middle.
 *
 * @param t Seconds into the take.
 * @param seconds The take's length.
 * @returns How far through the swing it is.
 */
const bump = (t: number, seconds: number): number => Math.sin((Math.PI * t) / seconds) ** 2;
/**
 * A way out that stays out: 0 at a take's start, 1 at its end, still at both.
 *
 * @param t Seconds into the take.
 * @param seconds The take's length.
 * @returns How far out it is.
 */
const out = (t: number, seconds: number): number => {
  const u = Math.min(1, Math.max(0, t / seconds));
  return u * u * (3 - 2 * u);
};

/**
 * A seated take.
 *
 * @param name The take's name.
 * @param seconds How long.
 * @param seated Its own block.
 * @param pose What it poses over the stool's pose, at a time into the take.
 * @returns The take, as a file states it.
 */
function take(
  name: string,
  seconds: number,
  seated: Record<string, unknown> | null,
  pose: (t: number) => Pose,
): MotionTakeSource & Record<string, unknown> {
  const frames = Math.round(seconds * FPS) + 1;
  const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const root: number[] = [];
  for (let f = 0; f < frames; f++) {
    const at = { ...SAT, ...pose(f / FPS) };
    root.push(0, 0.5, 0);
    for (const joint of JOINTS) {
      const q = joint in at ? at[joint] : new Quaternion();
      bones[joint].push(q.x, q.y, q.z, q.w);
    }
  }
  return {
    name,
    module: SEATED_MOVES_MODULE,
    fps: FPS,
    frames,
    bones,
    root,
    ...(seated !== null ? { seated } : {}),
  };
}

/**
 * A pelvis' own turn on every frame of a take, as a set keeps it beside the poses.
 *
 * @param seconds The take's length.
 * @param at The turn at a time into the take.
 * @returns `x y z w` a frame.
 */
function pelvisTrack(seconds: number, at: (t: number) => Quaternion): number[] {
  const frames = Math.round(seconds * FPS) + 1;
  const track: number[] = [];
  for (let f = 0; f < frames; f++) {
    const q = at(f / FPS);
    track.push(q.x, q.y, q.z, q.w);
  }
  return track;
}

/** How long the punch's way out and its way back last, seconds. */
const OUT_S = 0.6;
/** The frames the punch's way back stands still before it moves. */
const LEAD = 4;
/** The frames of the creeping punch's lead-in. */
const CREEP_LEAD = 6;

/**
 * The performer with his right arm a share of the way out to the right at shoulder height:
 * his chest and head turned with it, his pelvis swivelled 8 degrees on the seat. As a
 * performed set stores it: against a still pelvis, the pelvis' turn carried into the first
 * joint of the spine and the two thighs, counted from the take's OWN first frame.
 *
 * @param u How far out, 0 (riding) to 1.
 * @param first How far out he is on the take's first frame (1 for a take that starts out).
 * @returns The pose.
 */
const armOut = (u: number, first = 0): Pose => ({
  RightArm: turn(X, -55).slerp(turn(Z, -80), u),
  RightForeArm: turn(X, -35).slerp(turn(Z, -50), u),
  LeftForeArm: turn(X, -35),
  // (he leans 15 degrees forward as he rides: the rider on the bike leans further)
  Spine1: turn(Y, -8 * (u - first)).multiply(turn(X, 15)),
  LeftLeg: turn(Y, -8 * (u - first)).multiply(turn(X, -80)),
  RightLeg: turn(Y, -8 * (u - first)).multiply(turn(X, -80)),
  Spine2: turn(Y, -10 * u),
  Head: turn(Y, -12 * u),
});

/**
 * A set of takes that end in a held pose and takes that start from one.
 *
 * - `punch_out_right` ends with the arm `out`; `punch_back_right` starts there
 *   (`startsFrom`) and ends riding, after {@link LEAD} still frames;
 * - `grab_right` ends in the `carry`; `carry_hold_right` and `carry_return_right` start and
 *   end in it and state no `startsFrom` (as the first performed set's do not);
 * - `lean_hang_left`: a kick whose roll of the pelvis stays, a hand going with the body;
 * - `raise_right`: a take that is not a performed one (no `startsIn`) and ends `up`;
 * - `slump`: a hit taken (no limb acts) that ends `slumped`;
 * - `jab_right` and `lean_kick_left` end riding.
 *
 * @returns The file.
 */
const held = (): { takes: (MotionTakeSource & Record<string, unknown>)[] } => {
  const punch = { limb: 'right-arm', toward: 'right', trunk: 1 };
  /**
   * How far out the creeping punch is: a twentieth over its lead-in, then out and back over a second.
   *
   * @param t Seconds into the take.
   * @returns 0 (riding) to 1.
   */
  const creep = (t: number): number => {
    const lead = CREEP_LEAD / FPS;
    if (t < lead) return (0.05 * t) / lead;
    return 0.05 * (1 - (t - lead)) + 0.95 * bump(t - lead, 1);
  };
  const back = (t: number): number => 1 - out(Math.max(0, t - LEAD / FPS), OUT_S - LEAD / FPS);
  /**
   * The carry: the closed right hand beside the hip, the chest turned 20 degrees to it.
   *
   * @param u How far into the carry, 0 (riding) to 1.
   * @param sway A small move of the hand while it is held, degrees.
   * @returns The pose.
   */
  const carry = (u: number, sway = 0): Pose => ({
    RightArm: turn(X, -55).slerp(turn(X, 10 + sway), u),
    RightForeArm: turn(X, -35).slerp(turn(X, -70), u),
    LeftForeArm: turn(X, -35),
    Spine1: turn(X, 15),
    Spine2: turn(Y, -20 * u),
  });
  const roll = (u: number): Quaternion => turn(Z, 30 * u);
  return {
    takes: [
      take(
        'punch_out_right',
        OUT_S,
        {
          ...punch,
          kind: 'out',
          strikeFrame: 12,
          startsIn: 'riding',
          endsIn: 'out',
          pelvis: { hipsAsPerformed: pelvisTrack(OUT_S, (t) => turn(Y, -8 * out(t, OUT_S))) },
        },
        (t) => armOut(out(t, OUT_S)),
      ),
      take(
        'punch_back_right',
        OUT_S,
        {
          ...punch,
          kind: 'back',
          startsIn: 'out',
          endsIn: 'riding',
          startsFrom: { take: 'punch_out_right' },
          firstMovesFrame: LEAD,
          pelvis: { hipsAsPerformed: pelvisTrack(OUT_S, (t) => turn(Y, -8 * back(t))) },
        },
        (t) => armOut(back(t), 1),
      ),
      take(
        'grab_right',
        1,
        { ...punch, kind: 'grab', strikeFrame: 15, startsIn: 'riding', endsIn: 'carry' },
        (t) => carry(out(t, 1)),
      ),
      take(
        'carry_hold_right',
        1,
        { limb: 'right-arm', kind: 'hold', trunk: 1, startsIn: 'carry', endsIn: 'carry' },
        (t) => carry(1, 4 * bump(t, 1)),
      ),
      take(
        'carry_return_right',
        0.4,
        { limb: 'right-arm', kind: 'ret', trunk: 1, startsIn: 'carry', endsIn: 'carry' },
        // (it starts 3 degrees off where the hold ends: a performer never holds dead still)
        (t) => carry(1, 3 + 2 * bump(t, 0.4)),
      ),
      take(
        'throw_right',
        1,
        {
          limb: 'right-arm',
          kind: 'throw',
          toward: 'right',
          releaseFrame: 15,
          trunk: 1,
          startsIn: 'riding',
          endsIn: 'riding',
        },
        (t) => armOut(bump(t, 1)),
      ),
      take(
        'lean_hang_left',
        0.8,
        {
          limb: 'left-leg',
          kind: 'off',
          toward: 'left',
          trunk: 1,
          hands: 'follow',
          startsIn: 'riding',
          endsIn: 'hanging',
          pelvis: { hipsAsPerformed: pelvisTrack(0.8, (t) => roll(out(t, 0.8))) },
        },
        (t) => {
          const u = out(t, 0.8);
          return {
            Spine1: roll(u),
            RightLeg: roll(u).multiply(turn(X, -80)),
            LeftLeg: roll(u).multiply(turn(Y, 50 * u).multiply(turn(X, -60))),
            LeftShin: turn(X, 110 * (1 - u)),
          };
        },
      ),
      take('raise_right', 0.5, { limb: 'right-arm', trunk: 1, endsIn: 'up' }, (t) => ({
        RightArm: turn(X, -55 - 70 * out(t, 0.5)),
        Chest: turn(X, -10 * out(t, 0.5)),
      })),
      take('slump', 0.5, { kind: 'react', trunk: 1, endsIn: 'slumped' }, (t) => ({
        Spine2: turn(X, 12 * out(t, 0.5)),
        Head: turn(X, 9 * out(t, 0.5)),
      })),
      take(
        'jab_right',
        1.2,
        { ...punch, kind: 'strike', strikeFrame: 18, startsIn: 'riding', endsIn: 'riding' },
        (t) => armOut(bump(t, 1.2)),
      ),
      take(
        'lean_kick_left',
        1.2,
        {
          limb: 'left-leg',
          kind: 'strike',
          toward: 'left',
          strikeFrame: 18,
          trunk: 1,
          startsIn: 'riding',
          endsIn: 'riding',
          pelvis: { hipsAsPerformed: pelvisTrack(1.2, (t) => roll(bump(t, 1.2))) },
        },
        (t) => {
          const b = bump(t, 1.2);
          return {
            Spine1: roll(b),
            RightLeg: roll(b).multiply(turn(X, -80)),
            LeftLeg: roll(b).multiply(turn(Y, 50 * b).multiply(turn(X, -60))),
            LeftShin: turn(X, 110 * (1 - b)),
          };
        },
      ),
      // two takes that are not performed ones (no `startsIn`) and end riding; each states
      // the frame he first moves on (the hit's blow, on frame 2, lies before it)
      take(
        'kick_right',
        1.2,
        { limb: 'right-leg', strikeFrame: 18, trunk: 0.5, firstMovesFrame: 4 },
        (t) => ({
          RightLeg: turn(Y, -50 * bump(t, 1.2)).multiply(turn(X, -80)),
          RightShin: turn(X, 80 * (1 - bump(t, 1.2))),
          Spine2: turn(Y, 20 * bump(t, 1.2)),
        }),
      ),
      take(
        'hit_left',
        1,
        { kind: 'react', toward: 'left', strikeFrame: 2, trunk: 1, firstMovesFrame: 6 },
        (t) => ({
          Spine2: turn(Z, 14 * bump(t, 1)),
          Head: turn(Z, 10 * bump(t, 1)),
        }),
      ),
      // a punch with a lead-in of six frames in which he is NOT quite still (he creeps a
      // twentieth of the way out): what his turns are counted from must stay his first frame
      take(
        'creep_right',
        1.2,
        {
          ...punch,
          kind: 'strike',
          strikeFrame: CREEP_LEAD + 15,
          startsIn: 'riding',
          endsIn: 'riding',
          firstMovesFrame: CREEP_LEAD,
        },
        (t) => armOut(creep(t)),
      ),
      // frames the performer first moves on that are no frame of the take
      take('lead_late', 0.5, { limb: 'right-arm', firstMovesFrame: 400 }, () => ({})),
      take('lead_odd', 0.5, { limb: 'right-arm', firstMovesFrame: 'soon' }, () => ({})),
    ],
  };
};

/**
 * A set's file.
 *
 * @param takes Its takes; left out, the held set's.
 * @returns The file.
 */
const file = (takes = held().takes): unknown => ({
  format: 'soma-motion',
  version: 1,
  name: 'riding-hold-test',
  takes,
});

interface Stage {
  bone: (name: string) => Bone;
  seated: SeatedPose;
  moves: SeatedMoves;
  events: SeatedMoveEvent[];
  spots: SeatedSpots;
  /** One frame: the writing off, then the pose with the moves laid over it. */
  frame(spots?: SeatedSpots): void;
}

/**
 * A rider on a bike with a set's seated takes.
 *
 * @param json The set's file; left out, the held set's.
 * @returns The stage, ten frames in (the rider sits).
 */
function stage(json: unknown = file()): Stage {
  const { root, bone } = rig();
  const seated = createSeatedPose({ root });
  if (seated === null) throw new Error('no seated pose');
  const events: SeatedMoveEvent[] = [];
  const moves = createSeatedMoves({
    root,
    data: parseMotionSet(json, { modules: [SEATED_MOVES_MODULE] }),
    moves: parseSeatedMoveSources(json).moves,
    onEvent: (event) => events.push({ ...event }),
  });
  if (moves === null) throw new Error('no seated moves');
  const made: Stage = {
    bone,
    seated,
    moves,
    events,
    spots: bike(),
    frame(spots) {
      if (spots !== undefined) made.spots = spots;
      moves.restore();
      seated.restore();
      seated.apply(made.spots, DT, moves);
    },
  };
  for (let i = 0; i < 10; i++) made.frame();
  return made;
}

/** Every bone a test looks at: the set's joints and two knuckles. */
const BONES = [...JOINTS, 'LeftHandMiddle1', 'RightHandMiddle2'];

/**
 * Every bone's turn and the hips' place, as numbers.
 *
 * @param bone The rig's bones by name.
 * @returns The numbers.
 */
function drawn(bone: (name: string) => Bone): number[] {
  const numbers: number[] = [];
  for (const name of BONES) {
    const q = bone(name).quaternion;
    numbers.push(q.x, q.y, q.z, q.w);
  }
  const hips = bone('Hips').position;
  numbers.push(hips.x, hips.y, hips.z);
  return numbers;
}

/**
 * Every bone's own turn, kept.
 *
 * @param bone The rig's bones by name.
 * @returns The turns, in the order of {@link BONES}.
 */
const turnsOf = (bone: (name: string) => Bone): Quaternion[] =>
  BONES.map((name) => bone(name).quaternion.clone());

/**
 * The turn between two rotations, degrees: exact for the smallest turns (a rotation read
 * from single-precision numbers is not of length one to the last bit, and the angle taken
 * from the two rotations' product alone then reads 0.03 degrees where nothing turned).
 *
 * @param a One rotation.
 * @param b The other.
 * @returns Degrees.
 */
function angleOf(a: Quaternion, b: Quaternion): number {
  const r = a.clone().invert().multiply(b);
  return (2 * Math.atan2(Math.hypot(r.x, r.y, r.z), Math.abs(r.w))) / DEG;
}

/**
 * The largest turn of any bone between two frames, degrees.
 *
 * @param a The turns on one frame.
 * @param b The turns on the other.
 * @returns Degrees.
 */
const mostTurn = (a: readonly Quaternion[], b: readonly Quaternion[]): number =>
  a.reduce((most, q, k) => Math.max(most, angleOf(q, b[k])), 0);

/**
 * The largest difference between two frames' numbers.
 *
 * @param a One frame's numbers.
 * @param b The other's.
 * @returns The largest difference.
 */
const mostOff = (a: readonly number[], b: readonly number[]): number =>
  a.reduce((most, x, k) => Math.max(most, Math.abs(x - b[k])), 0);

const worldOf = (bone: Object3D): Vector3 => bone.getWorldPosition(new Vector3());
const facingOf = (bone: Object3D): Quaternion => bone.getWorldQuaternion(new Quaternion());

/**
 * Play on until no take plays.
 *
 * @param s The stage.
 * @returns The frames drawn.
 */
function toTheEnd(s: Stage): number {
  let frames = 0;
  while (s.moves.playing && frames < 600) {
    s.frame();
    frames += 1;
  }
  return frames;
}

/**
 * The rider's pose alone on the bike, with nothing laid over it.
 *
 * @returns Its numbers.
 */
function alone(): number[] {
  const body = rig();
  createSeatedPose({ root: body.root })?.apply(bike(), DT);
  return drawn(body.bone);
}

/**
 * Play on and say how the body moved: the largest turn of any bone on the first frame, and
 * in any one frame.
 *
 * @param s The stage.
 * @param frames How many frames.
 * @returns The two turns, degrees.
 */
function watched(s: Stage, frames: number): { first: number; most: number } {
  let last = turnsOf(s.bone);
  let first = 0;
  let most = 0;
  for (let i = 0; i < frames; i++) {
    s.frame();
    const now = turnsOf(s.bone);
    const turned = mostTurn(now, last);
    if (i === 0) first = turned;
    most = Math.max(most, turned);
    last = now;
  }
  return { first, most };
}

describe("a take that does not end riding keeps its last pose (the request's `hold`)", () => {
  it("the punch's arm stays out after the take's last frame: nothing moves, `done` is said once, the limb counts as acting, and `held` says the pose", () => {
    const s = stage();
    const grip = worldOf(s.bone('RightHand'));
    const chestRest = facingOf(s.bone('Chest'));
    const hipsRest = facingOf(s.bone('Hips'));
    expect(s.moves.held).toBe('');
    expect(s.moves.play({ move: 'punch_out_right' })?.endsIn).toBe('out');
    // the take lasts 0.6 s: 36 drawn frames, its last frame the one `done` is said on
    expect(toTheEnd(s)).toBe(36);
    expect(s.events.map((e) => e.name)).toEqual(['started', 'contact', 'done']);
    expect(s.moves.held).toBe('out');
    expect(s.moves.playing).toBe(false);
    expect(s.moves.move).toBe('');
    // the arm is out (over 30 cm from its grip), the chest and the pelvis turned with it
    const hand = worldOf(s.bone('RightHand'));
    expect(hand.distanceTo(grip)).toBeGreaterThan(0.3);
    expect(angleOf(facingOf(s.bone('Chest')), chestRest)).toBeGreaterThan(12);
    expect(angleOf(facingOf(s.bone('Hips')), hipsRest)).toBeGreaterThan(7);
    // ---- held for three seconds. In the first second what is left of the take's own start
    // dies away (under a thousandth of a degree a frame, measured 0.0006 on the first held
    // frame); from then on every number is the same from frame to frame, to the last bit.
    let last = turnsOf(s.bone);
    let settled: number[] = [];
    for (let i = 0; i < 180; i++) {
      s.frame();
      const now = turnsOf(s.bone);
      expect(mostTurn(now, last)).toBeLessThan(1e-3);
      last = now;
      if (i === 60) settled = drawn(s.bone);
      if (i > 60) expect(drawn(s.bone)).toEqual(settled);
      // (the trunk is not held back for the arm that is out: it counts as acting)
      expect(s.moves.acting).toBe(1);
      expect(s.moves.held).toBe('out');
    }
    // the hand has not gone a hundredth of a millimetre from where the take's last frame laid it
    expect(worldOf(s.bone('RightHand')).distanceTo(hand)).toBeLessThan(1e-5);
    // the other three limbs are on their spots all the while
    for (const limb of [0, 2, 3]) expect(s.seated.miss[limb]).toBeLessThan(0.001);
    // nothing more was said
    expect(s.events.map((e) => e.name)).toEqual(['started', 'contact', 'done']);
  });

  it('the held pose goes with the seat: the machine moves on and the arm stays out beside it', () => {
    const s = stage();
    s.moves.play({ move: 'punch_out_right' });
    toTheEnd(s);
    for (let i = 0; i < 60; i++) s.frame();
    const from = worldOf(s.bone('RightHand')).sub(worldOf(s.bone('Hips')));
    for (let i = 1; i <= 60; i++) s.frame(bike(i * 0.3));
    expect(worldOf(s.bone('Hips')).z).toBeGreaterThan(17);
    const now = worldOf(s.bone('RightHand')).sub(worldOf(s.bone('Hips')));
    expect(now.distanceTo(from)).toBeLessThan(1e-5);
  });

  it('`stop` lets go of a held pose as it lets go of a playing take: eased back without a jump, onto the pose alone to the last bit; nothing is said of it', () => {
    const s = stage();
    s.moves.play({ move: 'punch_out_right' });
    toTheEnd(s);
    for (let i = 0; i < 30; i++) s.frame();
    expect(s.moves.stop()).toBe(true);
    expect(s.moves.held).toBe('');
    expect(s.moves.stop()).toBe(false);
    const back = watched(s, 400);
    // today's own let-go of the same take, on its last frame (`hold: false`)
    const today = stage();
    today.moves.play({ move: 'punch_out_right', hold: false });
    toTheEnd(today);
    const before = watched(today, 400);
    // it starts from standing still (0.87 degrees on the first frame, then 2.1, then 3.0:
    // no jump) and is never faster than today's let-go (9.7 degrees in a frame, the
    // forearm, ten frames in)
    expect(back.first).toBeLessThan(1);
    expect(back.most).toBeGreaterThan(0.5);
    expect(back.most).toBeLessThan(before.most + 0.5);
    expect(drawn(s.bone)).toEqual(alone());
    expect(s.moves.acting).toBe(-1);
    expect(s.events.map((e) => e.name)).toEqual(['started', 'contact', 'done']);
  });

  it('`hold: false` lets go on the last frame as before: the hand is eased back onto its grip', () => {
    const s = stage();
    const grip = worldOf(s.bone('RightHand'));
    s.moves.play({ move: 'punch_out_right', hold: false });
    expect(toTheEnd(s)).toBe(36);
    expect(s.moves.held).toBe('');
    expect(s.events.map((e) => e.name)).toEqual(['started', 'contact', 'done']);
    expect(worldOf(s.bone('RightHand')).distanceTo(grip)).toBeGreaterThan(0.3);
    const back = watched(s, 400);
    expect(back.first).toBeLessThan(1);
    expect(back.most).toBeLessThan(10.5);
    expect(worldOf(s.bone('RightHand')).distanceTo(grip)).toBeLessThan(1e-6);
    expect(drawn(s.bone)).toEqual(alone());
  });

  it('a hand that went with the body is kept with it: the roll of the pelvis stays and both the foot and the hand stay where they were laid', () => {
    const s = stage();
    const grip = worldOf(s.bone('LeftHand'));
    const rest = worldOf(s.bone('LeftFoot'));
    const hipsRest = facingOf(s.bone('Hips'));
    s.moves.play({ move: 'lean_hang_left' });
    expect(s.moves.also).toBe(0);
    expect(toTheEnd(s)).toBe(48);
    expect(s.moves.held).toBe('hanging');
    expect(watched(s, 60).most).toBeLessThan(0.01);
    const kept = drawn(s.bone);
    for (let i = 0; i < 120; i++) {
      s.frame();
      expect(drawn(s.bone)).toEqual(kept);
    }
    expect(s.moves.acting).toBe(2);
    expect(s.moves.also).toBe(0);
    expect(angleOf(facingOf(s.bone('Hips')), hipsRest)).toBeGreaterThan(20);
    expect(worldOf(s.bone('LeftHand')).distanceTo(grip)).toBeGreaterThan(0.03);
    expect(worldOf(s.bone('LeftFoot')).distanceTo(rest)).toBeGreaterThan(0.2);
    // the right hand and the right foot hold all the while
    expect(s.seated.miss[1]).toBeLessThan(0.001);
    expect(s.seated.miss[3]).toBeLessThan(0.001);
  });

  it('a take that is not a performed one, and a hit taken, are held the same way', () => {
    for (const [move, pose, limb, bone] of [
      ['raise_right', 'up', 1, 'RightArm'],
      ['slump', 'slumped', -1, 'Spine2'],
    ] as const) {
      const s = stage();
      const before = s.bone(bone).quaternion.clone();
      s.moves.play({ move });
      expect(toTheEnd(s)).toBe(30);
      expect(s.moves.held).toBe(pose);
      expect(s.events.map((e) => e.name)).toEqual(['started', 'done']);
      expect(angleOf(s.bone(bone).quaternion, before)).toBeGreaterThan(10);
      // (a take played as stored leaves its spot by a blend that is still dying away when a
      // take of half a second ends: it goes on dying under the hold, without a jump (0.57
      // degrees on the first held frame, less on every frame after), and three seconds on
      // nothing moves at all)
      expect(watched(s, 180).most).toBeLessThan(0.7);
      const kept = drawn(s.bone);
      for (let i = 0; i < 120; i++) {
        s.frame();
        expect(mostOff(drawn(s.bone), kept)).toBeLessThan(1e-9);
      }
      expect(angleOf(s.bone(bone).quaternion, before)).toBeGreaterThan(10);
      expect(s.moves.acting).toBe(limb);
      expect(s.moves.stop()).toBe(true);
      // left as before with `hold: false`
      const loose = stage();
      loose.moves.play({ move, hold: false });
      toTheEnd(loose);
      expect(loose.moves.held).toBe('');
      for (let i = 0; i < 400; i++) loose.frame();
      expect(drawn(loose.bone)).toEqual(alone());
    }
  });

  it('another move asked while a pose is held replaces it without a jump, and nothing is said failed', () => {
    const s = stage();
    s.moves.play({ move: 'punch_out_right' });
    toTheEnd(s);
    for (let i = 0; i < 20; i++) s.frame();
    expect(s.moves.play({ move: 'lean_kick_left' })).not.toBeNull();
    expect(s.moves.held).toBe('');
    const replaced = watched(s, 72);
    expect(s.moves.playing).toBe(false);
    // today's own: the punch replaced at its strike, the arm as far out
    const today = stage();
    today.moves.play({ move: 'jab_right' });
    for (let i = 0; i < 36; i++) today.frame();
    today.moves.play({ move: 'lean_kick_left' });
    const before = watched(today, 72);
    expect(replaced.first).toBeLessThan(1);
    expect(replaced.most).toBeLessThan(before.most + 0.5);
    expect(s.events.map((e) => e.name)).toEqual([
      'started',
      'contact',
      'done',
      'started',
      'contact',
      'done',
    ]);
    expect(today.events.map((e) => e.name)).toEqual([
      'started',
      'contact',
      'failed',
      'started',
      'contact',
      'done',
    ]);
    for (let i = 0; i < 400; i++) s.frame();
    expect(drawn(s.bone)).toEqual(alone());
  });

  it('a take that ends riding writes the same numbers to the last bit with `hold` left out, true and false', () => {
    for (const move of ['jab_right', 'lean_kick_left', 'kick_right', 'hit_left']) {
      const plain = stage();
      const kept = stage();
      const loose = stage();
      expect(plain.moves.play({ move })).not.toBeNull();
      expect(kept.moves.play({ move, hold: true })).not.toBeNull();
      expect(loose.moves.play({ move, hold: false })).not.toBeNull();
      let frames = 0;
      for (let i = 0; i < 200; i++) {
        for (const s of [plain, kept, loose]) s.frame();
        if (plain.moves.playing) frames += 1;
        const numbers = drawn(plain.bone);
        expect(drawn(kept.bone)).toEqual(numbers);
        expect(drawn(loose.bone)).toEqual(numbers);
        for (const s of [kept, loose]) {
          expect(s.moves.playing).toBe(plain.moves.playing);
          expect(s.moves.held).toBe('');
          expect(s.moves.acting).toBe(plain.moves.acting);
        }
      }
      expect(frames).toBeGreaterThan(50);
      expect(kept.events).toEqual(plain.events);
      expect(loose.events).toEqual(plain.events);
      expect(plain.events.at(-1)?.name).toBe('done');
    }
  });
});

/**
 * The largest turn of any joint of a take, as the set states it, over one drawn frame from a
 * frame of it: the take's own step there (a drawn frame is half a frame of the set).
 *
 * @param name The take.
 * @param frame The frame of the take the step starts on.
 * @returns Degrees.
 */
function ownStep(name: string, frame = 0): number {
  const source = held().takes.find((each) => each.name === name);
  if (source === undefined) throw new Error(`no take ${name}`);
  let most = 0;
  for (const joint of JOINTS) {
    const q = source.bones[joint];
    const at = (f: number): Quaternion =>
      new Quaternion(q[f * 4], q[f * 4 + 1], q[f * 4 + 2], q[f * 4 + 3]);
    most = Math.max(most, angleOf(at(frame), at(frame).slerp(at(frame + 1), DT * FPS)));
  }
  return most;
}

describe('a take that starts from a held pose goes on from it', () => {
  it("the punch's way out, the hold, the way back: no jump at the join, and the pair ends riding (the trunk within half a degree, the hand on its grip)", () => {
    const s = stage();
    const grip = worldOf(s.bone('RightHand'));
    const chestRest = facingOf(s.bone('Chest'));
    const hipsRest = facingOf(s.bone('Hips'));
    const headRest = facingOf(s.bone('Head'));
    s.moves.play({ move: 'punch_out_right' });
    toTheEnd(s);
    for (let i = 0; i < 60; i++) s.frame();
    // held: the chest 18 degrees off riding, the pelvis 8
    expect(angleOf(facingOf(s.bone('Chest')), chestRest)).toBeGreaterThan(15);
    expect(angleOf(facingOf(s.bone('Hips')), hipsRest)).toBeGreaterThan(7);
    const kept = turnsOf(s.bone);
    const hand = worldOf(s.bone('RightHand'));
    expect(s.moves.play({ move: 'punch_back_right' })?.take).toBe('punch_back_right');
    expect(s.moves.refusal).toBe('');
    expect(s.moves.held).toBe('');
    expect(s.moves.playing).toBe(true);
    // ---- the first frame: the take stands still for its first four frames, and so does she
    // (no joint turns by more than the take's own first step, which is nothing)
    s.frame();
    expect(ownStep('punch_back_right')).toBeLessThan(1e-9);
    expect(mostTurn(turnsOf(s.bone), kept)).toBeLessThan(1e-4);
    expect(worldOf(s.bone('RightHand')).distanceTo(hand)).toBeLessThan(1e-6);
    // ---- to the end: it is 0.6 s long (36 drawn frames)
    let frames = 1;
    let last = turnsOf(s.bone);
    let most = 0;
    while (s.moves.playing && frames < 400) {
      s.frame();
      frames += 1;
      const now = turnsOf(s.bone);
      most = Math.max(most, mostTurn(now, last));
      last = now;
    }
    expect(frames).toBe(36);
    // (the arm comes back as fast as it went out: 10.2 degrees in a frame at its fastest,
    // the forearm; on the way out 8.2)
    expect(most).toBeGreaterThan(3);
    expect(most).toBeLessThan(12);
    // on the take's last frame: the hand on its grip, the trunk and the pelvis on riding
    expect(worldOf(s.bone('RightHand')).distanceTo(grip)).toBeLessThan(5e-5);
    expect(angleOf(facingOf(s.bone('Chest')), chestRest)).toBeLessThan(0.5);
    expect(angleOf(facingOf(s.bone('Head')), headRest)).toBeLessThan(0.5);
    expect(angleOf(facingOf(s.bone('Hips')), hipsRest)).toBeLessThan(0.5);
    expect(s.events.map((e) => `${e.name} ${e.move}`)).toEqual([
      'started punch_out_right',
      'contact punch_out_right',
      'done punch_out_right',
      'started punch_back_right',
      'done punch_back_right',
    ]);
    // and it stays (under a millimetre, the bar of any take that ends riding: 0.56 mm at
    // most while the trunk's last turn dies away); afterwards the pose alone, to the last bit
    for (let i = 0; i < 90; i++) {
      s.frame();
      expect(worldOf(s.bone('RightHand')).distanceTo(grip)).toBeLessThan(1e-3);
      expect(angleOf(facingOf(s.bone('Chest')), chestRest)).toBeLessThan(0.5);
    }
    for (let i = 0; i < 300; i++) s.frame();
    expect(drawn(s.bone)).toEqual(alone());
  });

  it("the upper-body play's `relativeTo`: a take's turn counted from another take's first frame ends where that take began; counted from its own first frame it ends that far off", () => {
    const json = file();
    const data = parseMotionSet(json, { modules: [SEATED_MOVES_MODULE] });
    const table = { data, hipsJoint: data.joints.indexOf('Hips') };
    const TRUNK = ['Spine1', 'Spine2', 'Chest', 'Neck1', 'Neck2', 'Head'];
    /**
     * Play the way back on a body at rest, its turn laid on the body's own pose.
     *
     * @param relativeTo What the turn is counted from; left out, the take's own first frame.
     * @returns How far the middle of the spine and the head end from where they were, degrees.
     */
    const ends = (relativeTo?: UpperBodyPlay['relativeTo']): number[] | null => {
      const body = rig();
      const layer = createUpperBodyLayer({ root: body.root, table, masks: { trunk: TRUNK } });
      layer.on = true;
      const taken = layer.play({
        take: 'punch_back_right',
        mask: 'trunk',
        relative: true,
        spineShare: 1,
        hold: true,
        ...(relativeTo !== undefined ? { relativeTo } : {}),
      });
      if (!taken) return null;
      const rest = ['Spine2', 'Head'].map((name) => body.bone(name).quaternion.clone());
      for (let i = 0; i < 240; i++) {
        layer.restore();
        layer.update(DT);
      }
      return ['Spine2', 'Head'].map((name, k) => angleOf(body.bone(name).quaternion, rest[k]));
    };
    // as before: counted from its own first frame (the arm-out pose, the chest 10 degrees
    // and the head 12 turned), it ends 10 and 12 degrees the other way
    const own = ends();
    expect(own?.[0]).toBeGreaterThan(9.9);
    expect(own?.[0]).toBeLessThan(10.1);
    expect(own?.[1]).toBeGreaterThan(11.9);
    // counted from the first frame of the way OUT, it STARTS 10 and 12 degrees turned and ends on zero
    const from = ends({ take: 'punch_out_right' });
    expect(from?.[0]).toBeLessThan(0.01);
    expect(from?.[1]).toBeLessThan(0.01);
    // (a moment of that take may be named: its last frame is the pose this one starts in)
    const late = ends({ take: 'punch_out_right', at: OUT_S });
    expect(late?.[0]).toBeGreaterThan(9.9);
    // a take the set does not have refuses the play
    expect(ends({ take: 'no_such_take' })).toBeNull();
  });

  it('asked when its pose is not held it is REFUSED and nothing changes: from riding, while the take before it still plays, while another pose is held', () => {
    // ---- from riding
    const s = stage();
    expect(s.moves.play({ move: 'punch_back_right' })).toBeNull();
    expect(s.moves.refusal).toBe('not-in-pose');
    expect(s.moves.playing).toBe(false);
    expect(s.moves.acting).toBe(-1);
    for (let i = 0; i < 60; i++) {
      s.frame();
      expect(drawn(s.bone)).toEqual(alone());
    }
    expect(s.events).toEqual([]);
    expect(s.moves.play({ move: 'somersault' })).toBeNull();
    expect(s.moves.refusal).toBe('unknown-move');
    // ---- while the way out still plays, and while the carry is held: the same numbers as
    // on a twin of which nothing was asked, to the last bit
    for (const [first, wait] of [
      ['punch_out_right', 20],
      ['grab_right', 90],
    ] as const) {
      const asked = stage();
      const twin = stage();
      for (const each of [asked, twin]) {
        expect(each.moves.play({ move: first })).not.toBeNull();
        expect(each.moves.refusal).toBe('');
        for (let i = 0; i < wait; i++) each.frame();
      }
      expect(asked.moves.held).toBe(first === 'grab_right' ? 'carry' : '');
      expect(asked.moves.play({ move: 'punch_back_right' })).toBeNull();
      expect(asked.moves.refusal).toBe('not-in-pose');
      for (let i = 0; i < 120; i++) {
        asked.frame();
        twin.frame();
        expect(drawn(asked.bone)).toEqual(drawn(twin.bone));
        expect(asked.moves.held).toBe(twin.moves.held);
        expect(asked.moves.playing).toBe(twin.moves.playing);
      }
      expect(asked.events).toEqual(twin.events);
    }
  });

  it('the carry: the grab, the hold as he holds it, its last frames, each going on from the pose held, the chest staying turned; then let go', () => {
    const s = stage();
    const grip = worldOf(s.bone('RightHand'));
    const chestRest = facingOf(s.bone('Chest'));
    s.moves.play({ move: 'grab_right' });
    expect(toTheEnd(s)).toBe(60);
    for (let i = 0; i < 20; i++) s.frame();
    expect(s.moves.held).toBe('carry');
    const carried = angleOf(facingOf(s.bone('Chest')), chestRest);
    expect(carried).toBeGreaterThan(15);
    // (the carry takes name no `startsFrom`: their neutral is the one take that leads into the carry)
    for (const [move, frames, firstMost, most] of [
      // the hold starts on the very pose the grab ends in
      ['carry_hold_right', 60, 0.01, 0.5],
      // its last frames start 3 degrees off the pose held: it comes in from standing still
      // (0.075 degrees on the first frame, 0.66 at its fastest)
      ['carry_return_right', 24, 0.1, 0.9],
    ] as const) {
      let last = turnsOf(s.bone);
      let lastHand = worldOf(s.bone('RightHand'));
      expect(s.moves.play({ move })?.take).toBe(move);
      let count = 0;
      let top = 0;
      while (s.moves.playing && count < 400) {
        s.frame();
        const now = turnsOf(s.bone);
        const turned = mostTurn(now, last);
        if (count === 0) expect(turned).toBeLessThan(firstMost);
        top = Math.max(top, turned);
        const hand = worldOf(s.bone('RightHand'));
        // the hand never jumps (under 4 mm in a frame), and the chest stays turned as in the carry
        expect(hand.distanceTo(lastHand)).toBeLessThan(0.004);
        expect(Math.abs(angleOf(facingOf(s.bone('Chest')), chestRest) - carried)).toBeLessThan(0.5);
        last = now;
        lastHand = hand;
        count += 1;
      }
      expect(count).toBe(frames);
      expect(top).toBeLessThan(most);
      expect(s.moves.held).toBe('carry');
      expect(worldOf(s.bone('RightHand')).distanceTo(grip)).toBeGreaterThan(0.3);
      for (let i = 0; i < 20; i++) s.frame();
    }
    // ---- no return was performed: the hand goes back by the layer's own ease, by a stop
    // or by the last take asked with `hold: false`
    expect(s.moves.play({ move: 'carry_return_right', hold: false })).not.toBeNull();
    toTheEnd(s);
    expect(s.moves.held).toBe('');
    // (the let-go on a take's last frame, as before: 1.25 degrees on its first frame)
    expect(watched(s, 400).first).toBeLessThan(2);
    expect(worldOf(s.bone('RightHand')).distanceTo(grip)).toBeLessThan(1e-6);
    expect(drawn(s.bone)).toEqual(alone());
    expect(s.events.filter((e) => e.name === 'failed')).toEqual([]);
    expect(s.events.filter((e) => e.name === 'done').map((e) => e.move)).toEqual([
      'grab_right',
      'carry_hold_right',
      'carry_return_right',
      'carry_return_right',
    ]);
  });

  it('a take that starts riding, asked while a pose is held on its limb (a throw after the carry), replaces it without a jump and ends riding', () => {
    const s = stage();
    const grip = worldOf(s.bone('RightHand'));
    s.moves.play({ move: 'grab_right' });
    toTheEnd(s);
    for (let i = 0; i < 20; i++) s.frame();
    const kept = turnsOf(s.bone);
    const hand = worldOf(s.bone('RightHand'));
    expect(s.moves.play({ move: 'throw_right' })?.startsIn).toBe('riding');
    expect(s.moves.held).toBe('');
    s.frame();
    // the first frame: 0.38 degrees at most, the hand 2.2 mm (the limb's place and the way
    // its elbow points are carried over from the pose held)
    expect(mostTurn(turnsOf(s.bone), kept)).toBeLessThan(0.6);
    expect(worldOf(s.bone('RightHand')).distanceTo(hand)).toBeLessThan(0.004);
    const rest = watched(s, 59);
    expect(s.moves.playing).toBe(false);
    expect(rest.most).toBeLessThan(13);
    expect(s.events.map((e) => e.name)).toEqual([
      'started',
      'contact',
      'done',
      'started',
      'release',
      'done',
    ]);
    // it ends riding: the hand within 5 mm of its grip on the last frame (what is left of
    // the carry-over still dying), on it to the last bit afterwards
    expect(worldOf(s.bone('RightHand')).distanceTo(grip)).toBeLessThan(0.005);
    for (let i = 0; i < 400; i++) s.frame();
    expect(drawn(s.bone)).toEqual(alone());
  });
});

describe("a take's still lead-in may be skipped (the request's `skipLead`)", () => {
  it('the frame he first moves on is read as seconds (`lead`); one that is no frame of the take, or none, is 0', () => {
    const { moves } = parseSeatedMoveSources(file());
    const lead = (name: string): number | undefined =>
      moves.find((each) => each.take === name)?.lead;
    expect(lead('punch_back_right')).toBe(LEAD / FPS);
    expect(lead('creep_right')).toBe(CREEP_LEAD / FPS);
    expect(lead('hit_left')).toBe(6 / FPS);
    expect(lead('punch_out_right')).toBe(0);
    expect(lead('lead_late')).toBe(0);
    expect(lead('lead_odd')).toBe(0);
  });

  it('the strike and the end come sooner by exactly the lead, the take lands as it did, and its turns are still counted from its first frame', () => {
    const plain = stage();
    const skipped = stage();
    const grip = worldOf(plain.bone('RightHand'));
    const chestRest = facingOf(plain.bone('Chest'));
    expect(plain.moves.play({ move: 'creep_right' })).not.toBeNull();
    expect(skipped.moves.play({ move: 'creep_right', skipLead: true })).not.toBeNull();
    /**
     * Play a stage to its take's end.
     *
     * @param s The stage.
     * @returns The drawn frame the strike and the end are said on, where the hand is at the strike, the largest turn of a bone on each frame, where the take was on its first frame.
     */
    const run = (
      s: Stage,
    ): { contact: number; done: number; struck: Vector3; turns: number[]; began: number } => {
      let frames = 0;
      let contact = -1;
      const struck = new Vector3();
      let last = turnsOf(s.bone);
      const turns: number[] = [];
      let began = -1;
      while (s.moves.playing && frames < 400) {
        s.frame();
        frames += 1;
        if (frames === 1) began = s.moves.seconds;
        const now = turnsOf(s.bone);
        turns.push(mostTurn(now, last));
        last = now;
        if (contact < 0 && s.events.some((e) => e.name === 'contact')) {
          contact = frames;
          struck.copy(worldOf(s.bone('RightHand')));
        }
      }
      return { contact, done: frames, struck, turns, began };
    };
    const a = run(plain);
    const b = run(skipped);
    // six frames of the set are twelve drawn frames: the strike on frame 42 against 30,
    // the end on 72 against 60
    expect(a.contact).toBe(2 * (CREEP_LEAD + 15));
    expect(a.done).toBe(72);
    expect(a.contact - b.contact).toBe(2 * CREEP_LEAD);
    expect(a.done - b.done).toBe(2 * CREEP_LEAD);
    // (where the take is, in its own time: a drawn frame past its start, or past its lead)
    expect(a.began).toBeCloseTo(DT, 9);
    expect(b.began).toBeCloseTo(CREEP_LEAD / FPS + DT, 9);
    // it starts without a jump: on its first frame no bone turns further (0.53 degrees) than
    // on the same frame of the take played whole (0.88: he is creeping there); she starts
    // from standing still and catches him up, which makes her fastest frame a little faster
    // than in the take played whole (10.8 degrees against 10.0)
    expect(b.turns[0]).toBeLessThan(a.turns[2 * CREEP_LEAD]);
    expect(b.turns[0]).toBeGreaterThan(0.1);
    expect(Math.max(...b.turns)).toBeLessThan(Math.max(...a.turns) * 1.15);
    // the hand strikes where it struck (within 3 mm) and ends on its grip
    expect(b.struck.distanceTo(a.struck)).toBeLessThan(0.003);
    expect(worldOf(skipped.bone('RightHand')).distanceTo(grip)).toBeLessThan(5e-5);
    // the trunk ends on riding: counted from the frame it started on (where his chest had
    // crept half a degree) it would end that far off
    expect(angleOf(facingOf(skipped.bone('Chest')), chestRest)).toBeLessThan(0.05);
    expect(skipped.events.map((e) => e.name)).toEqual(['started', 'contact', 'done']);
    for (let i = 0; i < 400; i++) skipped.frame();
    expect(drawn(skipped.bone)).toEqual(alone());
  });

  it('left out or false it changes nothing, and neither does it for a take that states no lead-in: the same numbers to the last bit', () => {
    for (const [move, a, b] of [
      ['creep_right', {}, { skipLead: false }],
      ['kick_right', {}, { skipLead: false }],
      ['jab_right', {}, { skipLead: true }],
      ['lean_kick_left', {}, { skipLead: true }],
      ['punch_out_right', {}, { skipLead: true }],
    ] as const) {
      const one = stage();
      const other = stage();
      expect(one.moves.play({ move, ...a })).not.toBeNull();
      expect(other.moves.play({ move, ...b })).not.toBeNull();
      for (let i = 0; i < 160; i++) {
        one.frame();
        other.frame();
        expect(drawn(other.bone)).toEqual(drawn(one.bone));
      }
      expect(other.events).toEqual(one.events);
    }
  });

  it('a take played as stored and a hit taken skip theirs too; a moment that lies in the lead-in is said on the first frame', () => {
    // the kick: strike on frame 18 of the set, four frames skipped
    const kick = stage();
    kick.moves.play({ move: 'kick_right', skipLead: true });
    let frames = 0;
    let contact = -1;
    const before = turnsOf(kick.bone);
    while (kick.moves.playing && frames < 400) {
      kick.frame();
      frames += 1;
      if (frames === 1) expect(mostTurn(turnsOf(kick.bone), before)).toBeLessThan(2);
      if (contact < 0 && kick.events.some((e) => e.name === 'contact')) contact = frames;
    }
    expect(contact).toBe(2 * (18 - 4));
    expect(frames).toBe(72 - 2 * 4);
    for (let i = 0; i < 400; i++) kick.frame();
    expect(drawn(kick.bone)).toEqual(alone());
    // the hit: its blow is on frame 2, before the frame he first moves on (6)
    const hit = stage();
    hit.moves.play({ move: 'hit_left', skipLead: true });
    hit.frame();
    expect(hit.events.map((e) => e.name)).toEqual(['started', 'contact']);
    expect(toTheEnd(hit)).toBe(60 - 2 * 6 - 1);
    for (let i = 0; i < 400; i++) hit.frame();
    expect(drawn(hit.bone)).toEqual(alone());
  });

  it("the punch's way back, asked from the hold with its lead-in skipped, goes on from the pose and ends riding four frames of the set sooner", () => {
    const s = stage();
    const grip = worldOf(s.bone('RightHand'));
    const chestRest = facingOf(s.bone('Chest'));
    s.moves.play({ move: 'punch_out_right' });
    toTheEnd(s);
    for (let i = 0; i < 30; i++) s.frame();
    const kept = turnsOf(s.bone);
    expect(s.moves.play({ move: 'punch_back_right', skipLead: true })).not.toBeNull();
    s.frame();
    // (he moves at once now: no more than the take's own step on the frame it starts on)
    expect(mostTurn(turnsOf(s.bone), kept)).toBeLessThan(ownStep('punch_back_right', LEAD) + 0.01);
    expect(1 + toTheEnd(s)).toBe(36 - 2 * LEAD);
    // (he moves from the first frame on now, and she starts from standing still: what she
    // lags by has not all died when a take this short ends, 0.9 mm at the hand)
    expect(worldOf(s.bone('RightHand')).distanceTo(grip)).toBeLessThan(0.002);
    expect(angleOf(facingOf(s.bone('Chest')), chestRest)).toBeLessThan(0.5);
    for (let i = 0; i < 400; i++) s.frame();
    expect(drawn(s.bone)).toEqual(alone());
  });
});

/**
 * A set that holds one move twice for a side, as the performed set's next revision does: a
 * long kick performed with both hands on the bars (`hands: 'hold'`) and performed again with
 * a hand let go (`hands: 'follow'`, the take saying which: `handThatGoes`), each to the left
 * and to the right. In every one of them the pelvis rolls 30 degrees to his right.
 *
 * @param goes The hand the free takes say goes with the body; left out, they do not say.
 * @param only Left out, all four takes; else the takes whose name is listed.
 * @returns The file.
 */
const twice = (goes?: 'left' | 'right' | 'tail', only?: readonly string[]): unknown => {
  const seconds = 1.2;
  const roll = (t: number): Quaternion => turn(Z, 30 * bump(t, seconds));
  const kick = (
    name: string,
    side: 'Left' | 'Right',
    more: Record<string, unknown>,
  ): MotionTakeSource =>
    take(
      name,
      seconds,
      {
        move: 'kick_long',
        limb: `${side.toLowerCase()}-leg`,
        kind: 'strike',
        toward: side.toLowerCase(),
        strikeFrame: 18,
        trunk: 1,
        startsIn: 'riding',
        endsIn: 'riding',
        pelvis: { hipsAsPerformed: pelvisTrack(seconds, roll) },
        ...more,
      },
      (t) => {
        const b = bump(t, seconds);
        const other = side === 'Left' ? 'Right' : 'Left';
        return {
          Spine1: roll(t),
          [`${other}Leg`]: roll(t).multiply(turn(X, -80)),
          [`${side}Leg`]: roll(t).multiply(
            turn(Y, (side === 'Left' ? 50 : -50) * b).multiply(turn(X, -60)),
          ),
          [`${side}Shin`]: turn(X, 110 * (1 - b)),
        };
      },
    );
  const free = { hands: 'follow', ...(goes !== undefined ? { handThatGoes: goes } : {}) };
  const takes = [
    kick('kick_long_left', 'Left', { hands: 'hold' }),
    kick('kick_long_free_left', 'Left', free),
    // (the mirrors; the right one that holds says nothing of its hands, as today's takes)
    kick('kick_long_right', 'Right', {}),
    kick('kick_long_free_right', 'Right', free),
  ];
  return file(
    takes.filter((each) => only === undefined || only.includes(each.name)) as (MotionTakeSource &
      Record<string, unknown>)[],
  );
};

describe('the take is picked by the hands asked, and a take may say which hand goes with the body', () => {
  it("reads a take's `hands` and `handThatGoes`", () => {
    const { moves } = parseSeatedMoveSources(twice('left'));
    expect(
      moves.map((m) => `${m.take}:${m.move}:${String(m.hands)}:${String(m.handThatGoes)}`),
    ).toEqual([
      'kick_long_left:kick_long:hold:null',
      'kick_long_free_left:kick_long:follow:left',
      'kick_long_right:kick_long:null:null',
      'kick_long_free_right:kick_long:follow:left',
    ]);
    // (a word that is no hand is not read)
    expect(parseSeatedMoveSources(twice('tail')).moves[1].handThatGoes).toBeNull();
  });

  it('where two takes share the move and the side, the one performed with the hands as asked is played; left out, the one that holds', () => {
    for (const [request, taken, also] of [
      [{ move: 'kick_long', side: 'left' }, 'kick_long_left', -1],
      [{ move: 'kick_long', side: 'left', hands: 'hold' }, 'kick_long_left', -1],
      [{ move: 'kick_long', side: 'left', hands: 'follow' }, 'kick_long_free_left', 0],
      [{ move: 'kick_long', side: 'right' }, 'kick_long_right', -1],
      [{ move: 'kick_long', side: 'right', hands: 'hold' }, 'kick_long_right', -1],
      [{ move: 'kick_long', side: 'right', hands: 'follow' }, 'kick_long_free_right', 0],
      // no side asked: the first take of the move, and the take of ITS side with the hands asked
      [{ move: 'kick_long' }, 'kick_long_left', -1],
      [{ move: 'kick_long', hands: 'follow' }, 'kick_long_free_left', 0],
    ] as const) {
      const s = stage(twice('left'));
      expect(s.moves.play(request)?.take).toBe(taken);
      expect(s.moves.also).toBe(also);
      toTheEnd(s);
      for (let i = 0; i < 400; i++) s.frame();
      expect(drawn(s.bone)).toEqual(alone());
    }
  });

  it('with one take of the move on that side it is that take, whatever the hands asked: as before', () => {
    // only the take that holds: asked to follow, it is played, and a hand goes with the body
    // as the layer works it out (the far hand from the lean: the left)
    const held1 = stage(twice(undefined, ['kick_long_left', 'kick_long_right']));
    expect(held1.moves.play({ move: 'kick_long', side: 'left', hands: 'follow' })?.take).toBe(
      'kick_long_left',
    );
    expect(held1.moves.also).toBe(0);
    // only the free take: asked to hold (or nothing asked: its own `hands` is follow), it is played
    const free1 = stage(twice(undefined, ['kick_long_free_left']));
    expect(free1.moves.play({ move: 'kick_long', side: 'left', hands: 'hold' })?.take).toBe(
      'kick_long_free_left',
    );
    expect(free1.moves.also).toBe(-1);
    const free2 = stage(twice(undefined, ['kick_long_free_left']));
    expect(free2.moves.play({ move: 'kick_long', side: 'left' })?.take).toBe('kick_long_free_left');
    expect(free2.moves.also).toBe(0);
  });

  it('the hand a take says goes with the body is the one that goes: the right where the layer itself would have taken the left', () => {
    const worked = stage(twice());
    const said = stage(twice('right'));
    const grips = ['LeftHand', 'RightHand'].map((name) => worldOf(said.bone(name)));
    expect(worked.moves.play({ move: 'kick_long', side: 'left', hands: 'follow' })?.take).toBe(
      'kick_long_free_left',
    );
    expect(said.moves.play({ move: 'kick_long', side: 'left', hands: 'follow' })?.take).toBe(
      'kick_long_free_left',
    );
    // (he leans to his right: the far hand is the left)
    expect(worked.moves.also).toBe(0);
    expect(said.moves.also).toBe(1);
    let left = 0;
    let right = 0;
    while (said.moves.playing) {
      said.frame();
      left = Math.max(left, worldOf(said.bone('LeftHand')).distanceTo(grips[0]));
      right = Math.max(right, worldOf(said.bone('RightHand')).distanceTo(grips[1]));
    }
    // the right hand left its grip (over 3 cm) and is back ON it on the last frame; the left held
    expect(right).toBeGreaterThan(0.03);
    expect(left).toBeLessThan(0.001);
    expect(worldOf(said.bone('RightHand')).distanceTo(grips[1])).toBeLessThan(0.001);
    for (let i = 0; i < 400; i++) said.frame();
    expect(said.moves.also).toBe(-1);
    expect(drawn(said.bone)).toEqual(alone());
    // asked to hold, no hand goes, whatever the take says
    const holds = stage(twice('right', ['kick_long_free_left']));
    expect(holds.moves.play({ move: 'kick_long', hands: 'hold' })?.take).toBe(
      'kick_long_free_left',
    );
    expect(holds.moves.also).toBe(-1);
  });
});
