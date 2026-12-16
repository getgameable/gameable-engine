import { Bone, Group, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  createSeatedPose,
  SEATED,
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
import { createSeatedFit, SEATED_FIT } from './seatedFit';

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
 * A small SOMA-shaped body at rest, standing on the rig's origin and facing +z: the trunk,
 * the neck and the head, both arms hanging with a hand of three knuckles, both legs with a
 * foot and its ball.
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

const spot = (x: number, y: number, z: number, steer = 0): SeatedSpot => {
  // (the bars turn about a point 0.2 m ahead of the grips)
  const turn = new Quaternion().setFromAxisAngle(Y, steer * DEG);
  return {
    position: new Vector3(x, y, z - 0.7).applyQuaternion(turn).add(new Vector3(0, 0, 0.7)),
    quaternion: turn,
  };
};

/**
 * A motorbike's five spots, its seat 0.8 m up: the grips half a metre ahead, the rests
 * under the seat.
 *
 * @param bars Degrees the bars are turned to the left.
 * @returns The spots.
 */
function bike(bars = 0): SeatedSpots {
  return {
    seat: spot(0, 0.8, 0),
    hands: [spot(0.3, 0.82, 0.5, bars), spot(-0.3, 0.82, 0.5, bars)],
    feet: [spot(0.25, 0.35, -0.05), spot(-0.25, 0.35, -0.05)],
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
 * A kick out to one side: the thigh swings out and the knee straightens, the trunk and head turn.
 *
 * @param side The leg.
 * @returns The take, 1.2 s, its strike on frame 18.
 */
const kick = (side: 'Left' | 'Right'): MotionTakeSource =>
  take(
    `kick_${side.toLowerCase()}`,
    1.2,
    { move: 'kick', limb: `${side.toLowerCase()}-leg`, strikeFrame: 18, reachM: 0.4, trunk: 0.5 },
    (t) => {
      const b = bump(t, 1.2);
      const out = side === 'Right' ? -1 : 1;
      return {
        [`${side}Leg`]: turn(Y, 50 * out * b).multiply(turn(X, -80)),
        [`${side}Shin`]: turn(X, 80 * (1 - b)),
        Spine2: turn(Y, -20 * out * b),
        Head: turn(Y, 16 * out * b),
      };
    },
  );

const file = (): unknown => ({
  format: 'soma-motion',
  version: 1,
  name: 'riding-test',
  takes: [
    kick('Right'),
    kick('Left'),
    // a throw: the right arm goes up and comes down; it lets go on frame 20
    take('throw_right', 1, { move: 'throw', limb: 'right-arm', releaseFrame: 20 }, (t) => ({
      RightArm: turn(X, -55 - 90 * bump(t, 1)),
      RightForeArm: turn(X, -40 * bump(t, 1)),
    })),
    // a reel: the trunk thrown 60 degrees back, taken whole
    take('reel', 1, { limb: 'right-arm', trunk: 1 }, (t) => ({
      Spine1: turn(X, -20 * bump(t, 1)),
      Spine2: turn(X, -20 * bump(t, 1)),
      Chest: turn(X, -20 * bump(t, 1)),
      RightArm: turn(X, -55 - 60 * bump(t, 1)),
    })),
    take('no_block', 1, null, () => ({})),
    take('bad_limb', 1, { limb: 'tail' }, () => ({})),
    take('bad_strike', 1, { limb: 'left-arm', strikeFrame: 400 }, () => ({})),
    // a hit taken: knocked to the side and back, no limb acts (the performer's own right arm
    // moves in it, as a hand that holds on does: it is not the rider's to copy)
    take(
      'hit_left',
      1,
      { limb: 'right-arm', kind: 'react', toward: 'left', strikeFrame: 2, trunk: 1 },
      (t) => ({
        Spine2: turn(Z, 14 * bump(t, 1)),
        Head: turn(Z, 10 * bump(t, 1)),
        RightArm: turn(X, -55 - 40 * bump(t, 1)),
        RightForeArm: turn(X, -30 * bump(t, 1)),
      }),
    ),
    // a jostle that states no limb at all
    take('jolt', 0.5, { kind: 'react', trunk: 1 }, (t) => ({
      Spine2: turn(X, 8 * bump(t, 0.5)),
    })),
    // a punch ACROSS the body: the right arm strikes to the left, and its mirror; each is
    // named by its take, the side in the name the side it goes to
    take('cross_punch_left', 0.8, { limb: 'right-arm', toward: 'left' }, (t) => ({
      RightArm: turn(Y, -60 * bump(t, 0.8)).multiply(turn(X, -55 - 30 * bump(t, 0.8))),
    })),
    take('cross_punch_right', 0.8, { limb: 'left-arm', toward: 'right' }, (t) => ({
      LeftArm: turn(Y, 60 * bump(t, 0.8)).multiply(turn(X, -55 - 30 * bump(t, 0.8))),
    })),
    // a throw straight ahead: it goes to neither side, so its side is its hand's
    take('lob_right', 0.6, { limb: 'right-arm', toward: 'ahead' }, (t) => ({
      RightArm: turn(X, -55 - 70 * bump(t, 0.6)),
    })),
  ],
});

interface Stage {
  bone: (name: string) => Bone;
  seated: SeatedPose;
  moves: SeatedMoves;
  events: SeatedMoveEvent[];
  spots: SeatedSpots;
  /** Seconds a frame lasts. */
  dt: number;
  /** One frame: the writing off, then the pose with the moves laid over it. */
  frame(spots?: SeatedSpots): void;
}

/**
 * A rider on a bike with a set's seated takes.
 *
 * @param json The set's file; left out, the test set's.
 * @param pelvisShare The share of a take's own pelvis turn the rider takes; left out, the layer's own.
 * @returns The stage.
 */
function stage(json: unknown = file(), pelvisShare?: number): Stage {
  const { root, bone } = rig();
  const seated = createSeatedPose({ root });
  if (seated === null) throw new Error('no seated pose');
  const events: SeatedMoveEvent[] = [];
  const moves = createSeatedMoves({
    root,
    data: parseMotionSet(json, { modules: [SEATED_MOVES_MODULE] }),
    moves: parseSeatedMoveSources(json).moves,
    ...(pelvisShare !== undefined ? { pelvisShare } : {}),
    onEvent: (event) => events.push({ ...event }),
  });
  if (moves === null) throw new Error('no seated moves');
  const made: Stage = {
    bone,
    seated,
    moves,
    events,
    spots: bike(),
    dt: DT,
    frame(spots) {
      if (spots !== undefined) made.spots = spots;
      moves.restore();
      seated.restore();
      seated.apply(made.spots, made.dt, moves);
    },
  };
  return made;
}

/**
 * Every bone's turn and the hips' place, as numbers.
 *
 * @param bone The rig's bones by name.
 * @returns The numbers.
 */
function drawn(bone: (name: string) => Bone): number[] {
  const out: number[] = [];
  for (const name of [...JOINTS, 'LeftHandMiddle1', 'RightHandMiddle2']) {
    const q = bone(name).quaternion;
    out.push(q.x, q.y, q.z, q.w);
  }
  const hips = bone('Hips').position;
  out.push(hips.x, hips.y, hips.z);
  return out;
}

const worldOf = (bone: Object3D): Vector3 => bone.getWorldPosition(new Vector3());

describe('parseSeatedMoveSources', () => {
  it("reads each take's own seated block, and says which takes it leaves out", () => {
    const { moves, refused } = parseSeatedMoveSources(file());
    expect(moves.map((m) => `${m.move}:${m.limb}:${m.take}`)).toEqual([
      'kick:right-leg:kick_right',
      'kick:left-leg:kick_left',
      'throw:right-arm:throw_right',
      'reel:right-arm:reel',
      'hit_left:right-arm:hit_left',
      'jolt:left-arm:jolt',
      'cross_punch_left:right-arm:cross_punch_left',
      'cross_punch_right:left-arm:cross_punch_right',
      'lob_right:right-arm:lob_right',
    ]);
    // where a move goes to, when its take says so
    expect(moves.map((m) => m.toward)).toEqual([
      null,
      null,
      null,
      null,
      'left',
      null,
      'left',
      'right',
      'ahead',
    ]);
    // a take says what it is; a hit or a jostle taken has no limb that acts, and need not state one
    expect(moves[0]).toMatchObject({ kind: '', acts: true });
    expect(moves[4]).toMatchObject({ kind: 'react', acts: false, strike: 2 / FPS, trunk: 1 });
    expect(moves[5]).toMatchObject({ kind: 'react', acts: false });
    // frames into the take become seconds; what is not said has its default
    expect(moves[0]).toMatchObject({ strike: 18 / FPS, release: null, reach: 0.4, trunk: 0.5 });
    expect(moves[2]).toMatchObject({ strike: null, release: 20 / FPS, reach: 0, trunk: 0.5 });
    expect(moves[3].trunk).toBe(1);
    expect(refused.map((r) => r.name)).toEqual(['no_block', 'bad_limb', 'bad_strike']);
    // (a file that is not a set, or has none of the part, has none)
    expect(parseSeatedMoveSources(null).moves).toEqual([]);
    expect(parseSeatedMoveSources({ takes: [{ name: 'walk', module: 'walk' }] }).moves).toEqual([]);
  });
});

describe('createSeatedMoves', () => {
  it('with no move asked, the seated pose is the same to the last bit as with nothing laid over it', () => {
    const alone = rig();
    const pose = createSeatedPose({ root: alone.root });
    const laid = stage();
    for (let i = 0; i < 240; i++) {
      // (the bars turn all the while)
      const spots = bike(25 * Math.sin(i / 20));
      pose?.restore();
      pose?.apply(spots, DT);
      laid.frame(spots);
      expect(drawn(laid.bone)).toEqual(drawn(alone.bone));
    }
    expect(laid.moves.playing).toBe(false);
    expect(laid.moves.acting).toBe(-1);
    expect(laid.events).toEqual([]);
  });

  it('plays a kick on its leg over the pose: the other three limbs stay on their spots, the hips on the seat, and the foot finds its rest again', () => {
    const s = stage();
    for (let i = 0; i < 10; i++) s.frame();
    const hips = s.bone('Hips');
    const hipsAt = hips.position.clone();
    const hipsTurn = hips.quaternion.clone();
    const rest = worldOf(s.bone('RightFoot'));
    const chestBefore = s.bone('Chest').getWorldQuaternion(new Quaternion());

    expect(s.moves.play({ move: 'kick', side: 'right' })?.take).toBe('kick_right');
    expect(s.moves.playing).toBe(true);
    expect(s.moves.acting).toBe(3);
    let furthest = 0;
    let chestTurned = 0;
    let frames = 0;
    while (s.moves.playing && frames < 400) {
      s.frame();
      frames += 1;
      // the left hand, the right hand and the left foot: each on its spot to within a millimetre
      for (const limb of [0, 1, 2]) expect(s.seated.miss[limb]).toBeLessThan(0.001);
      // the hips: exactly where the seat puts them
      expect(hips.position.equals(hipsAt)).toBe(true);
      expect(hips.quaternion.equals(hipsTurn)).toBe(true);
      furthest = Math.max(furthest, worldOf(s.bone('RightFoot')).distanceTo(rest));
      chestTurned = Math.max(
        chestTurned,
        s.bone('Chest').getWorldQuaternion(new Quaternion()).angleTo(chestBefore),
      );
    }
    // 1.2 s of take at 60 frames a second
    expect(frames).toBe(72);
    // the foot left its rest for the kick, and the trunk took half the take's 20 degree turn
    expect(furthest).toBeGreaterThan(0.3);
    expect(chestTurned / DEG).toBeGreaterThan(8);
    expect(chestTurned / DEG).toBeLessThan(11);

    // ---- after the take: eased back onto the rest, and then the pose alone again
    // (this take ends with its leg as on a stool, 30 cm from the rest: 15 cm from it after
    // 0.3 s, 7 cm after 0.5 s, under a centimetre after a second, under a millimetre after 1.5)
    for (let i = 0; i < 60; i++) s.frame();
    expect(worldOf(s.bone('RightFoot')).distanceTo(rest)).toBeLessThan(0.01);
    for (let i = 0; i < 130; i++) s.frame();
    expect(s.seated.miss[3]).toBeLessThan(0.001);
    expect(worldOf(s.bone('RightFoot')).distanceTo(rest)).toBeLessThan(0.001);
    expect(s.moves.acting).toBe(-1);
    const alone = rig();
    const pose = createSeatedPose({ root: alone.root });
    pose?.apply(bike(), DT);
    expect(drawn(s.bone)).toEqual(drawn(alone.bone));
  });

  it('leaves and finds its spot without a jump: no joint of the acting leg turns far in one frame, at the start or at the end', () => {
    const s = stage();
    for (let i = 0; i < 10; i++) s.frame();
    const names = ['RightLeg', 'RightShin', 'RightFoot'];
    let last = names.map((name) => s.bone(name).quaternion.clone());
    let lastFoot = worldOf(s.bone('RightFoot'));
    const steps: number[] = [];
    const travel: number[] = [];
    s.moves.play({ move: 'kick', side: 'right' });
    for (let i = 0; i < 72 + 150; i++) {
      s.frame();

      const now = names.map((name) => s.bone(name).quaternion.clone());
      steps.push(Math.max(...now.map((q, k) => q.angleTo(last[k]))) / DEG);
      const foot = worldOf(s.bone('RightFoot'));
      travel.push(foot.distanceTo(lastFoot));
      last = now;
      lastFoot = foot;
    }
    // The take's own fastest turn is the thigh's 50 degrees out and back in 1.2 s: 2.2
    // degrees a frame at its quickest. Nothing is faster than the take, by more than the
    // easing adds; the first frame and the frame after the take's end are small steps.
    expect(steps[0]).toBeLessThan(0.5);
    expect(travel[0]).toBeLessThan(0.003);
    expect(Math.max(...steps)).toBeLessThan(4.5);
    expect(Math.max(...steps.slice(70, 76))).toBeLessThan(2);
    expect(Math.max(...travel.slice(70, 76))).toBeLessThan(0.02);
    // and no frame's step differs from the one before by much: nothing snaps (a take stored
    // at 30 frames a second and played at 60 steps unevenly by itself: up to 0.65 here)
    for (let i = 1; i < steps.length; i++)
      expect(Math.abs(steps[i] - steps[i - 1])).toBeLessThan(0.8);
  });

  it("ends on the drawn frame that reaches the take's last frame, whatever the last bits of the frame times: no frame stands still before the easing", () => {
    for (const dt of [DT, DT * (1 - 1e-12), DT * (1 + 1e-12)]) {
      const s = stage();
      s.dt = dt;
      for (let i = 0; i < 10; i++) s.frame();
      s.moves.play({ move: 'throw' });
      let last = worldOf(s.bone('RightHand'));
      const travel: number[] = [];
      let contactless = 0;
      for (let i = 1; i <= 75; i++) {
        s.frame();
        const now = worldOf(s.bone('RightHand'));
        travel.push(now.distanceTo(last));
        last = now;
        if (s.moves.playing) contactless = i;
      }
      // one second of take: over on the 60th frame, and said on its frames
      expect(contactless).toBe(59);
      expect(s.events.map((e) => e.name)).toEqual(['started', 'release', 'done']);
      // the hand goes on from the take into the easing: no frame in which it hardly moves
      // between two in which it does
      for (let i = 50; i < 70; i++)
        expect(travel[i]).toBeGreaterThan(0.25 * Math.min(travel[i - 1], travel[i + 1]));
    }
  });

  it("says started, contact on the strike frame with the foot's place, and done on the last frame", () => {
    const s = stage();
    for (let i = 0; i < 10; i++) s.frame();
    s.moves.play({ move: 'kick', side: 'left' });
    expect(s.events.map((e) => e.name)).toEqual(['started']);
    expect(s.events[0]).toMatchObject({ move: 'kick', limb: 2, reason: '' });
    let contactFrame = -1;
    let contactAt = new Vector3();
    for (let i = 1; s.moves.playing; i++) {
      s.frame();
      if (contactFrame < 0 && s.events.some((e) => e.name === 'contact')) {
        contactFrame = i;
        contactAt = worldOf(s.bone('LeftFoot'));
      }
    }
    // frame 18 of a take at 30 frames a second is 0.6 s: the 36th frame at 60
    expect(contactFrame).toBe(36);
    expect(s.events.map((e) => e.name)).toEqual(['started', 'contact', 'done']);
    const contact = s.events[1];
    expect(contact).toMatchObject({ move: 'kick', limb: 2, reason: '', amount: 0 });
    expect(new Vector3(contact.x, contact.y, contact.z).distanceTo(contactAt)).toBeLessThan(1e-6);
    // (at the top of its swing the foot hardly moves)
    expect(Math.hypot(contact.vx, contact.vy, contact.vz)).toBeLessThan(0.5);
  });

  it("says release on a throw's let-go frame, with where the hand is and how fast it moves", () => {
    const s = stage();
    for (let i = 0; i < 10; i++) s.frame();
    expect(s.moves.play({ move: 'throw' })?.limb).toBe('right-arm');
    let before = worldOf(s.bone('RightHand'));
    let releaseFrame = -1;
    let speed = new Vector3();
    for (let i = 1; s.moves.playing; i++) {
      s.frame();
      const now = worldOf(s.bone('RightHand'));
      if (releaseFrame < 0 && s.events.some((e) => e.name === 'release')) {
        releaseFrame = i;
        speed = now.clone().sub(before).divideScalar(DT);
        const said = s.events.find((e) => e.name === 'release');
        expect(new Vector3(said?.x, said?.y, said?.z).distanceTo(now)).toBeLessThan(1e-6);
      }
      before = now;
    }
    expect(releaseFrame).toBe(40);
    const release = s.events.find((e) => e.name === 'release');
    expect(release).toMatchObject({ move: 'throw', limb: 1 });
    // the hand is on its way down: it moves, and the speed said is the hand's own
    expect(speed.length()).toBeGreaterThan(0.3);
    expect(new Vector3(release?.vx, release?.vy, release?.vz).distanceTo(speed)).toBeLessThan(1e-3);
    // the right hand left the grip; the left hand and both feet never did
    expect(s.events.map((e) => e.name)).toEqual(['started', 'release', 'done']);
  });

  /**
   * Play the right kick and say where the right ankle is on the strike frame.
   *
   * @param target Where it should strike, or nothing.
   * @returns The stage, and the ankle's place on the strike frame.
   */
  function struck(target?: Vector3): { s: Stage; at: Vector3 } {
    const s = stage();
    for (let i = 0; i < 10; i++) s.frame();
    s.moves.play({ move: 'kick', side: 'right', ...(target ? { target } : {}) });
    const at = new Vector3();
    let said = false;
    while (s.moves.playing) {
      s.frame();
      // (the frame the contact is said on, and no later one)
      if (!said && s.events.some((e) => e.name === 'contact')) {
        said = true;
        at.copy(worldOf(s.bone('RightFoot')));
      }
    }
    return { s, at };
  }

  it("bends the foot to a target inside the take's reach, around the strike; outside it the take plays as performed and says so", () => {
    const performed = struck();
    // ---- 22 cm from where the take puts the ankle (its reach is 40 cm), toward the body
    // and up (the take's leg is out straight on its strike): bent onto it
    const near = performed.at.clone().add(new Vector3(0.12, 0.18, 0.05));
    const bent = struck(near);
    const contact = bent.s.events.find((e) => e.name === 'contact');
    expect(contact?.reason).toBe('');
    expect(bent.at.distanceTo(near)).toBeLessThan(0.002);
    expect(contact?.amount).toBeLessThan(0.002);
    // (the other three limbs were still on their spots, and the foot found its rest again)
    for (let i = 0; i < 200; i++) bent.s.frame();
    for (const miss of bent.s.seated.miss) expect(miss).toBeLessThan(0.001);

    // ---- 80 cm away: as performed, to the last bit, and the contact says why
    const far = performed.at.clone().add(new Vector3(-0.6, 0.5, 0.2));
    const missed = struck(far);
    const said = missed.s.events.find((e) => e.name === 'contact');
    expect(said?.reason).toBe('out-of-range');
    expect(said?.amount).toBeCloseTo(far.distanceTo(performed.at), 5);
    expect(missed.at.equals(performed.at)).toBe(true);
    expect(missed.s.moves.bend).toBe(0);
  });

  it('a bend comes in and goes out: the foot never jumps toward the target or away from it', () => {
    const performed = struck();
    const near = performed.at.clone().add(new Vector3(0.12, 0.18, 0.05));
    const plain = stage();
    const aimed = stage();
    for (let i = 0; i < 10; i++) {
      plain.frame();
      aimed.frame();
    }
    plain.moves.play({ move: 'kick', side: 'right' });
    aimed.moves.play({ move: 'kick', side: 'right', target: near });
    let last = 0;
    let most = 0;
    for (let i = 0; i < 72 + 60; i++) {
      plain.frame();
      aimed.frame();
      // how far the bend moves the ankle from where the take alone has it
      const off = worldOf(aimed.bone('RightFoot')).distanceTo(worldOf(plain.bone('RightFoot')));
      // (22 cm brought in over 0.2 s: 2.8 cm a frame at its quickest)
      expect(Math.abs(off - last)).toBeLessThan(0.035);
      most = Math.max(most, off);
      last = off;
      // before the 0.2 s ahead of the strike and after the 0.25 s behind it: the take alone
      if (i < 22 || i > 53) expect(off).toBeLessThan(1e-6);
    }
    expect(most).toBeGreaterThan(0.21);
  });

  it('a target that moves is followed: it is read every frame', () => {
    const performed = struck();
    const target = performed.at.clone().add(new Vector3(0, 0.1, 0));
    const s = stage();
    for (let i = 0; i < 10; i++) s.frame();
    s.moves.play({ move: 'kick', side: 'right', target });
    let at: Vector3 | null = null;
    while (s.moves.playing) {
      // (it drifts 15 cm forward over the take: 7.5 cm by the strike, half way through)
      target.z += 0.15 / 72;
      s.frame();
      if (at === null && s.events.some((e) => e.name === 'contact'))
        at = worldOf(s.bone('RightFoot'));
    }
    const where = new Vector3(target.x, target.y, performed.at.z + 0.075);
    expect(at?.distanceTo(where)).toBeLessThan(0.004);
  });

  it('takes a turn of the trunk back as far as a holding hand needs to stay on its grip', () => {
    const s = stage();
    for (let i = 0; i < 10; i++) s.frame();
    const chest = s.bone('Chest').getWorldQuaternion(new Quaternion());
    // The reel throws the trunk 60 degrees back, taken whole: the left hand could not reach.
    expect(s.moves.play({ move: 'reel' })?.trunk).toBe(1);
    let turned = 0;
    let reach = 0;
    const arm = 0.28 + 0.26;
    while (s.moves.playing) {
      s.frame();
      expect(s.seated.miss[0]).toBeLessThan(0.001);
      expect(s.seated.miss[2]).toBeLessThan(0.001);
      expect(s.seated.miss[3]).toBeLessThan(0.001);
      turned = Math.max(
        turned,
        s.bone('Chest').getWorldQuaternion(new Quaternion()).angleTo(chest),
      );
      reach = Math.max(
        reach,
        worldOf(s.bone('LeftArm')).distanceTo(worldOf(s.bone('LeftHand'))) / arm,
      );
    }
    // it leaned back, but not the 60 degrees of the take: as far as the left arm reaches
    expect(turned / DEG).toBeGreaterThan(5);
    expect(turned / DEG).toBeLessThan(45);
    expect(reach).toBeLessThan(SEATED.reachHeld + 0.02);
  });

  it('a move asked while another plays replaces it, without a jump; stop lets go; reset forgets', () => {
    const s = stage();
    for (let i = 0; i < 10; i++) s.frame();
    s.moves.play({ move: 'kick', side: 'right' });
    for (let i = 0; i < 30; i++) s.frame();
    const names = ['RightLeg', 'RightShin', 'LeftLeg', 'LeftShin', 'RightArm'];
    let last = names.map((name) => s.bone(name).quaternion.clone());
    expect(s.moves.play({ move: 'kick', side: 'left' })?.take).toBe('kick_left');
    expect(s.events.map((e) => `${e.name}:${e.reason}:${String(e.limb)}`)).toEqual([
      'started::3',
      'failed:replaced:3',
      'started::2',
    ]);
    expect(s.moves.acting).toBe(2);
    for (let i = 0; i < 20; i++) {
      s.frame();
      const now = names.map((name) => s.bone(name).quaternion.clone());
      for (const [k, q] of now.entries()) expect(q.angleTo(last[k]) / DEG).toBeLessThan(5);
      last = now;
    }
    // ---- stopped: said, and the leg goes back to its rest
    expect(s.moves.stop()).toBe(true);
    expect(s.moves.stop()).toBe(false);
    expect(s.events.at(-1)).toMatchObject({ name: 'failed', reason: 'cancelled', limb: 2 });
    for (let i = 0; i < 200; i++) s.frame();
    for (const miss of s.seated.miss) expect(miss).toBeLessThan(0.001);
    // ---- forgotten at once: nothing is said, nothing stays on the bones
    s.moves.play({ move: 'throw' });
    for (let i = 0; i < 20; i++) s.frame();
    const said = s.events.length;
    s.moves.restore();
    s.moves.reset();
    s.seated.restore();
    expect(s.events.length).toBe(said);
    expect(s.moves.playing).toBe(false);
    expect(s.bone('RightArm').quaternion.equals(new Quaternion())).toBe(true);
    // ---- what the set does not hold is refused and changes nothing
    expect(s.moves.play({ move: 'throw', side: 'left' })).toBeNull();
    expect(s.moves.play({ move: 'somersault' })).toBeNull();
    expect(s.moves.playing).toBe(false);
  });

  it('a hit taken has no acting limb: the trunk and the head turn, and all four holds are kept', () => {
    const s = stage();
    for (let i = 0; i < 10; i++) s.frame();
    const ENDS = ['LeftHand', 'RightHand', 'LeftFoot', 'RightFoot'];
    const spots = ENDS.map((name) => worldOf(s.bone(name)));
    const hips = s.bone('Hips');
    const hipsAt = hips.position.clone();
    const hipsTurn = hips.quaternion.clone();
    const chestBefore = s.bone('Chest').getWorldQuaternion(new Quaternion());
    const headBefore = s.bone('Head').getWorldQuaternion(new Quaternion());

    expect(s.moves.play({ move: 'hit_left' })).toMatchObject({ take: 'hit_left', acts: false });
    expect(s.moves.playing).toBe(true);
    // no limb is off its spot: the trunk is held back for BOTH hands
    expect(s.moves.acting).toBe(-1);
    let frames = 0;
    let chestTurned = 0;
    let headTurned = 0;
    let contactFrame = -1;
    let contactAt = new Vector3();
    while (s.moves.playing && frames < 400) {
      s.frame();
      frames += 1;
      expect(s.moves.acting).toBe(-1);
      // both hands and both feet: on their spots to within a millimetre, by the solver's own
      // count and by where the joints are drawn
      for (const [k, name] of ENDS.entries()) {
        expect(s.seated.miss[k]).toBeLessThan(0.001);
        expect(worldOf(s.bone(name)).distanceTo(spots[k])).toBeLessThan(0.001);
      }
      expect(hips.position.equals(hipsAt)).toBe(true);
      expect(hips.quaternion.equals(hipsTurn)).toBe(true);
      chestTurned = Math.max(
        chestTurned,
        s.bone('Chest').getWorldQuaternion(new Quaternion()).angleTo(chestBefore),
      );
      headTurned = Math.max(
        headTurned,
        s.bone('Head').getWorldQuaternion(new Quaternion()).angleTo(headBefore),
      );
      if (contactFrame < 0 && s.events.some((e) => e.name === 'contact')) {
        contactFrame = frames;
        contactAt = worldOf(s.bone('Chest'));
      }
    }
    // 1 s of take at 60 frames a second; the blow on frame 2 of 30 a second
    expect(frames).toBe(60);
    expect(contactFrame).toBe(4);
    // the trunk took the take's 14 degrees to the side (as far as both hands still reach), the head more
    expect(chestTurned / DEG).toBeGreaterThan(8);
    expect(chestTurned / DEG).toBeLessThan(15);
    expect(headTurned / DEG).toBeGreaterThan(chestTurned / DEG + 5);
    // its moments name no limb, and are said at the top of the chest
    expect(s.events.map((e) => `${e.name}:${String(e.limb)}`)).toEqual([
      'started:-1',
      'contact:-1',
      'done:-1',
    ]);
    const contact = s.events[1];
    expect(new Vector3(contact.x, contact.y, contact.z).distanceTo(contactAt)).toBeLessThan(1e-6);
    expect(contact).toMatchObject({ reason: '', amount: 0 });

    // ---- after the take: the trunk settles, and then the pose alone again to the last bit
    for (let i = 0; i < 200; i++) {
      s.frame();
      expect(s.moves.acting).toBe(-1);
      for (const [k, name] of ENDS.entries())
        expect(worldOf(s.bone(name)).distanceTo(spots[k])).toBeLessThan(0.001);
    }
    const alone = rig();
    const pose = createSeatedPose({ root: alone.root });
    pose?.apply(bike(), DT);
    expect(drawn(s.bone)).toEqual(drawn(alone.bone));

    // ---- a take that states no limb plays the same way, on a body of any limbs
    expect(s.moves.play({ move: 'jolt' })?.acts).toBe(false);
    expect(s.moves.acting).toBe(-1);
    while (s.moves.playing) {
      s.frame();
      for (const miss of s.seated.miss) expect(miss).toBeLessThan(0.001);
    }
    expect(s.events.at(-1)).toMatchObject({ name: 'done', move: 'jolt', limb: -1 });
  });

  it('a hit taken while a kick plays replaces it: the leg is eased back onto its rest without a jump, and the trunk is not held back for it while it settles', () => {
    const s = stage();
    for (let i = 0; i < 10; i++) s.frame();
    const rest = worldOf(s.bone('RightFoot'));
    s.moves.play({ move: 'kick', side: 'right' });
    for (let i = 0; i < 30; i++) s.frame();
    expect(worldOf(s.bone('RightFoot')).distanceTo(rest)).toBeGreaterThan(0.2);
    const names = ['RightLeg', 'RightShin', 'RightFoot', 'Spine2', 'Head'];
    let last = names.map((name) => s.bone(name).quaternion.clone());
    expect(s.moves.play({ move: 'hit_left' })?.take).toBe('hit_left');
    expect(s.events.map((e) => `${e.name}:${e.reason}:${String(e.limb)}`)).toEqual([
      'started::3',
      'failed:replaced:3',
      'started::-1',
    ]);
    // (the leg is on its way back: it still counts as off its spot)
    expect(s.moves.acting).toBe(3);
    let frames = 0;
    while (s.moves.playing && frames < 400) {
      s.frame();
      frames += 1;
      const now = names.map((name) => s.bone(name).quaternion.clone());
      for (const [k, q] of now.entries()) expect(q.angleTo(last[k]) / DEG).toBeLessThan(5);
      last = now;
      // the two hands and the left foot never left
      for (const limb of [0, 1, 2]) expect(s.seated.miss[limb]).toBeLessThan(0.001);
    }
    expect(frames).toBe(60);
    expect(s.events.at(-1)).toMatchObject({ name: 'done', move: 'hit_left', limb: -1 });
    // let go in the middle of its swing, 30 cm out and moving: a second later the foot is
    // within three centimetres of its rest (1.9); later, on it
    expect(worldOf(s.bone('RightFoot')).distanceTo(rest)).toBeLessThan(0.03);
    for (let i = 0; i < 200; i++) s.frame();
    expect(worldOf(s.bone('RightFoot')).distanceTo(rest)).toBeLessThan(0.001);
    expect(s.moves.acting).toBe(-1);
  });

  it('a side asked is the side the move goes TO: a punch across the body to the left is thrown with the right arm', () => {
    const s = stage();
    for (let i = 0; i < 10; i++) s.frame();
    const playsTake = (move: string, side?: 'left' | 'right'): string | null => {
      const taken = s.moves.play({ move, ...(side !== undefined ? { side } : {}) });
      s.moves.restore();
      s.moves.reset();
      return taken === null ? null : `${taken.take}:${taken.limb}`;
    };
    // ---- by the name without its side, and the side it goes to
    expect(playsTake('cross_punch', 'left')).toBe('cross_punch_left:right-arm');
    expect(playsTake('cross_punch', 'right')).toBe('cross_punch_right:left-arm');
    // ---- by the take's own name: with no side, with the side it goes to; never with the other
    expect(playsTake('cross_punch_left')).toBe('cross_punch_left:right-arm');
    expect(playsTake('cross_punch_left', 'left')).toBe('cross_punch_left:right-arm');
    expect(playsTake('cross_punch_left', 'right')).toBeNull();
    // ---- a hit: the side the body is driven to, whatever limb its take states
    expect(playsTake('hit', 'left')).toBe('hit_left:right-arm');
    expect(playsTake('hit', 'right')).toBeNull();
    // ---- a take that says no side: its limb's side, as before
    expect(playsTake('kick', 'right')).toBe('kick_right:right-leg');
    expect(playsTake('kick', 'left')).toBe('kick_left:left-leg');
    expect(playsTake('throw', 'right')).toBe('throw_right:right-arm');
    expect(playsTake('throw', 'left')).toBeNull();
    // ---- one that goes straight ahead: its hand's side
    expect(playsTake('lob', 'right')).toBe('lob_right:right-arm');
    expect(playsTake('lob', 'left')).toBeNull();
    // ---- one with neither a side nor an acting limb serves either side
    expect(playsTake('jolt', 'left')).toBe('jolt:left-arm');
    expect(playsTake('jolt', 'right')).toBe('jolt:left-arm');
    // ---- no side asked: the first take of the move, or of the name without its side
    expect(playsTake('kick')).toBe('kick_right:right-leg');
    expect(playsTake('cross_punch')).toBe('cross_punch_left:right-arm');
    // ---- and the punch to the left is played on the right arm: the left hand never leaves
    expect(s.moves.play({ move: 'cross_punch', side: 'left' })?.take).toBe('cross_punch_left');
    expect(s.moves.acting).toBe(1);
    const grip = worldOf(s.bone('RightHand'));
    let furthest = 0;
    while (s.moves.playing) {
      s.frame();
      expect(s.seated.miss[0]).toBeLessThan(0.001);
      furthest = Math.max(furthest, worldOf(s.bone('RightHand')).distanceTo(grip));
    }
    expect(furthest).toBeGreaterThan(0.2);
  });

  it('plays a take faster when asked, and says which takes this body cannot play', () => {
    const s = stage();
    for (let i = 0; i < 10; i++) s.frame();
    s.moves.play({ move: 'kick', side: 'right', rate: 2 });
    let frames = 0;
    while (s.moves.playing) {
      s.frame();
      frames += 1;
    }
    expect(frames).toBe(36);
    // a set whose take names a limb the rig lacks
    const { root } = rig();
    root.getObjectByName('LeftForeArm')?.removeFromParent();
    const json = file();
    expect(
      createSeatedMoves({
        root,
        data: parseMotionSet(json, { modules: [SEATED_MOVES_MODULE] }),
        moves: parseSeatedMoveSources(json).moves,
      }),
    ).toBeNull();
  });
});

/**
 * A PERFORMED set: its takes say how they start (`startsIn`), so their limb is laid on the
 * rider as a change from the performer's own riding pose. The performer sits upright on a
 * stool with his arms forward and down; the rider on the bike leans forward to her grips:
 * the two neutrals differ, as a performer's and a rider's do.
 *
 * @returns The file.
 */
const performed = (): { takes: (MotionTakeSource & Record<string, unknown>)[] } => {
  /**
   * A punch out to the right at shoulder height, the elbow a little bent, and back: but not
   * quite back (he ends with the arm 8 degrees off where it began, as performers do).
   *
   * @param t Seconds into the take.
   * @returns The pose.
   */
  const jab = (t: number): Pose => {
    const b = bump(t, 1.2);
    return {
      RightArm: turn(X, -55)
        .slerp(turn(Z, -80), b)
        .multiply(turn(X, -8 * (t / 1.2))),
      // (his elbows are bent as he rides, as a rider's are; at the strike the arm is not out straight)
      RightForeArm: turn(X, -35).slerp(turn(Z, -50), b),
      LeftForeArm: turn(X, -35),
      // (he leans 15 degrees forward as he rides: the rider on the bike leans further)
      Spine1: turn(X, 15),
      Spine2: turn(Y, -10 * b),
    };
  };
  const block = {
    limb: 'right-arm',
    kind: 'strike',
    toward: 'right',
    strikeFrame: 18,
    reachM: 0.3,
    trunk: 1,
  };
  return {
    ...(file() as object),
    takes: [
      take('jab_right', 1.2, { ...block, startsIn: 'riding', endsIn: 'riding' }, jab),
      // the same frames, not said to be performed: played as stored, from her own chest
      take('plain_right', 1.2, block, jab),
      // a kick to the left that ends with the foot 6 degrees off its rest
      take(
        'stomp_left',
        1.2,
        {
          limb: 'left-leg',
          kind: 'strike',
          toward: 'left',
          strikeFrame: 18,
          trunk: 0.5,
          startsIn: 'riding',
          endsIn: 'riding',
        },
        (t) => {
          const b = bump(t, 1.2);
          return {
            // (his foot rests under him, as a rider's does: 18 cm from where hers does)
            LeftLeg: turn(Y, 50 * b).multiply(turn(X, -60 - 6 * (t / 1.2))),
            LeftShin: turn(X, 110 * (1 - b)),
            Spine2: turn(Y, -20 * b),
          };
        },
      ),
    ],
  };
};

/**
 * Where the performer himself has a joint, from his hips, on a frame of a take: the take's
 * own pose on a body of its own, upright on its hips.
 *
 * @param name The take.
 * @param frame The frame.
 * @param joint The joint.
 * @returns The place, metres (to his left, up, ahead).
 */
function performerHas(name: string, frame: number, joint: string): Vector3 {
  const body = rig();
  const source = performed().takes.find((each) => each.name === name);
  if (source === undefined) throw new Error(`no take ${name}`);
  for (const each of JOINTS) {
    const q = source.bones[each];
    body
      .bone(each)
      .quaternion.set(q[frame * 4], q[frame * 4 + 1], q[frame * 4 + 2], q[frame * 4 + 3]);
  }
  return worldOf(body.bone(joint)).sub(worldOf(body.bone('Hips')));
}

describe("a performed take is laid as a change from the performer's own riding pose (seatedFit)", () => {
  /**
   * Play a move of the performed set to its end.
   *
   * @param move The move.
   * @param end The acting limb's end joint.
   * @returns The stage; where the end joint was from the hips on the strike frame; the largest turn of a joint of the limb in one frame, at the start and anywhere; how far the end joint was from its spot on the last frame.
   */
  function played(
    move: string,
    end: string,
  ): {
    s: Stage;
    struck: Vector3;
    firstTurn: number;
    mostTurn: number;
    endOff: number;
    spot: Vector3;
  } {
    const s = stage(performed());
    for (let i = 0; i < 10; i++) s.frame();
    const spot = worldOf(s.bone(end));
    const names =
      end === 'RightHand'
        ? ['RightArm', 'RightForeArm', 'RightHand']
        : ['LeftLeg', 'LeftShin', 'LeftFoot'];
    let last = names.map((name) => s.bone(name).quaternion.clone());
    expect(s.moves.play({ move })).not.toBeNull();
    const struck = new Vector3();
    let said = false;
    let firstTurn = 0;
    let mostTurn = 0;
    let frames = 0;
    while (s.moves.playing && frames < 400) {
      s.frame();
      frames += 1;
      const now = names.map((name) => s.bone(name).quaternion.clone());
      for (const [k, q] of now.entries()) {
        const angle = q.angleTo(last[k]) / DEG;
        if (frames <= 3) firstTurn = Math.max(firstTurn, angle);
        mostTurn = Math.max(mostTurn, angle);
      }
      last = now;
      if (!said && s.events.some((e) => e.name === 'contact')) {
        said = true;
        struck.copy(worldOf(s.bone(end))).sub(worldOf(s.bone('Hips')));
      }
    }
    expect(frames).toBe(72);
    return { s, struck, firstTurn, mostTurn, endOff: worldOf(s.bone(end)).distanceTo(spot), spot };
  }

  it('a punch lands where the performer threw it from the hips, not lower by what the rider leans further', () => {
    const his = performerHas('jab_right', 18, 'RightHand');
    const fitted = played('jab_right', 'RightHand');
    const plain = played('plain_right', 'RightHand');
    // as stored, from her own chest: 20 cm from where he threw it, most of it lower
    expect(plain.struck.distanceTo(his)).toBeGreaterThan(0.15);
    expect(his.y - plain.struck.y).toBeGreaterThan(0.07);
    // laid as a change from his pose: within 9 cm of it (8.0: her shoulder is 10 cm lower
    // and 22 cm further forward than his, and her elbow opens no further than his did from
    // where it was), under half as far off as the stored pose, and at his height to 4 cm
    expect(fitted.struck.distanceTo(his)).toBeLessThan(0.09);
    expect(fitted.struck.distanceTo(his)).toBeLessThan(0.5 * plain.struck.distanceTo(his));
    expect(Math.abs(his.y - fitted.struck.y)).toBeLessThan(0.04);
  });

  it("her elbow opens by what the performer's opened, from where it was, and no further", () => {
    const body = stage(performed());
    for (let i = 0; i < 10; i++) body.frame();
    /**
     * How far the right elbow is bent on a body, degrees (0: out straight).
     *
     * @param bone The body's bones.
     * @returns The bend.
     */
    const bendOf = (bone: (name: string) => Bone): number => {
      const a = worldOf(bone('RightArm'));
      const b = worldOf(bone('RightForeArm'));
      const c = worldOf(bone('RightHand'));
      return b.clone().sub(a).angleTo(c.clone().sub(b)) / DEG;
    };
    // the performer's own elbow on each frame of the take, on a body of its own
    const his: number[] = [];
    const source = performed().takes.find((each) => each.name === 'jab_right');
    if (source === undefined) throw new Error('no jab');
    const own = rig();
    for (let f = 0; f < source.frames; f++) {
      for (const each of JOINTS) {
        const q = source.bones[each];
        own.bone(each).quaternion.set(q[f * 4], q[f * 4 + 1], q[f * 4 + 2], q[f * 4 + 3]);
      }
      his.push(bendOf(own.bone));
    }
    const rest = bendOf(body.bone);
    body.moves.play({ move: 'jab_right' });
    let last = rest;
    let fastest = 0;
    let least = rest;
    while (body.moves.playing) {
      body.frame();
      const now = bendOf(body.bone);
      fastest = Math.max(fastest, Math.abs(now - last));
      least = Math.min(least, now);
      last = now;
    }
    // his elbow's fastest change in a drawn frame (half of one of his take's frames)
    let hisFastest = 0;
    for (let f = 1; f < his.length; f++)
      hisFastest = Math.max(hisFastest, Math.abs(his[f] - his[f - 1]) / 2);
    // hers moves about as fast as his (near her own grip her hand is brought to the grip
    // itself, which costs her elbow a few degrees a frame more) ...
    expect(hisFastest).toBeLessThan(3);
    expect(fastest).toBeLessThan(hisFastest + 5);
    // ... and it is opened no further than his opened from where hers was, give or take
    // what the way back onto her own grip asks
    expect(least).toBeGreaterThan(rest - (his[0] - Math.min(...his)) - 15);
  });

  it('the acting hand leaves from its own grip without a jump and ends ON it: nothing slides after the take', () => {
    const fitted = played('jab_right', 'RightHand');
    const plain = played('plain_right', 'RightHand');
    // the performer ends 3 cm off where he began, and his rest is not her grip: as stored
    // the hand ends centimetres from the grip and is eased onto it afterwards
    expect(plain.endOff).toBeGreaterThan(0.03);
    // laid on her own pose: on the grip on the take's last frame (under a millimetre) ...
    expect(fitted.endOff).toBeLessThan(0.001);
    // ... and it stays there: nothing is left to settle
    for (let i = 0; i < 90; i++) {
      fitted.s.frame();
      expect(worldOf(fitted.s.bone('RightHand')).distanceTo(fitted.spot)).toBeLessThan(0.001);
    }
    // it left the grip as she holds it: no joint of the arm turns far in the first frames
    expect(fitted.firstTurn).toBeLessThan(3);
    expect(fitted.mostTurn).toBeLessThan(25);
    // the left hand and both feet never left
    for (const limb of [0, 2, 3]) expect(fitted.s.seated.miss[limb]).toBeLessThan(0.001);
    // and afterwards the pose is the pose alone again, to the last bit
    for (let i = 0; i < 120; i++) fitted.s.frame();
    const alone = rig();
    const pose = createSeatedPose({ root: alone.root });
    pose?.apply(bike(), DT);
    expect(drawn(fitted.s.bone)).toEqual(drawn(alone.bone));
  });

  it('a kick: the foot goes where the performer kicked from the hips and comes back onto its own rest', () => {
    const his = performerHas('stomp_left', 18, 'LeftFoot');
    const fitted = played('stomp_left', 'LeftFoot');
    expect(fitted.struck.distanceTo(his)).toBeLessThan(0.02);
    expect(fitted.endOff).toBeLessThan(0.001);
    expect(fitted.firstTurn).toBeLessThan(2);
    for (let i = 0; i < 60; i++) {
      fitted.s.frame();
      expect(worldOf(fitted.s.bone('LeftFoot')).distanceTo(fitted.spot)).toBeLessThan(0.001);
    }
  });

  it('the grip may move under the take: the hand comes back onto the grip where it has gone', () => {
    const s = stage(performed());
    for (let i = 0; i < 10; i++) s.frame();
    s.moves.play({ move: 'jab_right' });
    let frames = 0;
    while (s.moves.playing) {
      // (the bars turn 20 degrees over the take)
      frames += 1;
      s.frame(bike((20 * frames) / 72));
    }
    const alone = rig();
    const pose = createSeatedPose({ root: alone.root });
    pose?.apply(bike(20), DT);
    expect(worldOf(s.bone('RightHand')).distanceTo(worldOf(alone.bone('RightHand')))).toBeLessThan(
      0.002,
    );
  });

  it('stopped in the middle, the hand is eased back onto its grip without a jump; a target still bends the strike onto it', () => {
    const s = stage(performed());
    for (let i = 0; i < 10; i++) s.frame();
    const grip = worldOf(s.bone('RightHand'));
    s.moves.play({ move: 'jab_right' });
    for (let i = 0; i < 30; i++) s.frame();
    expect(worldOf(s.bone('RightHand')).distanceTo(grip)).toBeGreaterThan(0.2);
    const names = ['RightArm', 'RightForeArm', 'RightHand'];
    let last = names.map((name) => s.bone(name).quaternion.clone());
    let lastAt = worldOf(s.bone('RightHand'));
    expect(s.moves.stop()).toBe(true);
    for (let i = 0; i < 150; i++) {
      s.frame();
      const now = names.map((name) => s.bone(name).quaternion.clone());
      for (const [k, q] of now.entries()) expect(q.angleTo(last[k]) / DEG).toBeLessThan(9);
      last = now;
      const at = worldOf(s.bone('RightHand'));
      expect(at.distanceTo(lastAt)).toBeLessThan(0.06);
      lastAt = at;
    }
    expect(worldOf(s.bone('RightHand')).distanceTo(grip)).toBeLessThan(0.001);
    // ---- aimed: 10 cm from where the take itself strikes on this rider
    const plainly = played('jab_right', 'RightHand');
    const hips = worldOf(plainly.s.bone('Hips'));
    const target = plainly.struck
      .clone()
      .add(hips)
      .add(new Vector3(0, 0.06, 0.08));
    const aimed = stage(performed());
    for (let i = 0; i < 10; i++) aimed.frame();
    aimed.moves.play({ move: 'jab_right', target });
    let at: Vector3 | null = null;
    while (aimed.moves.playing) {
      aimed.frame();
      if (at === null && aimed.events.some((e) => e.name === 'contact'))
        at = worldOf(aimed.bone('RightHand'));
    }
    const contact = aimed.events.find((e) => e.name === 'contact');
    expect(contact?.reason).toBe('');
    expect(at?.distanceTo(target)).toBeLessThan(0.01);
  });
});

/**
 * The performed set, and its punch and its kick again as takes PERFORMED FROM THE RIDING
 * POSTURE (`performedFrom: 'riding'`: the same frames, the word in the block), and a throw
 * ahead whose hand goes further than the rider's arm is long (he leans 40 degrees into it
 * and the rider takes none of his lean).
 *
 * @returns The file.
 */
const fromRiding = (): { takes: (MotionTakeSource & Record<string, unknown>)[] } => {
  const set = performed();
  const again = (name: string, as: string): MotionTakeSource & Record<string, unknown> => {
    const source = set.takes.find((each) => each.name === name);
    if (source === undefined) throw new Error(`no take ${name}`);
    return {
      ...source,
      name: as,
      seated: { ...(source.seated as object), performedFrom: 'riding' },
    };
  };
  return {
    ...set,
    takes: [
      ...set.takes,
      again('jab_right', 'jab_riding'),
      again('stomp_left', 'stomp_riding'),
      take(
        'lunge_riding',
        1.2,
        {
          limb: 'right-arm',
          kind: 'strike',
          toward: 'ahead',
          strikeFrame: 18,
          trunk: 0,
          startsIn: 'riding',
          endsIn: 'riding',
          performedFrom: 'riding',
        },
        (t) => {
          const b = bump(t, 1.2);
          return {
            RightArm: turn(X, -55 - 45 * b),
            RightForeArm: turn(X, -35 * (1 - b)),
            LeftForeArm: turn(X, -35),
            Spine1: turn(X, 15 + 40 * b),
          };
        },
      ),
    ],
  };
};

describe("a take performed from the riding posture is laid as the performer's CHANGE at every distance (`performedFrom: 'riding'`)", () => {
  /**
   * Where the performer has a joint from his hips on a frame of a take of the set, on a body
   * of his own.
   *
   * @param name The take.
   * @param frame The frame.
   * @param joint The joint.
   * @returns The place, metres.
   */
  const hisAt = (name: string, frame: number, joint: string): Vector3 => {
    const body = rig();
    const source = fromRiding().takes.find((each) => each.name === name);
    if (source === undefined) throw new Error(`no take ${name}`);
    for (const each of JOINTS) {
      const q = source.bones[each];
      body
        .bone(each)
        .quaternion.set(q[frame * 4], q[frame * 4 + 1], q[frame * 4 + 2], q[frame * 4 + 3]);
    }
    return worldOf(body.bone(joint)).sub(worldOf(body.bone('Hips')));
  };

  /**
   * Play a move to its end and watch its acting limb.
   *
   * @param move The move.
   * @param names The limb's three joints: shoulder or hip joint, elbow or knee, wrist or ankle.
   * @param frames The take's last frame.
   * @returns What was seen.
   */
  function watch(
    move: string,
    names: [string, string, string],
    frames = 36,
  ): {
    s: Stage;
    spot: Vector3;
    /** Per frame of the take up to the frame his end is furthest from his first, where her own spot plus his change lies no further from her shoulder or hip joint than her own spot does: how far her end is from it, metres. */
    off: number[];
    /** The largest of them, and the furthest his change is on those frames. */
    offMost: number;
    changeMost: number;
    far: number;
    /** The largest turn of a joint of the limb in one drawn frame, degrees; the largest turn of the way its middle joint points off the limb's line. */
    turnMost: number;
    swingMost: number;
    endOff: number;
    /** Per drawn frame: how far her end is from her shoulder or hip joint, and how far it was asked (her spot plus his change), as shares of the limb's length. */
    reach: number[];
    asked: number[];
  } {
    const s = stage(fromRiding());
    for (let i = 0; i < 10; i++) s.frame();
    const [upper, lower, end] = names;
    const spot = worldOf(s.bone(end));
    const his: Vector3[] = [];
    for (let f = 0; f <= frames; f++) his.push(hisAt(move, f, end));
    let far = 0;
    for (let f = 0; f <= frames; f++)
      if (his[f].distanceTo(his[0]) > his[far].distanceTo(his[0])) far = f;
    const whole =
      worldOf(s.bone(upper)).distanceTo(worldOf(s.bone(lower))) +
      worldOf(s.bone(lower)).distanceTo(spot);
    const way = (): Vector3 => {
      const a = worldOf(s.bone(upper));
      const line = worldOf(s.bone(end)).sub(a).normalize();
      const b = worldOf(s.bone(lower)).sub(a);
      return b.addScaledVector(line, -b.dot(line)).normalize();
    };
    let last = names.map((name) => s.bone(name).quaternion.clone());
    let lastWay = way();
    // (as far as her limb is stretched as she rides: up to there the place is his change itself)
    const open = spot.distanceTo(worldOf(s.bone(upper))) / whole;
    expect(s.moves.play({ move })).not.toBeNull();
    const off: number[] = [0];
    const reach: number[] = [];
    const asked: number[] = [];
    let changeMost = 0;
    let turnMost = 0;
    let swingMost = 0;
    let drawnFrames = 0;
    while (s.moves.playing && drawnFrames < 400) {
      s.frame();
      drawnFrames += 1;
      const now = names.map((name) => s.bone(name).quaternion.clone());
      for (const [k, q] of now.entries()) turnMost = Math.max(turnMost, q.angleTo(last[k]) / DEG);
      last = now;
      const nowWay = way();
      swingMost = Math.max(swingMost, nowWay.angleTo(lastWay) / DEG);
      lastWay = nowWay;
      const at = worldOf(s.bone(end));
      reach.push(at.distanceTo(worldOf(s.bone(upper))) / whole);
      // (a drawn frame is half a frame of the take: every second one is a frame of the take)
      const f = drawnFrames / 2;
      const f0 = Math.min(frames, Math.floor(f));
      const f1 = Math.min(frames, f0 + 1);
      const change = his[f0]
        .clone()
        .lerp(his[f1], f - f0)
        .sub(his[0]);
      asked.push(
        spot
          .clone()
          .add(change)
          .distanceTo(worldOf(s.bone(upper))) / whole,
      );
      if (drawnFrames % 2 === 0 && f <= far && asked[asked.length - 1] <= open) {
        off.push(at.distanceTo(spot.clone().add(change)));
        changeMost = Math.max(changeMost, change.length());
      }
    }
    expect(drawnFrames).toBe(frames * 2);
    return {
      s,
      spot,
      off,
      offMost: Math.max(...off),
      changeMost,
      far,
      turnMost,
      swingMost,
      endOff: worldOf(s.bone(end)).distanceTo(spot),
      reach,
      asked,
    };
  }
  const ARM: [string, string, string] = ['RightArm', 'RightForeArm', 'RightHand'];
  const LEG: [string, string, string] = ['LeftLeg', 'LeftShin', 'LeftFoot'];

  it('the set states it by a word in the block; any other word, or none, is as before', () => {
    const { moves } = parseSeatedMoveSources(fromRiding());
    const said = Object.fromEntries(moves.map((m) => [m.take, m.performedFrom]));
    expect(said.jab_riding).toBe('riding');
    expect(said.stomp_riding).toBe('riding');
    expect(said.jab_right).toBeNull();
    expect(said.plain_right).toBeNull();
    const other = fromRiding();
    (other.takes[other.takes.length - 1].seated as Record<string, unknown>).performedFrom =
      'performed FROM THE RIDING POSTURE, second order';
    expect(parseSeatedMoveSources(other).moves.at(-1)?.performedFrom).toBeNull();
  });

  it('the fit itself: the place asked lies on the line from her shoulder or hip joint to her own spot plus his change on every frame; at the strike the limb is stretched to HIS share of its length; on the last frame it is her own spot', () => {
    const json = fromRiding();
    const { root, bone } = rig();
    createSeatedPose({ root })?.apply(bike(), DT);
    const data = parseMotionSet(json, { modules: [SEATED_MOVES_MODULE] });
    const parts: [string, string, string, string[]][] = [
      ['LeftArm', 'LeftForeArm', 'LeftHand', ['LeftShoulder']],
      ['RightArm', 'RightForeArm', 'RightHand', ['RightShoulder']],
      ['LeftLeg', 'LeftShin', 'LeftFoot', ['LeftToeBase']],
      ['RightLeg', 'RightShin', 'RightFoot', ['RightToeBase']],
    ];
    const fit = createSeatedFit({
      root,
      hips: bone('Hips'),
      hipJoints: [bone('LeftLeg'), bone('RightLeg')],
      data,
      hipsJoint: data.joints.indexOf('Hips'),
      limbs: parts.map(([upper, lower, end, more]) => ({
        upper: bone(upper),
        lower: bone(lower),
        end: bone(end),
        mask: [upper, lower, end, ...more],
      })),
      columns: parts.flatMap(([upper, lower, end, more]) => [upper, lower, end, ...more]),
    });
    const pose = new Float32Array(16 * 4);
    const wanted = new Vector3();
    const seat = new Quaternion();
    const STRIKE = 18;
    for (const [name, limb] of [
      ['stomp_riding', 2],
      ['jab_riding', 1],
    ] as const) {
      const [upper, lower, end] = parts[limb];
      const stored = data.takes.find((each) => each.name === name);
      if (stored === undefined) throw new Error(`no take ${name}`);
      const frames = stored.last - stored.first;
      const changing = fit.measure(
        limb,
        stored.first,
        stored.last,
        stored.first,
        true,
        true,
        stored.first + STRIKE,
      );
      const mixing = fit.measure(limb, stored.first, stored.last, stored.first, true);
      if (changing === null || mixing === null) throw new Error('no measure');
      expect(changing.change).toBe(true);
      expect(mixing.change).toBe(false);
      expect(changing.peak).toBe(stored.first + STRIKE);
      // (how far her limb is stretched as the take begins: her own share of its length)
      fit.start(limb);
      const spot = worldOf(bone(end));
      const top = worldOf(bone(upper));
      const whole = top.distanceTo(worldOf(bone(lower))) + worldOf(bone(lower)).distanceTo(spot);
      const hers = spot.distanceTo(top) / whole;
      const his: Vector3[] = [];
      for (let f = 0; f <= frames; f++) his.push(hisAt(name, f, end));
      // his own share of his limb's length at the strike
      const hisTop = hisAt(name, STRIKE, upper);
      const hisMid = hisAt(name, STRIKE, lower);
      const hisShare =
        his[STRIKE].distanceTo(hisTop) /
        (hisMid.distanceTo(hisTop) + his[STRIKE].distanceTo(hisMid));
      let last = hers;
      for (let f = 0; f <= STRIKE; f++) {
        const asked = spot.clone().add(his[f]).sub(his[0]);
        // (the share of her own spot is said whole: her own spot plus his change)
        expect(fit.pose(limb, changing, stored.first + f, seat, pose, 0, wanted)).toBe(1);
        // WHICH WAY: the take's own
        if (f > 0)
          expect(
            wanted.clone().sub(top).normalize().dot(asked.clone().sub(top).normalize()),
          ).toBeGreaterThan(1 - 1e-5);
        const share = wanted.distanceTo(top) / whole;
        expect(share).toBeLessThan(SEATED_FIT.reachMost);
        // drawn in under her own share the place is his change itself
        if (asked.distanceTo(top) <= hers * whole)
          expect(wanted.distanceTo(asked)).toBeLessThan(1e-5);
        last = share;
      }
      // HOW FAR, at the strike: his share of his limb (the kick: his leg out straight, hers
      // slowed into 0.99 of its length where his change alone asks 1.05 of it and is cut
      // short; the punch: his arm at 0.91 of its length, hers at 0.91 where his change
      // alone asks 1.26 arm lengths)
      const land =
        hisShare <= SEATED_FIT.reachLand
          ? hisShare
          : SEATED_FIT.reachLand +
            (SEATED_FIT.reachMost - SEATED_FIT.reachLand) *
              (1 -
                Math.exp(
                  -(hisShare - SEATED_FIT.reachLand) /
                    (SEATED_FIT.reachMost - SEATED_FIT.reachLand),
                ));
      expect(hisShare).toBeGreaterThan(hers);
      expect(last).toBeCloseTo(land, 3);
      // he ends off his first frame (the kick by 5 cm, the punch by 7): the last frame asks her own spot
      expect(his[frames].distanceTo(his[0])).toBeGreaterThan(0.02);
      fit.pose(limb, changing, stored.last, seat, pose, 0, wanted);
      expect(wanted.distanceTo(spot)).toBe(0);
      // as before (the mix by distance) the strike frame asks another place
      fit.pose(limb, changing, stored.first + STRIKE, seat, pose, 0, wanted);
      const now = wanted.clone();
      fit.pose(limb, mixing, stored.first + STRIKE, seat, pose, 0, wanted);
      expect(wanted.distanceTo(now)).toBeGreaterThan(0.05);
    }
  });

  it('on the rider: at the strike the leg is stretched to his share of its length, the foot on the line to its own rest plus his change; no knee or elbow flips', () => {
    const now = watch('stomp_riding', LEG);
    const before = watch('stomp_left', LEG);
    // (the take's frame 18, its strike, is drawn frame 36: his leg is out straight there)
    expect(now.reach[35]).toBeGreaterThan(0.98);
    expect(now.reach[35]).toBeLessThan(SEATED_FIT.reachMost);
    expect(Math.max(...now.reach)).toBeLessThan(1);
    // drawn in under her own share of the leg, the foot is on its own rest plus his change
    // (but for the few millimetres it lags as it leaves its rest, as every take does)
    expect(now.offMost).toBeLessThan(0.008);
    // the largest turn of a joint of the limb in a drawn frame, and of the way the knee or
    // elbow points off the limb's line: 4.6 and 3.3 degrees (as before 6.7 and 7.5); the
    // punch 12.3 and 3.6 (his change asks her hand 1.26 arm lengths from her shoulder, and
    // her arm is drawn to his share of it, 0.91, on the way: its elbow closes as the hand
    // goes out)
    expect(before.turnMost).toBeGreaterThan(6);
    expect(now.turnMost).toBeLessThan(6);
    expect(now.swingMost).toBeLessThan(5);
    const punch = watch('jab_riding', ARM);
    expect(punch.turnMost).toBeLessThan(14);
    expect(punch.swingMost).toBeLessThan(5);
  });

  it('it ends ON its own grip or rest and in her own pose: nothing slides after the take', () => {
    for (const [move, names] of [
      ['jab_riding', ARM],
      ['stomp_riding', LEG],
      ['lunge_riding', ARM],
    ] as const) {
      const seen = watch(move, names);
      // (on the drawn frame that says done: under a hundredth of a millimetre)
      expect(seen.endOff).toBeLessThan(1e-5);
      for (let i = 0; i < 90; i++) {
        seen.s.frame();
        expect(worldOf(seen.s.bone(names[2])).distanceTo(seen.spot)).toBeLessThan(5e-4);
      }
      for (let i = 0; i < 120; i++) seen.s.frame();
      const alone = rig();
      createSeatedPose({ root: alone.root })?.apply(bike(), DT);
      expect(drawn(seen.s.bone)).toEqual(drawn(alone.bone));
    }
  });

  it("a punch thrown past the arm's length: the arm is stretched to his share of it with the timing of his change, rising all the way to the strike; it never stands still on the way and never locks out", () => {
    const seen = watch('lunge_riding', ARM);
    // his change asks the hand 1.44 arm lengths from her shoulder
    expect(Math.max(...seen.asked)).toBeGreaterThan(1.3);
    expect(Math.max(...seen.reach)).toBeLessThan(1);
    // (the strike is the take's frame 18, drawn frame 36: his arm is out straight there)
    expect(seen.reach[35]).toBeGreaterThan(0.98);
    // on the way out, from where his change first takes the hand past her own share of
    // the arm to the strike, every drawn frame stretches the arm further than the one before
    let rising = 0;
    for (let i = 1; i < 36; i += 1) {
      // (his change comes in over its first 5 cm: from a tenth of an arm's length on)
      if (seen.asked[i - 1] <= seen.asked[0] + 0.15) continue;
      rising += 1;
      expect(seen.reach[i]).toBeGreaterThan(seen.reach[i - 1]);
    }
    expect(rising).toBeGreaterThan(15);
  });

  it('without the word nothing changes, to the last bit', () => {
    for (const move of ['jab_right', 'stomp_left', 'plain_right']) {
      const a = stage(performed());
      const b = stage(fromRiding());
      for (let i = 0; i < 10; i++) {
        a.frame();
        b.frame();
      }
      expect(a.moves.play({ move })).not.toBeNull();
      expect(b.moves.play({ move })).not.toBeNull();
      for (let i = 0; i < 140; i++) {
        a.frame();
        b.frame();
        expect(drawn(b.bone)).toEqual(drawn(a.bone));
      }
    }
  });
});

/**
 * A set with one take in which the performer's PELVIS rolls on the seat: 30 degrees to his
 * right and back while he kicks to the left, his trunk going over with it. It is stored as a
 * performed set stores it: against a still pelvis, the pelvis' turn carried into the first
 * joint of the spine and the two thighs, and the pelvis' own turn kept beside the poses.
 *
 * @returns The file.
 */
const rolling = (): unknown => {
  const seconds = 1.2;
  const frames = Math.round(seconds * FPS) + 1;
  const roll = (t: number): Quaternion => turn(Z, 30 * bump(t, seconds));
  const hipsAsPerformed: number[] = [];
  for (let f = 0; f < frames; f++) {
    const q = roll(f / FPS);
    hipsAsPerformed.push(q.x, q.y, q.z, q.w);
  }
  return {
    ...(file() as object),
    takes: [
      take(
        'lean_kick_left',
        seconds,
        {
          limb: 'left-leg',
          kind: 'strike',
          toward: 'left',
          strikeFrame: 18,
          trunk: 1,
          startsIn: 'riding',
          endsIn: 'riding',
          pelvis: { hipsAsPerformed },
        },
        (t) => {
          const b = bump(t, seconds);
          return {
            // (as read: the spine straight on the pelvis, the right thigh as he sits, the left one kicking)
            Spine1: roll(t),
            RightLeg: roll(t).multiply(turn(X, -80)),
            LeftLeg: roll(t).multiply(turn(Y, 50 * b).multiply(turn(X, -60))),
            LeftShin: turn(X, 110 * (1 - b)),
          };
        },
      ),
    ],
  };
};

describe("the pelvis rolls and swivels on the seat as the performer's did", () => {
  /** A bike with no grips: nothing holds the trunk back. */
  const noGrips = (): SeatedSpots => ({ ...bike(), hands: [null, null] });
  const turnOf = (bone: Object3D): Quaternion => bone.getWorldQuaternion(new Quaternion());

  it("the hips turn by the take's own pelvis turn about the seat's spot; the trunk and the other leg point as they did", () => {
    const rolled = stage(rolling());
    const still = stage(rolling(), 0);
    for (const s of [rolled, still]) for (let i = 0; i < 10; i++) s.frame(noGrips());
    const hipsRest = turnOf(rolled.bone('Hips'));
    const chestRest = turnOf(rolled.bone('Chest'));
    const hipsAt = worldOf(rolled.bone('Hips'));
    const seat = noGrips().seat.position;
    const stillHips = still.bone('Hips').quaternion.clone();
    rolled.moves.play({ move: 'lean_kick_left' });
    still.moves.play({ move: 'lean_kick_left' });
    let most = 0;
    let moved = 0;
    let chest = 0;
    let frames = 0;
    while (rolled.moves.playing && frames < 400) {
      rolled.frame();
      still.frame();
      frames += 1;
      most = Math.max(most, turnOf(rolled.bone('Hips')).angleTo(hipsRest) / DEG);
      chest = Math.max(chest, turnOf(rolled.bone('Chest')).angleTo(chestRest) / DEG);
      // the pelvis rolls ON the seat: the hips joint stays as far from the seat's spot as it was
      const at = worldOf(rolled.bone('Hips'));
      expect(Math.abs(at.distanceTo(seat) - hipsAt.distanceTo(seat))).toBeLessThan(1e-4);
      moved = Math.max(moved, at.distanceTo(hipsAt));
      // with no share of it, the hips are never written
      expect(still.bone('Hips').quaternion.equals(stillHips)).toBe(true);
      // the trunk points the same way whether the pelvis takes the turn or the spine does
      expect(turnOf(rolled.bone('Chest')).angleTo(turnOf(still.bone('Chest'))) / DEG).toBeLessThan(
        0.5,
      );
      // the right foot stays on its rest, from a hip joint that has moved
      expect(rolled.seated.miss[3]).toBeLessThan(0.001);
      expect(still.seated.miss[3]).toBeLessThan(0.001);
    }
    expect(frames).toBe(72);
    // 30 degrees, as he rolled; the trunk went over by as much; the hips joint moved a few centimetres
    expect(most).toBeGreaterThan(29);
    expect(most).toBeLessThan(31);
    expect(chest).toBeGreaterThan(28);
    expect(moved).toBeGreaterThan(0.02);
    expect(moved).toBeLessThan(0.08);
    // ---- afterwards the pose is the pose alone again, to the last bit
    for (let i = 0; i < 200; i++) rolled.frame();
    const alone = rig();
    const pose = createSeatedPose({ root: alone.root });
    pose?.apply(noGrips(), DT);
    expect(drawn(rolled.bone)).toEqual(drawn(alone.bone));
  });

  it("with both hands on their grips the pelvis' turn is taken back with the trunk's, as far as the hands need", () => {
    const s = stage(rolling());
    for (let i = 0; i < 10; i++) s.frame();
    const hipsRest = turnOf(s.bone('Hips'));
    s.moves.play({ move: 'lean_kick_left', hands: 'hold' });
    expect(s.moves.also).toBe(-1);
    let most = 0;
    while (s.moves.playing) {
      s.frame();
      most = Math.max(most, turnOf(s.bone('Hips')).angleTo(hipsRest) / DEG);
      for (const limb of [0, 1, 3]) expect(s.seated.miss[limb]).toBeLessThan(0.001);
    }
    expect(most).toBeGreaterThan(3);
    expect(most).toBeLessThan(30);
  });

  it('a move stopped in the middle of a roll lets the pelvis come back without a jump', () => {
    const s = stage(rolling());
    for (let i = 0; i < 10; i++) s.frame(noGrips());
    s.moves.play({ move: 'lean_kick_left' });
    for (let i = 0; i < 36; i++) s.frame();
    let last = turnOf(s.bone('Hips'));
    const rest = (() => {
      const alone = rig();
      createSeatedPose({ root: alone.root })?.apply(noGrips(), DT);
      return turnOf(alone.bone('Hips'));
    })();
    expect(last.angleTo(rest) / DEG).toBeGreaterThan(25);
    s.moves.stop();
    for (let i = 0; i < 200; i++) {
      s.frame();
      const now = turnOf(s.bone('Hips'));
      expect(now.angleTo(last) / DEG).toBeLessThan(3);
      last = now;
    }
    expect(last.angleTo(rest) / DEG).toBeLessThan(0.01);
  });
});

describe('in a performed kick the hand on the far side from the lean may go with the body', () => {
  it("in a take performed from the riding posture that hand's change is counted in his chest's frame and laid in hers: it goes out with the body and lands ON its grip", () => {
    const json = rolling() as { takes: (MotionTakeSource & Record<string, unknown>)[] };
    const kick = json.takes[0];
    json.takes.push({
      ...kick,
      name: 'lean_kick_riding',
      seated: { ...(kick.seated as object), performedFrom: 'riding' },
    });
    const s = stage(json);
    for (let i = 0; i < 10; i++) s.frame();
    const grips = ['LeftHand', 'RightHand'].map((name) => worldOf(s.bone(name)));
    expect(s.moves.play({ move: 'lean_kick_riding', hands: 'follow' })).not.toBeNull();
    expect(s.moves.also).toBe(0);
    let left = 0;
    let step = 0;
    let last = grips[0].clone();
    while (s.moves.playing) {
      s.frame();
      const at = worldOf(s.bone('LeftHand'));
      left = Math.max(left, at.distanceTo(grips[0]));
      step = Math.max(step, at.distanceTo(last));
      last = at;
      // (the near hand holds its grip all the way)
      expect(worldOf(s.bone('RightHand')).distanceTo(grips[1])).toBeLessThan(0.001);
    }
    // the far hand went with the body (his chest rolls 30 degrees: his hand goes with it)
    // without a jump, and is back ON its grip on the take's last frame, and stays
    expect(left).toBeGreaterThan(0.03);
    expect(step).toBeLessThan(0.03);
    expect(worldOf(s.bone('LeftHand')).distanceTo(grips[0])).toBeLessThan(1e-5);
    for (let i = 0; i < 90; i++) {
      s.frame();
      expect(worldOf(s.bone('LeftHand')).distanceTo(grips[0])).toBeLessThan(5e-4);
    }
  });

  it("'follow': the pelvis turns in full, the far hand leaves its grip and lands ON it at the take's end; 'hold': both hands stay and the lean is taken back", () => {
    const follow = stage(rolling());
    const hold = stage(rolling());
    for (const s of [follow, hold]) for (let i = 0; i < 10; i++) s.frame();
    const turnOf = (bone: Object3D): Quaternion => bone.getWorldQuaternion(new Quaternion());
    const hipsRest = turnOf(follow.bone('Hips'));
    const grips = ['LeftHand', 'RightHand'].map((name) => worldOf(follow.bone(name)));
    // (the take leans to his right: the left hand is on the far side; asked for: the default is to hold)
    expect(follow.moves.play({ move: 'lean_kick_left', hands: 'follow' })).not.toBeNull();
    expect(follow.moves.also).toBe(0);
    expect(hold.moves.play({ move: 'lean_kick_left', hands: 'hold' })).not.toBeNull();
    expect(hold.moves.also).toBe(-1);
    let followTurn = 0;
    let holdTurn = 0;
    let left = 0;
    while (follow.moves.playing) {
      follow.frame();
      hold.frame();
      followTurn = Math.max(followTurn, turnOf(follow.bone('Hips')).angleTo(hipsRest) / DEG);
      holdTurn = Math.max(holdTurn, turnOf(hold.bone('Hips')).angleTo(hipsRest) / DEG);
      left = Math.max(left, worldOf(follow.bone('LeftHand')).distanceTo(grips[0]));
      // the near hand holds its grip all the way, and both do when asked to hold
      expect(worldOf(follow.bone('RightHand')).distanceTo(grips[1])).toBeLessThan(0.001);
      for (const [k, name] of ['LeftHand', 'RightHand'].entries())
        expect(worldOf(hold.bone(name)).distanceTo(grips[k])).toBeLessThan(0.001);
    }
    // more of the performer's 30 degree roll shows when the far hand goes with the body
    expect(followTurn).toBeGreaterThan(holdTurn + 3);
    expect(left).toBeGreaterThan(0.03);
    // the hand that left is back ON its grip on the take's last frame, and stays
    expect(worldOf(follow.bone('LeftHand')).distanceTo(grips[0])).toBeLessThan(0.001);
    for (let i = 0; i < 90; i++) {
      follow.frame();
      expect(worldOf(follow.bone('LeftHand')).distanceTo(grips[0])).toBeLessThan(0.001);
    }
    // (afterwards the trunk is held back for it again)
    for (let i = 0; i < 120; i++) follow.frame();
    expect(follow.moves.also).toBe(-1);
  });
});

/**
 * A set with one more take: a dive, the trunk folded 50 degrees forward and back with no
 * limb acting, the pelvis pitching 15 degrees forward on the seat with it.
 *
 * @returns The set's file.
 */
const diving = (): unknown => {
  const seconds = 1;
  const frames = Math.round(seconds * FPS) + 1;
  const pitch = (t: number): Quaternion => turn(X, 15 * bump(t, seconds));
  const hipsAsPerformed: number[] = [];
  for (let f = 0; f < frames; f++) {
    const q = pitch(f / FPS);
    hipsAsPerformed.push(q.x, q.y, q.z, q.w);
  }
  return {
    ...(rolling() as object),
    takes: [
      ...(rolling() as { takes: unknown[] }).takes,
      take(
        'dive',
        seconds,
        { kind: 'react', trunk: 1, startsIn: 'riding', pelvis: { hipsAsPerformed } },
        (t) => ({
          // (as read: the pelvis' own pitch is in the first joint of the spine and the thighs)
          Spine1: pitch(t).multiply(turn(X, 35 * bump(t, seconds))),
          LeftLeg: pitch(t).multiply(turn(X, -80)),
          RightLeg: pitch(t).multiply(turn(X, -80)),
        }),
      ),
    ],
  };
};

/**
 * A level table as a keep-out shape: from 5 cm ahead of the seat spot to 1.2 m ahead, a
 * metre to each side.
 *
 * @param height Its top, metres.
 * @param laid Whether a move is kept out of it.
 * @returns The shape.
 */
const tableAt = (height: number, laid: boolean): NonNullable<SeatedSpots['keepOut']> => ({
  frame: { position: new Vector3(), quaternion: new Quaternion() },
  map: {
    x0: -1,
    z0: 0.05,
    step: 0.05,
    columns: 41,
    rows: 24,
    heights: new Float32Array(41 * 24).fill(height),
  },
  laid,
});

describe('the take is known ahead: the seat plans what it gives up to stay out of the machine', () => {
  const noGrips = (): SeatedSpots => ({ ...bike(), hands: [null, null] });
  /**
   * The table's height that leaves a gap under the trunk of the pose alone.
   *
   * @param gap The gap, metres.
   * @returns The height, metres.
   */
  const under = (gap: number): number => {
    const probe = stage();
    for (let i = 0; i < 90; i++) probe.frame({ ...noGrips(), keepOut: tableAt(0.2, false) });
    return 0.2 + probe.seated.gapOf('trunk') - gap;
  };

  it('what it says of a sample is what its play lays on that frame: the trunk and the pelvis', () => {
    for (const name of ['dive', 'lean_kick_left']) {
      const playedOne = stage(diving());
      const said = stage(diving());
      for (const s of [playedOne, said]) {
        s.dt = 1 / FPS;
        for (let i = 0; i < 60; i++) s.frame(noGrips());
      }
      expect(playedOne.moves.play({ move: name })).not.toBeNull();
      expect(said.moves.play({ move: name })).not.toBeNull();
      const ahead = said.moves.ahead;
      if (ahead === undefined) throw new Error('the layer does not say its take ahead');
      expect(ahead.serial).toBe(1);
      expect(ahead.step).toBeCloseTo(1 / FPS, 12);
      const samples = ahead.samples;
      expect(samples).toBe(name === 'lean_kick_left' ? 37 : 31);
      // (the pose alone as it stands on the bones of the second rider, to stand each sample on)
      const trunk = ['Spine1', 'Spine2', 'Chest', 'Neck1', 'Neck2', 'Head'];
      const alone = trunk.map((joint) => said.bone(joint).quaternion.clone());
      const pelvis = new Quaternion();
      const hipsAlone = playedOne.bone('Hips').quaternion.clone();
      let turned = 0;
      for (let i = 1; i < samples; i += 1) {
        playedOne.frame();
        for (const [k, joint] of trunk.entries()) said.bone(joint).quaternion.copy(alone[k]);
        const rolls = ahead.stand(i, said.spots, pelvis);
        // (a play leaves the pose alone without a step in its speed: on its first frames it is a
        // little behind the take itself, by under half a degree; then it is the take's own turn)
        for (const joint of trunk)
          expect(
            said.bone(joint).quaternion.angleTo(playedOne.bone(joint).quaternion) / DEG,
          ).toBeLessThan(i < 15 ? 0.5 : 0.05);
        // (the pelvis' own turn on the seat, in its own frame)
        const hips = hipsAlone.clone().invert().multiply(playedOne.bone('Hips').quaternion);
        expect(pelvis.angleTo(hips) / DEG).toBeLessThan(i < 15 ? 0.5 : 0.05);
        expect(rolls).toBe(pelvis.angleTo(new Quaternion()) > 1e-6);
        turned = Math.max(turned, pelvis.angleTo(new Quaternion()) / DEG);
      }
      expect(turned).toBeCloseTo(name === 'dive' ? 15 : 30, 0);
      // (nothing moved on: the second rider's take is still on its first frame)
      expect(said.moves.seconds).toBe(0);
    }
  });

  it('a take that needs nothing is the same to the last bit with the limit on and with it off', () => {
    const height = under(0.3);
    for (const name of ['dive', 'lean_kick_left']) {
      const off = stage(diving());
      const on = stage(diving());
      const spotsOff = { ...bike(), keepOut: tableAt(height, false) };
      const spotsOn = { ...bike(), keepOut: tableAt(height, true) };
      for (let i = 0; i < 90; i++) {
        off.frame(spotsOff);
        on.frame(spotsOn);
      }
      off.moves.play({ move: name });
      on.moves.play({ move: name });
      for (let i = 0; i < 160; i++) {
        off.frame();
        on.frame();
        expect(drawn(on.bone)).toEqual(drawn(off.bone));
      }
      expect(on.seated.laidPlan?.needing).toBe(0);
      expect(on.seated.laidPlan?.samples).toBe(name === 'dive' ? 31 : 37);
      expect(on.seated.laidNet).toBe(0);
      expect(off.seated.laidPlan).toBe(null);
    }
  });

  it('a take that would go into the machine stays out of it on every frame, with no joint turning faster for it', () => {
    const height = under(0.02);
    const runs = [false, true].map((limit) => {
      const s = stage(diving());
      const spots = { ...noGrips(), keepOut: tableAt(height, limit) };
      for (let i = 0; i < 90; i++) s.frame(spots);
      s.moves.play({ move: 'dive' });
      let gap = Infinity;
      let fastest = 0;
      let back = 0;
      let raised = 0;
      const names = ['Hips', 'Spine1', 'Spine2', 'Chest', 'Neck1', 'Head'];
      let was = names.map((joint) => s.bone(joint).getWorldQuaternion(new Quaternion()));
      for (let i = 0; i < 150; i++) {
        s.frame();
        gap = Math.min(gap, s.seated.gapOf('trunk'), s.seated.gapOf('head'));
        back = Math.max(back, s.seated.laidBack);
        raised = Math.max(raised, s.seated.laidRaised / DEG);
        const now = names.map((joint) => s.bone(joint).getWorldQuaternion(new Quaternion()));
        for (const [k, q] of now.entries()) fastest = Math.max(fastest, q.angleTo(was[k]) / DEG);
        was = now;
      }
      return { gap, fastest, back, raised, s };
    });
    const [off, on] = runs;
    expect(off.gap).toBeLessThan(-0.03);
    expect(off.back).toBe(0);
    expect(on.gap).toBeGreaterThan(0);
    expect(on.gap).toBeLessThan(SEATED.aheadClear + 0.004);
    expect(on.back + on.raised).toBeGreaterThan(0);
    expect(on.s.seated.laidNet).toBe(0);
    expect(on.s.seated.laidPlan?.needing ?? 0).toBeGreaterThan(3);
    expect(on.fastest).toBeLessThanOrEqual(off.fastest + 0.05);
    // (when the take is over the rider sits as with no limit)
    expect(drawn(on.s.bone)).toEqual(drawn(off.s.bone));
  });
});

describe('a driven hand gives way along the shortest way out of the machine, planned ahead', () => {
  /**
   * A block beside the rider as a keep-out shape: to her right, from 45 cm out, level on top.
   *
   * @param top Its top, metres.
   * @param laid Whether a move is kept out of it.
   * @param limbs Whether a driven limb is part of the plan (left out: it is).
   * @returns The shape.
   */
  const block = (
    top: number,
    laid: boolean,
    limbs?: boolean,
  ): NonNullable<SeatedSpots['keepOut']> => {
    const columns = 41;
    const rows = 41;
    const heights = new Float32Array(columns * rows).fill(-Infinity);
    for (let r = 0; r < rows; r += 1)
      for (let c = 0; c < columns; c += 1)
        if (-1.2 + c * 0.05 <= -0.45) heights[r * columns + c] = top;
    return {
      frame: { position: new Vector3(), quaternion: new Quaternion() },
      map: { x0: -1.2, z0: -0.8, step: 0.05, columns, rows, heights },
      laid,
      ...(limbs !== undefined ? { laidLimbs: limbs } : {}),
    };
  };
  /**
   * The jab played on a rider beside a block.
   *
   * @param shape The block, or nothing.
   * @returns The smallest gap of the right arm, the arm's largest turn of a joint in a frame, how far the hand ends from its grip, every frame's numbers, and the stage.
   */
  const jabbed = (
    shape: NonNullable<SeatedSpots['keepOut']> | null,
  ): { gap: number; alone: number; turn: number; endOff: number; rows: number[][]; s: Stage } => {
    const s = stage(performed());
    const spots: SeatedSpots = { ...bike(), ...(shape !== null ? { keepOut: shape } : {}) };
    for (let i = 0; i < 90; i++) s.frame(spots);
    const alone = s.seated.gapOf('right-arm');
    const grip = worldOf(s.bone('RightHand'));
    expect(s.moves.play({ move: 'jab_right' })).not.toBeNull();
    const arm = ['RightShoulder', 'RightArm', 'RightForeArm'];
    let was = arm.map((joint) => s.bone(joint).quaternion.clone());
    let gap = Infinity;
    let turned = 0;
    let endOff = Infinity;
    const rows: number[][] = [];
    for (let i = 0; i < 200; i++) {
      const playing = s.moves.playing;
      s.frame();
      const now = shape !== null ? s.seated.gapOf('right-arm') : Number.NaN;
      if (now < gap) gap = now;
      for (const [k, joint] of arm.entries()) {
        turned = Math.max(turned, s.bone(joint).quaternion.angleTo(was[k]) / DEG);
        was[k].copy(s.bone(joint).quaternion);
      }
      was = was.slice();
      // (the take's last frame: the hand is to be on its grip)
      if (playing && !s.moves.playing) endOff = worldOf(s.bone('RightHand')).distanceTo(grip);
      rows.push(drawn(s.bone));
    }
    return { gap, alone, turn: turned, endOff, rows, s };
  };
  // The block's top: the highest of a few heights at which the arm is clear on its grip and
  // the jab alone takes it 3 cm or more into the block.
  let top = Number.NaN;
  for (const tried of [1.1, 1.05, 1, 0.95, 0.9, 0.85, 0.8]) {
    const off = jabbed(block(tried, false));
    // (a gap that is not a number: the arm is nowhere over the block)
    if (!(off.alone < 0.03) && off.gap < -0.03) {
      top = tried;
      break;
    }
  }

  it('the arm that would go through the block stays out of it on every frame, and the hand still ends ON its grip', () => {
    expect(Number.isFinite(top)).toBe(true);
    const off = jabbed(block(top, false));
    const on = jabbed(block(top, true));
    expect(off.gap).toBeLessThan(-0.03);
    expect(on.gap).toBeGreaterThan(-0.002);
    const plan = on.s.seated.laidPlan;
    expect(plan?.limbNeeding ?? 0).toBeGreaterThan(2);
    expect(plan?.limbGive ?? 0).toBeGreaterThan(0.02);
    expect(plan?.limbStuck).toBe(0);
    // (the trunk needed nothing)
    expect(plan?.needing).toBe(0);
    // on the take's last frame the hand is on its grip, as with no limit, and it stays there
    expect(off.endOff).toBeLessThan(0.001);
    expect(on.endOff).toBeLessThan(0.001);
    expect(on.rows[on.rows.length - 1]).toEqual(off.rows[off.rows.length - 1]);
    // no joint of the arm jumps for it (the swing about a fixed hand turned an upper arm 82 to
    // 129 degrees in one frame): under twice the jab's own fastest turn a frame
    expect(off.turn).toBeGreaterThan(5);
    expect(on.turn).toBeLessThan(2 * off.turn);
  });

  it('with the driven limb left out of the plan (`laidLimbs: false`) the arm is laid as with no limit, to the last bit', () => {
    const off = jabbed(block(top, false));
    const trunkOnly = jabbed(block(top, true, false));
    expect(trunkOnly.gap).toBe(off.gap);
    for (let i = 0; i < off.rows.length; i += 1) expect(trunkOnly.rows[i]).toEqual(off.rows[i]);
    expect(trunkOnly.s.seated.laidPlan?.limbNeeding).toBe(0);
  });

  it('a limb let go of in the middle of a move is kept out of the block on its way back (it is in no plan), with no joint jumping for it', () => {
    expect(Number.isFinite(top)).toBe(true);
    /**
     * The jab stopped on a frame, and the arm's way back.
     *
     * @param shape The block.
     * @param at The drawn frame after which the move is stopped.
     * @returns The right arm's smallest gap on the way back, the arm's largest turn of a joint in a frame the net acted in, how far the hand ends from its grip, and how many frames the net acted in.
     */
    const stopped = (
      shape: NonNullable<SeatedSpots['keepOut']>,
      at: number,
    ): { gap: number; turn: number; endOff: number; net: number } => {
      const s = stage(performed());
      const spots: SeatedSpots = { ...bike(), keepOut: shape };
      for (let i = 0; i < 90; i++) s.frame(spots);
      const grip = worldOf(s.bone('RightHand'));
      expect(s.moves.play({ move: 'jab_right' })).not.toBeNull();
      for (let i = 0; i < at; i++) s.frame();
      expect(s.moves.stop()).toBe(true);
      const arm = ['RightShoulder', 'RightArm', 'RightForeArm'];
      const was = arm.map((joint) => s.bone(joint).quaternion.clone());
      const before = s.seated.laidNet;
      let count = before;
      let gap = Infinity;
      let turn = 0;
      for (let i = 0; i < 200; i++) {
        s.frame();
        const now = s.seated.gapOf('right-arm');
        if (now < gap) gap = now;
        const acted = s.seated.laidNet > count;
        count = s.seated.laidNet;
        for (const [k, joint] of arm.entries()) {
          if (acted) turn = Math.max(turn, s.bone(joint).quaternion.angleTo(was[k]) / DEG);
          was[k].copy(s.bone(joint).quaternion);
        }
      }
      return {
        gap,
        turn,
        endOff: worldOf(s.bone('RightHand')).distanceTo(grip),
        net: count - before,
      };
    };
    // Stopped on each of a few frames round the strike, with the limit on: the arm, laid
    // round the block by the plan, is let go and goes back to its grip by the layers' own
    // blend, which knows no block (it went 5 to 15 cm into it when stopped on frames 14 to 30).
    const jab = jabbed(block(top, false));
    let acted = 0;
    for (const at of [10, 14, 18, 22, 26, 30]) {
      const back = stopped(block(top, true), at);
      const what = `stopped after ${String(at)} frames`;
      expect(back.gap, what).toBeGreaterThan(-0.002);
      // (on the frames the net moves the arm no joint of it turns faster than one and a half times the jab's own fastest)
      expect(back.turn, what).toBeLessThan(1.5 * jab.turn);
      expect(back.endOff, what).toBeLessThan(0.001);
      acted += back.net;
    }
    // (it is the net for a limb on its way back that kept it out)
    expect(acted).toBeGreaterThan(10);
  });

  it('a jab that stays clear of the block is the same with the limit on and off, to the last bit', () => {
    const off = jabbed(block(0.3, false));
    const on = jabbed(block(0.3, true));
    expect(on.s.seated.laidPlan?.limbNeeding).toBe(0);
    expect(on.s.seated.laidNet).toBe(0);
    for (let i = 0; i < off.rows.length; i += 1) expect(on.rows[i]).toEqual(off.rows[i]);
  });
});

/**
 * The performed set with a kick performed from the riding posture whose performer rides
 * with his knee nearly straight (30 degrees bent), FOLDS it to 80 while he swings the thigh
 * out (frame 12), whips it to 15 on the strike (frame 24) and is back by the end. The same
 * frames four times: as they are (`whip_plain`), asking that the leg's stretch follow his
 * own bend (`whip_folds`: `stretch: 'performed'`), the same with a quarter of his fold
 * (`whip_quarter`), and with another word (`whip_other`).
 *
 * @param words Words stated in `whip_plain`'s own block as well; left out, none. (The same
 * take at the same place in the set: two takes of the same frames at two places are read at
 * frames whose last bits differ.)
 * @returns The file.
 */
const folding = (
  words: Record<string, unknown> = {},
): { takes: (MotionTakeSource & Record<string, unknown>)[] } => {
  const set = fromRiding();
  const block = {
    limb: 'left-leg',
    kind: 'strike',
    toward: 'left',
    strikeFrame: 24,
    trunk: 0,
    startsIn: 'riding',
    endsIn: 'riding',
    performedFrom: 'riding',
  };
  const ease = (x: number): number => {
    const c = Math.min(1, Math.max(0, x));
    return c * c * (3 - 2 * c);
  };
  const whip = (t: number): Pose => {
    const out = ease(t / 0.8) * (1 - ease((t - 0.8) / 0.4));
    const bent =
      t <= 0.4
        ? 30 + 50 * ease(t / 0.4)
        : t <= 0.8
          ? 80 - 65 * ease((t - 0.4) / 0.4)
          : 15 + 15 * ease((t - 0.8) / 0.4);
    return { LeftLeg: turn(Y, 50 * out).multiply(turn(X, -60)), LeftShin: turn(X, bent) };
  };
  return {
    ...set,
    takes: [
      ...set.takes,
      take('whip_plain', 1.2, { ...block, ...words }, whip),
      take('whip_folds', 1.2, { ...block, stretch: 'performed' }, whip),
      take('whip_quarter', 1.2, { ...block, stretch: 'performed', fold: 0.25 }, whip),
      take('whip_other', 1.2, { ...block, stretch: 'as-stored' }, whip),
    ],
  };
};

describe("a take that asks for it has its limb fold and open as the performer's does (`stretch: 'performed'`)", () => {
  /**
   * How far a left leg is bent at the knee: 0 out straight.
   *
   * @param at Where a joint is.
   * @returns Degrees.
   */
  const bendOfLeg = (at: (name: string) => Vector3): number => {
    const knee = at('LeftShin');
    return knee.clone().sub(at('LeftLeg')).angleTo(at('LeftFoot').sub(knee)) / DEG;
  };

  /**
   * How far the performer's own knee is bent on a frame of the kick, on a body of his own.
   *
   * @param frame The take's frame.
   * @returns Degrees.
   */
  const hisBend = (frame: number): number => {
    const body = rig();
    const source = folding().takes.find((each) => each.name === 'whip_plain');
    if (source === undefined) throw new Error('no take whip_plain');
    for (const each of JOINTS) {
      const q = source.bones[each];
      body
        .bone(each)
        .quaternion.set(q[frame * 4], q[frame * 4 + 1], q[frame * 4 + 2], q[frame * 4 + 3]);
    }
    return bendOfLeg((name) => worldOf(body.bone(name)));
  };

  /**
   * Play one of the kicks to its end.
   *
   * @param move The take.
   * @param words Words stated in `whip_plain`'s block as well; left out, none.
   * @returns Her knee's bend as she rides; per drawn frame her knee's bend, where her foot is and every bone's turn; her foot's own spot; the drawn frame the strike was said on.
   */
  function kicked(
    move: string,
    words?: Record<string, unknown>,
  ): {
    riding: number;
    bends: number[];
    feet: Vector3[];
    rows: number[][];
    spot: Vector3;
    contact: number;
    others: number;
  } {
    const s = stage(folding(words));
    for (let i = 0; i < 10; i++) s.frame();
    const riding = bendOfLeg((name) => worldOf(s.bone(name)));
    const spot = worldOf(s.bone('LeftFoot'));
    const held = ['LeftHand', 'RightHand', 'RightFoot'].map((name) => worldOf(s.bone(name)));
    expect(s.moves.play({ move })).not.toBeNull();
    const bends: number[] = [];
    const feet: Vector3[] = [];
    const rows: number[][] = [];
    let contact = -1;
    let others = 0;
    let count = 0;
    while (s.moves.playing && count < 400) {
      s.frame();
      count += 1;
      bends.push(bendOfLeg((name) => worldOf(s.bone(name))));
      feet.push(worldOf(s.bone('LeftFoot')));
      rows.push(drawn(s.bone));
      if (contact < 0 && s.events.some((event) => event.name === 'contact')) contact = count;
      for (const [k, name] of ['LeftHand', 'RightHand', 'RightFoot'].entries())
        others = Math.max(others, worldOf(s.bone(name)).distanceTo(held[k]));
    }
    expect(count).toBe(72);
    return { riding, bends, feet, rows, spot, contact, others };
  }
  /** Her knee's bend on a frame of the take (a drawn frame is half a frame of the take). */
  const on = (bends: number[], frame: number): number => bends[frame * 2 - 1];

  it('the set states it by a word in the block, with the share of his fold if it says one; any other word, or none, leaves the source as it was', () => {
    const { moves } = parseSeatedMoveSources(folding());
    const of = (name: string): (typeof moves)[number] => {
      const found = moves.find((m) => m.take === name);
      if (found === undefined) throw new Error(`no take ${name}`);
      return found;
    };
    expect(of('whip_folds').stretch).toBe('performed');
    expect('fold' in of('whip_folds')).toBe(false);
    expect(of('whip_quarter').stretch).toBe('performed');
    expect(of('whip_quarter').fold).toBe(0.25);
    for (const name of ['whip_plain', 'whip_other', 'stomp_riding', 'jab_right']) {
      expect('stretch' in of(name), name).toBe(false);
      expect('fold' in of(name), name).toBe(false);
    }
  });

  it('she folds her knee from her own riding bend by the stated share of his fold, on the frame his is most folded', () => {
    // (his fold: from 30 degrees bent as he rides to 80, 50 degrees; she rides more bent than he does)
    const his = hisBend(12) - hisBend(0);
    expect(his).toBeGreaterThan(45);
    const half = kicked('whip_folds');
    const quarter = kicked('whip_quarter');
    expect(on(half.bends, 12) - half.riding).toBeGreaterThan(0.5 * his - 2);
    expect(on(half.bends, 12) - half.riding).toBeLessThan(0.5 * his + 2);
    expect(on(quarter.bends, 12) - quarter.riding).toBeGreaterThan(0.25 * his - 2);
    expect(on(quarter.bends, 12) - quarter.riding).toBeLessThan(0.25 * his + 2);
    // (never his angle itself: the same frames of his give her two folds, each counted from her own riding bend)
    expect(on(half.bends, 12) - on(quarter.bends, 12)).toBeGreaterThan(0.25 * his - 3);
  });

  it('she folds while he folds and opens while he opens: no opening before his fold, no folding from his fold to the strike', () => {
    const { bends } = kicked('whip_folds');
    // (the first drawn frames carry the limb off its rest by the layer's own blend)
    for (let f = 2; f <= 12; f += 1)
      expect(on(bends, f), `frame ${String(f)}`).toBeGreaterThan(on(bends, f - 1) - 1);
    for (let f = 13; f <= 24; f += 1)
      expect(on(bends, f), `frame ${String(f)}`).toBeLessThan(on(bends, f - 1) + 1);
    // half way through his whip she is half way from her fold to the strike's stretch, by HIS share
    const share = (hisBend(12) - hisBend(18)) / (hisBend(12) - hisBend(24));
    const wanted = on(bends, 12) + (on(bends, 24) - on(bends, 12)) * share;
    expect(Math.abs(on(bends, 18) - wanted)).toBeLessThan(3);
  });

  it('on the strike frame the leg is stretched, and the foot placed, as without the word; the strike is said on the same drawn frame', () => {
    const plain = kicked('whip_plain');
    const folds = kicked('whip_folds');
    expect(folds.contact).toBe(plain.contact);
    expect(Math.abs(plain.contact - 48)).toBeLessThanOrEqual(1);
    expect(Math.abs(on(folds.bends, 24) - on(plain.bends, 24))).toBeLessThan(0.5);
    expect(folds.feet[47].distanceTo(plain.feet[47])).toBeLessThan(0.002);
    // (and it is her straightest: nowhere in the take is the leg straighter than a degree past the strike's)
    expect(Math.min(...folds.bends)).toBeGreaterThan(on(folds.bends, 24) - 1);
  });

  it('the take ends on her own foot rest, and both hands and the resting foot never leave their places', () => {
    const { feet, spot, others } = kicked('whip_folds');
    expect(feet[feet.length - 1].distanceTo(spot)).toBeLessThan(0.001);
    expect(others).toBeLessThan(1e-4);
  });

  it('without the word, and with any other word, the take plays as before, to the last bit', () => {
    // (the same take at the same place in the set, its block stating another word or none)
    const plain = kicked('whip_plain');
    const other = kicked('whip_plain', { stretch: 'as-stored' });
    for (let i = 0; i < plain.rows.length; i += 1) expect(other.rows[i]).toEqual(plain.rows[i]);
    // (and the word itself does change the frames: the same take stating it is laid another way before the strike)
    const folds = kicked('whip_plain', { stretch: 'performed' });
    expect(Math.abs(on(folds.bends, 12) - on(plain.bends, 12))).toBeGreaterThan(5);
  });
});

/**
 * The folding kicks' set, with one more kick whose chest and head turn with the leg.
 *
 * @param words Words stated in the block of `whip_plain` and of `whip_turns`; left out, none.
 * @returns The file.
 */
const winding = (
  words: Record<string, unknown> = {},
): { takes: (MotionTakeSource & Record<string, unknown>)[] } => {
  const set = folding(words);
  const ease = (x: number): number => {
    const c = Math.min(1, Math.max(0, x));
    return c * c * (3 - 2 * c);
  };
  return {
    ...set,
    takes: [
      ...set.takes,
      take(
        'whip_turns',
        1.2,
        {
          limb: 'left-leg',
          kind: 'strike',
          toward: 'left',
          strikeFrame: 24,
          trunk: 1,
          startsIn: 'riding',
          endsIn: 'riding',
          performedFrom: 'riding',
          ...words,
        },
        (t) => {
          const out = ease(t / 0.8) * (1 - ease((t - 0.8) / 0.4));
          return {
            LeftLeg: turn(Y, 50 * out).multiply(turn(X, -60)),
            LeftShin: turn(X, 30 - 15 * out),
            Spine2: turn(Y, -12 * out),
            Head: turn(Y, -14 * out),
          };
        },
      ),
    ],
  };
};

describe('a take that says so plays its wind-up quicker, up to its strike (`windUp`)', () => {
  /**
   * How far a left leg is bent at the knee: 0 out straight.
   *
   * @param at Where a joint is.
   * @returns Degrees.
   */
  const bendOfLeg = (at: (name: string) => Vector3): number => {
    const knee = at('LeftShin');
    return knee.clone().sub(at('LeftLeg')).angleTo(at('LeftFoot').sub(knee)) / DEG;
  };

  /**
   * Play one of the kicks to its end.
   *
   * @param move The take.
   * @param words Words stated in the block of `whip_plain` and of `whip_turns`; left out, none.
   * @param rate The rate the play is asked at; left out, the take's own.
   * @returns Per drawn frame: where the take is in its own time, her knee's bend, where her foot is, how far her head has turned and every bone's turn; her foot's own spot; the drawn frame the strike was said on; how many frames were drawn; how far a hand or the resting foot left its place.
   */
  function wound(
    move: string,
    words?: Record<string, unknown>,
    rate?: number,
  ): {
    seconds: number[];
    bends: number[];
    feet: Vector3[];
    heads: number[];
    rows: number[][];
    spot: Vector3;
    contact: number;
    count: number;
    others: number;
  } {
    const s = stage(winding(words));
    for (let i = 0; i < 10; i++) s.frame();
    const spot = worldOf(s.bone('LeftFoot'));
    const held = ['LeftHand', 'RightHand', 'RightFoot'].map((name) => worldOf(s.bone(name)));
    const headWas = s.bone('Head').getWorldQuaternion(new Quaternion());
    expect(s.moves.play({ move, ...(rate !== undefined ? { rate } : {}) })).not.toBeNull();
    const seconds: number[] = [];
    const bends: number[] = [];
    const feet: Vector3[] = [];
    const heads: number[] = [];
    const rows: number[][] = [];
    let contact = -1;
    let others = 0;
    let count = 0;
    while (s.moves.playing && count < 400) {
      s.frame();
      count += 1;
      seconds.push(s.moves.seconds);
      bends.push(bendOfLeg((name) => worldOf(s.bone(name))));
      feet.push(worldOf(s.bone('LeftFoot')));
      heads.push(s.bone('Head').getWorldQuaternion(new Quaternion()).angleTo(headWas) / DEG);
      rows.push(drawn(s.bone));
      if (contact < 0 && s.events.some((event) => event.name === 'contact')) contact = count;
      for (const [k, name] of ['LeftHand', 'RightHand', 'RightFoot'].entries())
        others = Math.max(others, worldOf(s.bone(name)).distanceTo(held[k]));
    }
    expect(count).toBeLessThan(400);
    return { seconds, bends, feet, heads, rows, spot, contact, count, others };
  }

  it('the set states it by a number in the block beside a strike, kept within a quarter and four times; no number, 1, or anything else leaves the source as it was', () => {
    const of = (json: unknown, name: string): Readonly<Record<string, unknown>> => {
      const found = parseSeatedMoveSources(json).moves.find((m) => m.take === name);
      if (found === undefined) throw new Error(`no take ${name}`);
      return found as unknown as Record<string, unknown>;
    };
    expect(of(winding({ windUp: 1.6 }), 'whip_plain').windUp).toBe(1.6);
    expect(of(winding({ windUp: 9 }), 'whip_plain').windUp).toBe(4);
    expect(of(winding({ windUp: 0.01 }), 'whip_plain').windUp).toBe(0.25);
    for (const not of [1, 0, -2, 'quick', null, Number.NaN])
      expect('windUp' in of(winding({ windUp: not }), 'whip_plain'), String(not)).toBe(false);
    expect('windUp' in of(winding(), 'whip_plain')).toBe(false);
    // (a take beside one that states it does not carry it)
    for (const name of ['whip_folds', 'whip_quarter', 'stomp_riding', 'jab_right'])
      expect('windUp' in of(winding({ windUp: 2 }), name), name).toBe(false);
    // (nor does a take that states no strike to wind up to)
    const drift = take('drift', 1, { limb: 'left-leg', windUp: 2 }, () => ({}));
    expect('windUp' in of({ takes: [drift] }, 'drift')).toBe(false);
  });

  it("up to the strike the take's own time runs the stated times quicker, and the strike is said that much sooner after the ask", () => {
    const plain = wound('whip_plain');
    const double = wound('whip_plain', { windUp: 2 });
    const quick = wound('whip_plain', { windUp: 1.6 });
    // (the strike on frame 24 of 30 a second: 0.8 s, 48 drawn frames at the take's own rate)
    expect(Math.abs(plain.contact - 48)).toBeLessThanOrEqual(1);
    expect(Math.abs(double.contact - 24)).toBeLessThanOrEqual(1);
    expect(Math.abs(quick.contact - 30)).toBeLessThanOrEqual(1);
    for (let i = 1; i < double.contact - 1; i += 1)
      expect(double.seconds[i] - double.seconds[i - 1], `drawn frame ${String(i)}`).toBeCloseTo(
        2 * DT,
        9,
      );
    for (let i = 1; i < quick.contact - 1; i += 1)
      expect(quick.seconds[i] - quick.seconds[i - 1], `drawn frame ${String(i)}`).toBeCloseTo(
        1.6 * DT,
        9,
      );
    // (the rate a play is asked at still counts: twice as quick a wind-up at half the rate is the take's own time)
    const halved = wound('whip_plain', { windUp: 2 }, 0.5);
    expect(Math.abs(halved.contact - 48)).toBeLessThanOrEqual(1);
    // (a rate whose drawn frames do not fall on the strike: the frame that would pass it lands on it,
    // so the hit is said, and drawn, on the strike's own frame of the take)
    for (const times of [1.7, 2.3, 3.1]) {
      const run = wound('whip_plain', { windUp: times });
      expect(run.seconds[run.contact - 1], String(times)).toBeCloseTo(0.8, 6);
      expect(run.seconds[run.contact - 2], String(times)).toBeLessThan(0.8 - 1e-3);
    }
  });

  it("after the strike the rate comes back to the take's own over a tenth of a second of the take, never at once, and the way back lasts as performed", () => {
    const plain = wound('whip_plain');
    const double = wound('whip_plain', { windUp: 2 });
    const steps = double.seconds.map((t, i) => (i === 0 ? t : t - double.seconds[i - 1]));
    // (the drawn frames after the one the strike was said on; the take's last two frames end it)
    const after = steps.slice(double.contact, steps.length - 2);
    expect(after.length).toBeGreaterThan(12);
    expect(after[0]).toBeGreaterThan(1.2 * DT);
    for (let i = 1; i < after.length; i += 1)
      expect(after[i], `frame ${String(i)} after the strike`).toBeLessThanOrEqual(
        after[i - 1] + 1e-12,
      );
    // (in between: at least two drawn frames neither at the wind-up's rate nor at the take's own)
    expect(after.filter((step) => step > 1.02 * DT && step < 1.98 * DT).length).toBeGreaterThan(1);
    for (let i = double.contact; i < double.seconds.length - 2; i += 1)
      if (double.seconds[i - 1] > 0.8 + 0.1)
        expect(steps[i], `drawn frame ${String(i)}`).toBeCloseTo(DT, 9);
    // (the way back: as many drawn frames as at the take's own rate, less the few the easing saves)
    const back = double.count - double.contact;
    const own = plain.count - plain.contact;
    expect(back).toBeLessThanOrEqual(own);
    expect(back).toBeGreaterThanOrEqual(own - 3);
  });

  it('she winds up on the same path in less time, strikes as at her own time, and ends on her own foot rest with both hands and the resting foot in their places', () => {
    const plain = wound('whip_plain');
    const double = wound('whip_plain', { windUp: 2 });
    // (twice as quick: her drawn frame k is where the take's own time has her on drawn frame 2k + 1;
    // the first drawn frames carry the limb off its rest by the layer's own blend)
    for (let k = 4; k < double.contact; k += 1)
      expect(
        Math.abs(double.bends[k] - plain.bends[2 * k + 1]),
        `drawn frame ${String(k)}`,
      ).toBeLessThan(2.5);
    const hers = double.contact - 1;
    const own = plain.contact - 1;
    expect(Math.abs(double.bends[hers] - plain.bends[own])).toBeLessThan(0.5);
    // (her foot on the hit: within half a centimetre of its place at her own time; on this body the
    // two plays are 2 mm apart there, on the same frame of the take)
    expect(double.feet[hers].distanceTo(plain.feet[own])).toBeLessThan(0.005);
    expect(double.feet[double.feet.length - 1].distanceTo(double.spot)).toBeLessThan(0.001);
    expect(double.others).toBeLessThan(1e-4);
  });

  it('her chest and head keep the one clock with the leg: their turn through a quicker wind-up is the turn at her own time, sooner', () => {
    const plain = wound('whip_turns');
    const double = wound('whip_turns', { windUp: 2 });
    expect(Math.abs(double.contact - 24)).toBeLessThanOrEqual(1);
    // (there is a turn to keep step with)
    expect(plain.heads[plain.contact - 1]).toBeGreaterThan(3);
    for (let k = 4; k < double.contact; k += 1)
      expect(
        Math.abs(double.heads[k] - plain.heads[2 * k + 1]),
        `drawn frame ${String(k)}`,
      ).toBeLessThan(1.5);
  });

  it("with the leg folding as the performer's does, her fold is as deep, in less time", () => {
    const own = wound('whip_plain', { stretch: 'performed' });
    const double = wound('whip_plain', { stretch: 'performed', windUp: 2 });
    const deepest = (run: { bends: number[]; contact: number }): number =>
      Math.max(...run.bends.slice(0, run.contact));
    expect(Math.abs(deepest(double) - deepest(own))).toBeLessThan(2);
    // (her knee is most folded on the same frame of the take: half as many drawn frames after the ask)
    const hers = double.bends.indexOf(deepest(double)) + 1;
    const atOwn = own.bends.indexOf(deepest(own)) + 1;
    expect(Math.abs(2 * hers - atOwn)).toBeLessThanOrEqual(2);
  });

  it('without the number, with 1, or with anything that is not a number above 0, the take plays as before, to the last bit; so does a take beside one that states it', () => {
    // (the same take at the same place in the set)
    const plain = wound('whip_plain');
    for (const not of [1, 0, -2, 'quick']) {
      const other = wound('whip_plain', { windUp: not });
      expect(other.rows.length, String(not)).toBe(plain.rows.length);
      for (let i = 0; i < plain.rows.length; i += 1) expect(other.rows[i]).toEqual(plain.rows[i]);
    }
    const folds = wound('whip_folds');
    const beside = wound('whip_folds', { windUp: 2 });
    expect(beside.rows.length).toBe(folds.rows.length);
    for (let i = 0; i < folds.rows.length; i += 1) expect(beside.rows[i]).toEqual(folds.rows[i]);
    // (and the number itself does change the play: fewer drawn frames from the ask to the end)
    expect(wound('whip_plain', { windUp: 2 }).rows.length).toBeLessThan(plain.rows.length - 12);
  });
});

/**
 * The winding kicks' set, with one more kick whose spine leans far enough that a holding hand
 * could not reach, while the neck and the head turn too.
 *
 * @param words Words stated in the block of `whip_plain`, `whip_turns` and `whip_leans`; left out, none.
 * @returns The file.
 */
const carrying = (
  words: Record<string, unknown> = {},
): { takes: (MotionTakeSource & Record<string, unknown>)[] } => {
  const set = winding(words);
  const ease = (x: number): number => {
    const c = Math.min(1, Math.max(0, x));
    return c * c * (3 - 2 * c);
  };
  return {
    ...set,
    takes: [
      ...set.takes,
      take(
        'whip_leans',
        1.2,
        {
          limb: 'left-leg',
          kind: 'strike',
          toward: 'left',
          strikeFrame: 24,
          trunk: 1,
          startsIn: 'riding',
          endsIn: 'riding',
          performedFrom: 'riding',
          ...words,
        },
        (t) => {
          const out = ease(t / 0.8) * (1 - ease((t - 0.8) / 0.4));
          return {
            LeftLeg: turn(Y, 50 * out).multiply(turn(X, -60)),
            LeftShin: turn(X, 30 - 15 * out),
            Spine1: turn(Z, -25 * out),
            Spine2: turn(Z, -25 * out),
            Neck1: turn(Z, 12 * out),
            Head: turn(Y, -30 * out),
          };
        },
      ),
    ],
  };
};

/**
 * Play one of the carrying set's kicks to its end.
 *
 * @param move The take.
 * @param words Words stated in the kicks' blocks; left out, none.
 * @returns Per drawn frame: the share of the trunk's turn the holding hands' guard kept, the head's and the first neck bone's own turn from riding (degrees), the chest's and the head's turn in the world, where the head and the kicking foot are, every bone's turn; the drawn frame the strike was said on; how far a hand or the resting foot left its place.
 */
function carried(
  move: string,
  words?: Record<string, unknown>,
): {
  kept: number[];
  heads: number[];
  necks: number[];
  chestQ: Quaternion[];
  headQ: Quaternion[];
  headAt: Vector3[];
  feet: Vector3[];
  rows: number[][];
  contact: number;
  others: number;
} {
  const s = stage(carrying(words));
  for (let i = 0; i < 10; i++) s.frame();
  const held = ['LeftHand', 'RightHand', 'RightFoot'].map((name) => worldOf(s.bone(name)));
  const headWas = s.bone('Head').quaternion.clone();
  const neckWas = s.bone('Neck1').quaternion.clone();
  expect(s.moves.play({ move })).not.toBeNull();
  const out = {
    kept: [] as number[],
    heads: [] as number[],
    necks: [] as number[],
    chestQ: [] as Quaternion[],
    headQ: [] as Quaternion[],
    headAt: [] as Vector3[],
    feet: [] as Vector3[],
    rows: [] as number[][],
    contact: -1,
    others: 0,
  };
  let count = 0;
  while (s.moves.playing && count < 400) {
    s.frame();
    count += 1;
    out.kept.push(s.seated.laidKept);
    out.heads.push(s.bone('Head').quaternion.angleTo(headWas) / DEG);
    out.necks.push(s.bone('Neck1').quaternion.angleTo(neckWas) / DEG);
    out.chestQ.push(s.bone('Chest').getWorldQuaternion(new Quaternion()));
    out.headQ.push(s.bone('Head').getWorldQuaternion(new Quaternion()));
    out.headAt.push(worldOf(s.bone('Head')));
    out.feet.push(worldOf(s.bone('LeftFoot')));
    out.rows.push(drawn(s.bone));
    if (out.contact < 0 && s.events.some((event) => event.name === 'contact')) out.contact = count;
    for (const [k, name] of ['LeftHand', 'RightHand', 'RightFoot'].entries())
      out.others = Math.max(out.others, worldOf(s.bone(name)).distanceTo(held[k]));
  }
  expect(count).toBeLessThan(400);
  return out;
}

const sourceOf = (json: unknown, name: string): Readonly<Record<string, unknown>> => {
  const found = parseSeatedMoveSources(json).moves.find((m) => m.take === name);
  if (found === undefined) throw new Error(`no take ${name}`);
  return found as unknown as Record<string, unknown>;
};

describe('a take that says so has its neck and head keep their turn where the holding hands hold the spine back (`headKeeps`)', () => {
  it('the set states it by a share in the block, kept above 0 up to 1; no share, 0, or anything else leaves the source as it was', () => {
    expect(sourceOf(carrying({ headKeeps: 1 }), 'whip_leans').headKeeps).toBe(1);
    expect(sourceOf(carrying({ headKeeps: 0.5 }), 'whip_leans').headKeeps).toBe(0.5);
    expect(sourceOf(carrying({ headKeeps: 3 }), 'whip_leans').headKeeps).toBe(1);
    for (const not of [0, -1, 'whole', null, Number.NaN, true])
      expect('headKeeps' in sourceOf(carrying({ headKeeps: not }), 'whip_leans'), String(not)).toBe(
        false,
      );
    expect('headKeeps' in sourceOf(carrying(), 'whip_leans')).toBe(false);
    // (a take beside one that states it does not carry it)
    for (const name of ['whip_folds', 'whip_quarter', 'stomp_riding', 'jab_right'])
      expect('headKeeps' in sourceOf(carrying({ headKeeps: 1 }), name), name).toBe(false);
  });

  it('where the hands hold the spine back, the head and the neck turn as the take asks; without the share they are held back with it', () => {
    const plain = carried('whip_leans');
    const whole = carried('whip_leans', { headKeeps: 1 });
    // (the lean is one the hands hold back: the guard keeps under two thirds of it at its least)
    const least = plain.kept.indexOf(Math.min(...plain.kept));
    expect(plain.kept[least]).toBeLessThan(0.67);
    // (there, without the share: the head and the neck get the spine's share of their own turn)
    expect(plain.heads[least]).toBeLessThan(whole.heads[least] * 0.7);
    expect(plain.necks[least]).toBeLessThan(whole.necks[least] * 0.7);
    // (with it: what the take asks, whatever the guard keeps: the take turns her head by up to 30
    // degrees and her first neck bone by up to 12, by the kick's own curve)
    const most = Math.max(...whole.heads);
    expect(most).toBeGreaterThan(28);
    expect(most).toBeLessThan(30.5);
    expect(Math.max(...whole.necks)).toBeGreaterThan(11);
    expect(Math.max(...whole.necks)).toBeLessThan(12.5);
    expect(Math.max(...plain.heads)).toBeLessThan(most - 3);
    // (the head's turn has no step where the guard comes in: never more than 2.5 degrees a drawn frame)
    for (let i = 1; i < whole.heads.length; i += 1)
      expect(
        Math.abs(whole.heads[i] - whole.heads[i - 1]),
        `drawn frame ${String(i)}`,
      ).toBeLessThan(2.5);
  });

  it('the spine is held back exactly as without the share, and both hands and the resting foot stay in their places', () => {
    const plain = carried('whip_leans');
    const whole = carried('whip_leans', { headKeeps: 1 });
    expect(whole.rows.length).toBe(plain.rows.length);
    const names = [...JOINTS];
    const head = ['Neck1', 'Neck2', 'Head'].map((name) => names.indexOf(name));
    for (let i = 0; i < plain.rows.length; i += 1) {
      expect(whole.kept[i], `drawn frame ${String(i)}`).toBeCloseTo(plain.kept[i], 9);
      for (let j = 0; j < names.length; j += 1) {
        if (head.includes(j)) continue;
        for (let c = 0; c < 4; c += 1)
          expect(whole.rows[i][j * 4 + c], `${names[j]} on drawn frame ${String(i)}`).toBeCloseTo(
            plain.rows[i][j * 4 + c],
            9,
          );
      }
    }
    expect(whole.others).toBeLessThan(1e-4);
    expect(plain.others).toBeLessThan(1e-4);
  });

  it('half the share gives the head half of what was taken back', () => {
    const plain = carried('whip_leans');
    const whole = carried('whip_leans', { headKeeps: 1 });
    const half = carried('whip_leans', { headKeeps: 0.5 });
    const least = plain.kept.indexOf(Math.min(...plain.kept));
    expect(half.heads[least]).toBeGreaterThan(plain.heads[least] + 1);
    expect(half.heads[least]).toBeLessThan(whole.heads[least] - 1);
    expect(
      Math.abs(half.heads[least] - (plain.heads[least] + whole.heads[least]) / 2),
    ).toBeLessThan(0.5);
  });

  it('without the share, with 0, or with anything that is not a share above 0, the take plays as before, to the last bit; so does a take beside one that states it', () => {
    const plain = carried('whip_leans');
    for (const not of [0, -1, 'whole']) {
      const other = carried('whip_leans', { headKeeps: not });
      expect(other.rows.length, String(not)).toBe(plain.rows.length);
      for (let i = 0; i < plain.rows.length; i += 1) expect(other.rows[i]).toEqual(plain.rows[i]);
    }
    const folds = carried('whip_folds');
    const beside = carried('whip_folds', { headKeeps: 1 });
    expect(beside.rows.length).toBe(folds.rows.length);
    for (let i = 0; i < folds.rows.length; i += 1) expect(beside.rows[i]).toEqual(folds.rows[i]);
  });
});

describe('a take that says so rocks at its hit: a made rock of the spine, not a performed one (`recoil`)', () => {
  /**
   * What a rock adds to a play, drawn frame by drawn frame from the one the strike is said on.
   *
   * @param with_ The play with the rock.
   * @param without The same play without it.
   * @returns How far the chest and the head are turned from the play without (degrees), and how far the head is moved along the way the foot came in (metres; minus: away from it).
   */
  const added = (
    with_: ReturnType<typeof carried>,
    without: ReturnType<typeof carried>,
  ): { chest: number[]; head: number[]; along: number[] } => {
    const hit = without.contact - 1;
    const way = without.feet[hit - 1].clone().sub(without.feet[hit - 2]);
    way.y = 0;
    way.normalize();
    const out = { chest: [] as number[], head: [] as number[], along: [] as number[] };
    for (let i = hit; i < Math.min(with_.rows.length, without.rows.length); i += 1) {
      out.chest.push(with_.chestQ[i].angleTo(without.chestQ[i]) / DEG);
      out.head.push(with_.headQ[i].angleTo(without.headQ[i]) / DEG);
      out.along.push(with_.headAt[i].clone().sub(without.headAt[i]).dot(way));
    }
    return out;
  };

  it('the set states it in degrees in the block beside a strike, kept above 0 up to twelve; no number, 0, or anything else leaves the source as it was', () => {
    expect(sourceOf(carrying({ recoil: 4 }), 'whip_turns').recoil).toBe(4);
    expect(sourceOf(carrying({ recoil: 40 }), 'whip_turns').recoil).toBe(12);
    for (const not of [0, -2, 'big', null, Number.NaN, true])
      expect('recoil' in sourceOf(carrying({ recoil: not }), 'whip_turns'), String(not)).toBe(
        false,
      );
    expect('recoil' in sourceOf(carrying(), 'whip_turns')).toBe(false);
    for (const name of ['whip_folds', 'whip_quarter', 'stomp_riding', 'jab_right'])
      expect('recoil' in sourceOf(carrying({ recoil: 4 }), name), name).toBe(false);
    // (nor does a take that states no strike to rock at)
    const drift = take('drift', 1, { limb: 'left-leg', recoil: 4 }, () => ({}));
    expect('recoil' in sourceOf({ takes: [drift] }, 'drift')).toBe(false);
  });

  it('up to and on the drawn frame of the hit the take is drawn as without it; the strike is said on the same frame', () => {
    const plain = carried('whip_turns');
    const rocks = carried('whip_turns', { recoil: 4 });
    expect(rocks.contact).toBe(plain.contact);
    for (let i = 0; i < plain.contact; i += 1)
      expect(rocks.rows[i], `drawn frame ${String(i)}`).toEqual(plain.rows[i]);
  });

  it('from the hit the chest tips away from the way the foot came in, by the stated degrees at its most 0.07 s after, swings past once, a little, and is still again 0.35 s after', () => {
    const plain = carried('whip_turns');
    const rocks = carried('whip_turns', { recoil: 4 });
    const by = added(rocks, plain);
    expect(by.chest[0]).toBe(0);
    const most = Math.max(...by.chest);
    expect(most).toBeGreaterThan(3.6);
    expect(most).toBeLessThan(4.05);
    expect(Math.abs(by.chest.indexOf(most) - 4)).toBeLessThanOrEqual(1);
    // (away: against the way the foot came in, a few centimetres at the head)
    expect(by.along[5]).toBeLessThan(-0.01);
    // (one swing past, small: toward the foot's way, under a quarter of the rock)
    const past = Math.max(...by.along.slice(6, 21));
    expect(past).toBeGreaterThan(0.0005);
    expect(past).toBeLessThan(-0.25 * Math.min(...by.along));
    let turns = 0;
    for (let k = 2; k < 21; k += 1)
      if (Math.abs(by.along[k]) > 1e-5 && Math.abs(by.along[k - 1]) > 1e-5)
        if (Math.sign(by.along[k]) !== Math.sign(by.along[k - 1])) turns += 1;
    expect(turns).toBe(1);
    // (still again: 0.35 s and the head's 0.03 s after the hit, 23 drawn frames, nothing is left of it)
    expect(by.chest[21]).toBeLessThan(0.02);
    for (let i = plain.contact - 1 + 23; i < plain.rows.length; i += 1)
      expect(rocks.rows[i], `drawn frame ${String(i)}`).toEqual(plain.rows[i]);
    // (twice the degrees: twice the rock)
    const double = added(carried('whip_turns', { recoil: 8 }), plain);
    expect(Math.max(...double.chest)).toBeGreaterThan(7.2);
    expect(Math.max(...double.chest)).toBeLessThan(8.1);
  });

  it('the head is a beat behind the chest: still in the world on the first drawn frame of the rock', () => {
    const plain = carried('whip_turns');
    const by = added(carried('whip_turns', { recoil: 4 }), plain);
    expect(by.chest[1]).toBeGreaterThan(1);
    // (what is left is not the rock's: the chest tipping toward a holding hand lets the guard
    // keep the last hundredth of the take's own turn it took back without it)
    expect(by.head[1]).toBeLessThan(0.2 * by.chest[1]);
    expect(by.head[3]).toBeGreaterThan(0.5);
    expect(by.head[3]).toBeLessThan(by.chest[3]);
    expect(Math.max(...by.head)).toBeLessThan(4.05);
    expect(Math.max(...by.head)).toBeGreaterThan(3.6);
  });

  it('both hands and the resting foot never leave their places, and the kicking foot is on its place on the hit as without it', () => {
    const plain = carried('whip_turns');
    const rocks = carried('whip_turns', { recoil: 4 });
    expect(rocks.others).toBeLessThan(1e-4);
    expect(rocks.feet[rocks.contact - 1].distanceTo(plain.feet[plain.contact - 1])).toBe(0);
  });

  it('it runs in real seconds: after a wind-up played twice as quick the rock is the same size at the same times after the hit', () => {
    const own = added(carried('whip_turns', { recoil: 4 }), carried('whip_turns'));
    const quick = added(
      carried('whip_turns', { recoil: 4, windUp: 2 }),
      carried('whip_turns', { windUp: 2 }),
    );
    for (let k = 0; k < 21; k += 1)
      expect(
        Math.abs(quick.chest[k] - own.chest[k]),
        `drawn frame ${String(k)} after the hit`,
      ).toBeLessThan(0.2);
  });

  it('without the number, with 0, or with anything that is not a number above 0, the take plays as before, to the last bit; so does a take beside one that states it', () => {
    const plain = carried('whip_turns');
    for (const not of [0, -2, 'big']) {
      const other = carried('whip_turns', { recoil: not });
      expect(other.rows.length, String(not)).toBe(plain.rows.length);
      for (let i = 0; i < plain.rows.length; i += 1) expect(other.rows[i]).toEqual(plain.rows[i]);
    }
    const folds = carried('whip_folds');
    const beside = carried('whip_folds', { recoil: 4 });
    expect(beside.rows.length).toBe(folds.rows.length);
    for (let i = 0; i < folds.rows.length; i += 1) expect(beside.rows[i]).toEqual(folds.rows[i]);
    // (and the number itself does change the play after the hit)
    const rocks = carried('whip_turns', { recoil: 4 });
    expect(rocks.rows[plain.contact + 2]).not.toEqual(plain.rows[plain.contact + 2]);
  });
});
