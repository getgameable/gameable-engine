import { Bone, Group, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  createSeatedPose,
  SEATED,
  type SeatedPose,
  type SeatedSpot,
  type SeatedSpots,
} from './seated';
import {
  mirrorSeatedReference,
  mixSeatedPoses,
  mixSeatedReferences,
  SEATED_POSES,
  SEATED_REFERENCE_FIRST,
  type SeatedPoses,
} from './seatedPoses';
import { SEATED_REFERENCE_PLACES, type SeatedReference } from './seatedReference';

const DEG = Math.PI / 180;
const MM = 0.001;
/** The head joint over the ankles of the body below, metres. */
const STATURE = 1.5;

/**
 * A small SOMA-shaped body at rest, standing on the rig's origin and facing +z (the same
 * body the seated pose's own tests sit).
 *
 * @returns The rig root, its bones by name, and every bone in a fixed order.
 */
function rig(): { root: Group; bone: (name: string) => Bone; all: Bone[] } {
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
    const pinky = add(`${side}HandPinky1`, hand, 0, -0.08, -0.03);
    add(`${side}HandPinky2`, pinky, 0, -0.03, 0);
    const m2 = add(`${side}HandMiddle2`, middle, 0, -0.04, 0);
    const m3 = add(`${side}HandMiddle3`, m2, 0, -0.025, 0);
    add(`${side}HandMiddleEnd`, m3, 0, -0.02, 0);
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
    all: [...bones.values()],
  };
}

/**
 * A motorbike's five spots: the seat 0.8 m up, the grips half a metre ahead of it, the rests
 * under it; the whole thing leaned about its own forward through the ground.
 *
 * @param leanDeg How far it leans to its left, degrees.
 * @returns The spots, and the machine's own turn.
 */
function bike(leanDeg: number): SeatedSpots & { turn: Quaternion } {
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -leanDeg * DEG);
  const at = (x: number, y: number, z: number): SeatedSpot => ({
    position: new Vector3(x, y, z).applyQuaternion(turn),
    quaternion: new Quaternion().copy(turn),
  });
  return {
    turn,
    seat: at(0, 0.8, 0),
    hands: [at(0.3, 0.82, 0.5), at(-0.3, 0.82, 0.5)],
    feet: [at(0.25, 0.35, -0.05), at(-0.25, 0.35, -0.05)],
  };
}

const worldOf = (bone: Object3D): Vector3 => bone.getWorldPosition(new Vector3());

/**
 * Every number the pose leaves on the bones: each bone's turn, and the hips' place.
 *
 * @param body The body.
 * @param body.all Its bones, in a fixed order.
 * @param body.bone A bone by name.
 * @returns The numbers.
 */
const numbersOf = (body: { all: Bone[]; bone: (name: string) => Bone }): Float64Array => {
  const out = new Float64Array(body.all.length * 4 + 3);
  body.all.forEach((b, k) => {
    out[k * 4] = b.quaternion.x;
    out[k * 4 + 1] = b.quaternion.y;
    out[k * 4 + 2] = b.quaternion.z;
    out[k * 4 + 3] = b.quaternion.w;
  });
  body.bone('Hips').position.toArray(out, body.all.length * 4);
  return out;
};

/**
 * The middle of the two hip joints, world.
 *
 * @param body The body.
 * @param body.bone A bone by name.
 * @returns The place.
 */
const hipsOf = (body: { bone: (name: string) => Bone }): Vector3 =>
  worldOf(body.bone('LeftLeg'))
    .add(worldOf(body.bone('RightLeg')))
    .multiplyScalar(0.5);

/**
 * Sit a fresh body for a second on spots that do not move.
 *
 * @param spots The spots, with whatever the test adds.
 * @param scale The body's size.
 * @returns The body and its pose.
 */
function sat(spots: SeatedSpots, scale = 1): ReturnType<typeof rig> & { seated: SeatedPose } {
  const body = rig();
  body.root.scale.setScalar(scale);
  body.root.updateMatrixWorld(true);
  const seated = createSeatedPose({ root: body.root }) as SeatedPose;
  for (let frame = 0; frame < 60; frame += 1) {
    seated.restore();
    seated.apply(spots, 1 / 60);
  }
  return { ...body, seated };
}

/** A straight pose and a left turn's pose: the two differ in the hips, the head and the rest. */
const STRAIGHT: SeatedReference = {
  hipsBack: 4,
  backRound: 8,
  elbowLeft: -20,
  elbowRight: -20,
  headNod: 4,
  kneeLeft: [0.2, -0.1, 0.35],
  kneeRight: [-0.2, -0.1, 0.35],
};
const LEFT: SeatedReference = {
  hipsSide: 5,
  hipsBack: 1,
  hipsTurn: 6,
  chestTurn: 8,
  chestTilt: 5,
  backRound: 10,
  elbowLeft: -35,
  headTurn: 14,
  headTilt: -8,
  footLeft: 15,
  heelLeft: 20,
  ballLeft: 100,
  kneeLeft: [0.34, -0.12, 0.3],
  kneeRight: [-0.2, -0.1, 0.35],
};

describe('a seated pose whose hips are not on the one seat spot', () => {
  it('sets the hips back, to a side and down by hundredths of the rider own height, in the seat own frame, and the same share at any size', () => {
    for (const leanDeg of [0, 25]) {
      for (const scale of [1, 1.25]) {
        const spots = bike(leanDeg);
        const plain = sat(spots, scale);
        const moved = sat({ ...spots, pose: { hipsBack: 4, hipsSide: 3, hipsDown: 1 } }, scale);
        const by = hipsOf(moved).sub(hipsOf(plain)).applyQuaternion(spots.turn.clone().invert());
        const unit = (STATURE * scale) / 100;
        expect(by.z / unit).toBeCloseTo(-4, 3);
        expect(by.x / unit).toBeCloseTo(3, 3);
        expect(by.y / unit).toBeCloseTo(-1, 3);
        // the hands and the feet are still on their spots
        for (const miss of moved.seated.miss) expect(miss).toBeLessThan(0.1 * MM);
        // and the back leans further to reach the grips from further back
        expect(moved.seated.lean).toBeGreaterThan(plain.seated.lean + 1 * DEG);
      }
    }
  });

  it('takes the hips back toward the seat spot, never a hand off its grip, when the grips cannot be reached from where the pose puts them', () => {
    const spots = bike(0);
    const plain = sat(spots);
    const far = sat({ ...spots, pose: { hipsBack: 45 } });
    expect(far.seated.kept).toBeLessThan(1);
    expect(far.seated.kept).toBeGreaterThan(0);
    const back = hipsOf(plain).z - hipsOf(far).z;
    expect(back).toBeGreaterThan(0.02);
    expect(back).toBeLessThan(0.45 * STATURE - 0.02);
    for (let k = 0; k < 2; k += 1)
      expect(far.seated.miss[k]).toBeLessThanOrEqual(plain.seated.miss[k] + 0.1 * MM);
  });

  it('states which amounts are places', () => {
    expect([...SEATED_REFERENCE_PLACES]).toEqual([
      'hipsBack',
      'hipsSide',
      'hipsDown',
      'ballLeft',
      'ballRight',
      'ankleLeft',
      'ankleRight',
      'armsStraight',
    ]);
  });
});

describe('a seated foot on its ball', () => {
  it('stands the ball of the foot over the rest, and raises the heel about it', () => {
    const spots = bike(0);
    const rest = (spots.feet[0] as SeatedSpot).position;
    const flat = sat(spots);
    const onBall = sat({ ...spots, pose: { ballLeft: 100 } });
    const heelUp = sat({ ...spots, pose: { ballLeft: 100, heelLeft: 30 } });
    // as the pose has it, the rest lies six tenths of the way from under the ankle to the ball
    const toBall = 0.13;
    expect(worldOf(flat.bone('LeftToeBase')).z - rest.z).toBeCloseTo(
      toBall * (1 - SEATED.soleAlong),
      3,
    );
    // on its ball: the ball joint over the rest, the foot still level
    expect(worldOf(onBall.bone('LeftToeBase')).z - rest.z).toBeCloseTo(0, 3);
    expect(worldOf(onBall.bone('LeftFoot')).y).toBeCloseTo(worldOf(flat.bone('LeftFoot')).y, 4);
    // heel up: the ankle rises and comes forward over the ball, which stays where it was
    const ball = worldOf(heelUp.bone('LeftToeBase'));
    const ballBefore = worldOf(onBall.bone('LeftToeBase'));
    expect(ball.distanceTo(ballBefore)).toBeLessThan(0.02);
    expect(worldOf(heelUp.bone('LeftFoot')).y).toBeGreaterThan(
      worldOf(onBall.bone('LeftFoot')).y + 0.04,
    );
    // the other foot is as it was, and every foot on its spot
    expect(
      worldOf(heelUp.bone('RightFoot')).distanceTo(worldOf(flat.bone('RightFoot'))),
    ).toBeLessThan(0.1 * MM);
    for (const miss of heelUp.seated.miss) expect(miss).toBeLessThan(0.1 * MM);
  });
});

describe("a seated pose's own knee spots", () => {
  it('rests each knee where the pose says, in the seat frame, in place of the seat own knee spot', () => {
    const spots = bike(20);
    const seat = spots.seat;
    const spot = (x: number, y: number, z: number): SeatedSpot => ({
      position: new Vector3(x, y, z).applyQuaternion(spots.turn).add(seat.position),
      quaternion: spots.turn.clone(),
    });
    const fromSeat = sat({ ...spots, knees: [spot(0.2, -0.1, 0.35), spot(-0.2, -0.1, 0.35)] });
    const fromPose = sat({
      ...spots,
      pose: { kneeLeft: [0.2, -0.1, 0.35], kneeRight: [-0.2, -0.1, 0.35] },
    });
    // the same knee spots, said by the seat or by the pose: the same pose
    const a = numbersOf(fromSeat);
    const b = numbersOf(fromPose);
    for (let k = 0; k < a.length; k += 1) expect(Math.abs(a[k] - b[k])).toBeLessThan(1e-9);
    expect(Number.isFinite(fromPose.seated.kneeMiss[0])).toBe(true);
    // the pose's own wins over the seat's, knee by knee
    const both = sat({
      ...spots,
      knees: [spot(0.2, -0.1, 0.35), spot(-0.2, -0.1, 0.35)],
      pose: { kneeLeft: [0.4, -0.2, 0.25] },
    });
    expect(
      worldOf(both.bone('LeftShin')).distanceTo(worldOf(fromSeat.bone('LeftShin'))),
    ).toBeGreaterThan(0.05);
    expect(
      worldOf(both.bone('RightShin')).distanceTo(worldOf(fromSeat.bone('RightShin'))),
    ).toBeLessThan(0.1 * MM);
    // an opened knee stands further out than one on the machine's side
    const out = (body: { bone: (name: string) => Bone }): number =>
      worldOf(body.bone('LeftShin')).sub(seat.position).applyQuaternion(spots.turn.clone().invert())
        .x;
    expect(out(both)).toBeGreaterThan(out(fromSeat) + 0.05);
  });
});

describe('several poses of one rider, mixed by the lean of the machine', () => {
  const poses: SeatedPoses = {
    straight: STRAIGHT,
    left: LEFT,
    right: mirrorSeatedReference(LEFT),
    leanFull: 30,
  };

  /**
   * The largest difference between two bodies' numbers.
   *
   * @param a One body.
   * @param b The other.
   * @returns The difference.
   */
  const apart = (a: ReturnType<typeof rig>, b: ReturnType<typeof rig>): number => {
    const x = numbersOf(a);
    const y = numbersOf(b);
    let most = 0;
    for (let k = 0; k < x.length; k += 1) most = Math.max(most, Math.abs(x[k] - y[k]));
    return most;
  };

  it('is the straight pose on an upright machine and the turn pose at the full lean and past it, each side its own', () => {
    expect(apart(sat({ ...bike(0), poses }), sat({ ...bike(0), pose: STRAIGHT }))).toBeLessThan(
      1e-9,
    );
    expect(apart(sat({ ...bike(30), poses }), sat({ ...bike(30), pose: LEFT }))).toBeLessThan(1e-9);
    expect(apart(sat({ ...bike(48), poses }), sat({ ...bike(48), pose: LEFT }))).toBeLessThan(1e-9);
    expect(
      apart(sat({ ...bike(-30), poses }), sat({ ...bike(-30), pose: mirrorSeatedReference(LEFT) })),
    ).toBeLessThan(1e-9);
    // a side with no pose of its own keeps the straight one
    const oneSided: SeatedPoses = { straight: STRAIGHT, left: LEFT, leanFull: 30 };
    expect(
      apart(sat({ ...bike(-30), poses: oneSided }), sat({ ...bike(-30), pose: STRAIGHT })),
    ).toBeLessThan(1e-9);
    // and it is used in place of `pose`
    expect(
      apart(sat({ ...bike(0), poses, pose: LEFT }), sat({ ...bike(0), pose: STRAIGHT })),
    ).toBeLessThan(1e-9);
  });

  it('brings the hips and the head into the turn before the rest of the body', () => {
    // at six tenths of the full lean the hips are where the turn's pose has them ...
    const lean = 30 * SEATED_POSES.firstShare;
    const part = sat({ ...bike(lean), poses });
    const full = sat({ ...bike(lean), pose: LEFT });
    const straight = sat({ ...bike(lean), pose: STRAIGHT });
    const turn = bike(lean).turn.clone().invert();
    const side = (body: { bone: (name: string) => Bone }): number =>
      hipsOf(body).applyQuaternion(turn).x;
    expect(side(part)).toBeCloseTo(side(full), 4);
    expect(side(full) - side(straight)).toBeCloseTo((5 * STATURE) / 100, 3);
    // ... while the foot has turned only part of the way (0.6 of the lean is 0.648 of the way)
    const toes = (body: { bone: (name: string) => Bone }): number => {
      const way = worldOf(body.bone('LeftToeBase'))
        .sub(worldOf(body.bone('LeftFoot')))
        .applyQuaternion(turn);
      return Math.atan2(way.x, way.z) / DEG;
    };
    const share = (toes(part) - toes(straight)) / (toes(full) - toes(straight));
    expect(share).toBeGreaterThan(0.5);
    expect(share).toBeLessThan(0.8);
    // every hand and foot on its spot all the way through a lean
    for (let deg = -45; deg <= 45; deg += 5)
      for (const miss of sat({ ...bike(deg), poses }).seated.miss)
        expect(miss).toBeLessThan(0.1 * MM);
  });

  it('with the feel: the hips go first into a turn, pass the middle a little on the way out and settle; the hands and feet stay on', () => {
    const body = rig();
    const seated = createSeatedPose({ root: body.root }) as SeatedPose;
    /**
     * The machine's lean at a time: upright, into a left turn in 0.9 s, held, out in 0.8 s.
     *
     * @param t Seconds.
     * @returns Degrees to its left.
     */
    const leanAt = (t: number): number => {
      const ramp = (from: number, to: number): number => {
        const x = Math.min(1, Math.max(0, (t - from) / (to - from)));
        return x * x * (3 - 2 * x);
      };
      return 30 * (ramp(1, 1.9) - ramp(4, 4.8));
    };
    const sides: number[] = [];
    const toes: number[] = [];
    let worst = 0;
    for (let frame = 0; frame < 420; frame += 1) {
      const spots = bike(leanAt(frame / 60));
      seated.restore();
      seated.apply({ ...spots, poses, feel: {} }, 1 / 60);
      const turn = spots.turn.clone().invert();
      sides.push(hipsOf(body).applyQuaternion(turn).x);
      const way = worldOf(body.bone('LeftToeBase'))
        .sub(worldOf(body.bone('LeftFoot')))
        .applyQuaternion(turn);
      toes.push(Math.atan2(way.x, way.z) / DEG);
      for (const miss of seated.miss) worst = Math.max(worst, miss);
    }
    expect(worst).toBeLessThan(0.1 * MM);
    const full = (5 * STATURE) / 100;
    const reached = (values: number[], level: number): number =>
      values.findIndex((x) => x >= level);
    // the hips are half way into the turn's place before the foot is half way round
    const hipsHalf = reached(sides, full / 2);
    const toesHalf = reached(toes, (toes[0] + Math.max(...toes)) / 2);
    expect(hipsHalf).toBeGreaterThan(60);
    expect(hipsHalf).toBeLessThan(toesHalf);
    // and before the machine itself is half way over
    expect(hipsHalf / 60).toBeLessThan(1.45);
    // held: in the turn's place
    expect(sides[230]).toBeCloseTo(full, 3);
    // out: back past the middle to the other side a little (a settle), then at rest in the middle
    const least = Math.min(...sides.slice(240));
    expect(least).toBeLessThan(-0.0005);
    expect(least).toBeGreaterThan(-0.4 * full);
    expect(Math.abs(sides[419])).toBeLessThan(0.001);
  });

  it('is the same to the last bit with `poses` left out or given as nothing', () => {
    const a = rig();
    const b = rig();
    const seatedA = createSeatedPose({ root: a.root }) as SeatedPose;
    const seatedB = createSeatedPose({ root: b.root }) as SeatedPose;
    for (let frame = 0; frame < 120; frame += 1) {
      const spots = bike(25 * Math.sin(frame / 20));
      seatedA.restore();
      seatedB.restore();
      seatedA.apply(spots, 1 / 60);
      seatedB.apply({ ...spots, poses: null, pose: null, knees: null, feel: null }, 1 / 60);
      const x = numbersOf(a);
      const y = numbersOf(b);
      for (let k = 0; k < x.length; k += 1) expect(Object.is(x[k], y[k])).toBe(true);
    }
  });
});

describe('mirrorSeatedReference and mixSeatedReferences', () => {
  it('mirrors a pose to the other side, and back to itself', () => {
    const right = mirrorSeatedReference(LEFT);
    expect(right.hipsSide).toBe(-5);
    expect(right.hipsBack).toBe(1);
    expect(right.chestTurn).toBe(-8);
    expect(right.headTilt).toBe(8);
    expect(right.elbowRight).toBe(-35);
    expect(right.elbowLeft).toBeUndefined();
    expect(right.footRight).toBe(15);
    expect(right.ballRight).toBe(100);
    expect(right.kneeRight).toEqual([-0.34, -0.12, 0.3]);
    expect(right.kneeLeft).toEqual([0.2, -0.1, 0.35]);
    expect(mirrorSeatedReference(right)).toEqual(LEFT);
  });

  it('mixes every amount, the hips and the head by a share of their own, and never writes on a pose given', () => {
    const before = JSON.stringify([STRAIGHT, LEFT]);
    const out: SeatedReference = {};
    mixSeatedReferences(STRAIGHT, LEFT, 0.25, LEFT, 1, out);
    // the hips and the head: all the way
    expect(out.hipsSide).toBe(5);
    expect(out.hipsBack).toBe(1);
    expect(out.headTurn).toBe(14);
    expect(out.headNod).toBe(0);
    // the rest: a quarter of the way
    expect(out.chestTurn).toBeCloseTo(2, 9);
    expect(out.elbowLeft).toBeCloseTo(-23.75, 9);
    expect(out.elbowRight).toBeCloseTo(-15, 9);
    // both state the knees: mixed
    expect(out.kneeLeft?.[0]).toBeCloseTo(0.235, 9);
    expect(out.kneeRight).toEqual([-0.2, -0.1, 0.35]);
    // a knee only one of the two states: the first pose's stands (its place, or none)
    mixSeatedReferences({ kneeLeft: [0.2, 0, 0.3] }, {}, 0.5, {}, 0.5, out);
    expect(out.kneeLeft).toEqual([0.2, 0, 0.3]);
    mixSeatedReferences({}, { kneeLeft: [0.2, 0, 0.3] }, 0.5, {}, 0.5, out);
    expect(out.kneeLeft ?? null).toBeNull();
    // both have one: mixed, into an array of the mix's own
    const a: SeatedReference = { kneeLeft: [0.2, 0, 0.3] };
    const b: SeatedReference = { kneeLeft: [0.4, -0.2, 0.1] };
    mixSeatedReferences(a, b, 0.5, b, 0.5, out);
    expect(out.kneeLeft?.[0]).toBeCloseTo(0.3, 9);
    expect(out.kneeLeft?.[1]).toBeCloseTo(-0.1, 9);
    expect(out.kneeLeft).not.toBe(a.kneeLeft);
    expect(out.kneeLeft).not.toBe(b.kneeLeft);
    expect(a.kneeLeft).toEqual([0.2, 0, 0.3]);
    expect(JSON.stringify([STRAIGHT, LEFT])).toBe(before);
    expect([...SEATED_REFERENCE_FIRST]).toContain('hipsSide');
    expect([...SEATED_REFERENCE_FIRST]).toContain('headTurn');
    expect([...SEATED_REFERENCE_FIRST]).not.toContain('chestTurn');
  });
});

describe('a seated foot that follows its shin', () => {
  /**
   * The bend at the left ankle as seen from behind, degrees: between the line from the knee
   * to the ankle and the line from the ankle to the ball of the foot, across the seat.
   *
   * @param body The body.
   * @param body.bone A bone by name.
   * @param turn The machine's own turn.
   * @returns The angle, and how far the toes point below level.
   */
  const ankleOf = (
    body: { bone: (name: string) => Bone },
    turn: Quaternion,
  ): { bend: number; toesDown: number } => {
    const back = turn.clone().invert();
    const knee = worldOf(body.bone('LeftShin')).applyQuaternion(back);
    const ankle = worldOf(body.bone('LeftFoot')).applyQuaternion(back);
    const ball = worldOf(body.bone('LeftToeBase')).applyQuaternion(back);
    const shin = Math.hypot(ankle.x - knee.x, ankle.y - knee.y);
    const foot = Math.hypot(ball.x - ankle.x, ball.y - ankle.y);
    const cos =
      ((ankle.x - knee.x) * (ball.x - ankle.x) + (ankle.y - knee.y) * (ball.y - ankle.y)) /
      (shin * foot);
    const way = ball.clone().sub(ankle);
    return {
      bend: Math.acos(Math.min(1, Math.max(-1, cos))) / DEG,
      toesDown: Math.atan2(-way.y, Math.hypot(way.x, way.z)) / DEG,
    };
  };

  it('puts the knee, the ankle and the bottom of the foot on one line as seen from behind, the heel as high and the ball on the rest', () => {
    for (const leanDeg of [0, 30]) {
      const spots = bike(leanDeg);
      const rest = (spots.feet[0] as SeatedSpot).position;
      const base: SeatedReference = { ballLeft: 100, heelLeft: 30, kneeLeft: [0.12, -0.1, 0.35] };
      const flat = sat({ ...spots, pose: base });
      const half = sat({ ...spots, pose: { ...base, ankleLeft: 50 } });
      const inLine = sat({ ...spots, pose: { ...base, ankleLeft: 100 } });
      const before = ankleOf(flat, spots.turn);
      const between = ankleOf(half, spots.turn);
      const after = ankleOf(inLine, spots.turn);
      // the knee is in at the machine's side and the foot out on its rest: flat, the ankle bends
      expect(before.bend).toBeGreaterThan(8);
      expect(after.bend).toBeLessThan(1);
      expect(between.bend).toBeGreaterThan(after.bend + 2);
      expect(between.bend).toBeLessThan(before.bend - 2);
      // the heel is as high as it was (its rise is set in the foot's own plane, which now
      // leans with the shin: against level it reads a few degrees other)
      expect(Math.abs(after.toesDown - before.toesDown)).toBeLessThan(6);
      // the ball of the foot is where it was, over the rest, and the foot on its spot
      expect(
        worldOf(inLine.bone('LeftToeBase')).distanceTo(worldOf(flat.bone('LeftToeBase'))),
      ).toBeLessThan(0.025);
      expect(worldOf(inLine.bone('LeftToeBase')).distanceTo(rest)).toBeLessThan(0.06);
      for (const miss of inLine.seated.miss) expect(miss).toBeLessThan(0.1 * MM);
      // the other foot is left as it was
      expect(
        worldOf(inLine.bone('RightFoot')).distanceTo(worldOf(flat.bone('RightFoot'))),
      ).toBeLessThan(0.1 * MM);
    }
  });

  it('raises the heel by what the pose says against the rest itself, however far the shin leans seen from behind', () => {
    for (const leanDeg of [0, 30])
      for (const heel of [15, 30]) {
        const spots = bike(leanDeg);
        // (a knee low and inside the foot: seen from behind the shin leans far in)
        const pose: SeatedReference = {
          ballLeft: 100,
          heelLeft: heel,
          ankleLeft: 100,
          kneeLeft: [0.1, -0.25, 0.3],
        };
        const body = sat({ ...spots, pose });
        // the foot's own forward (at rest: level, from the ankle toward the ball) in the machine's frame
        const toes = new Vector3(0, 0, 1)
          .applyQuaternion(body.bone('LeftFoot').getWorldQuaternion(new Quaternion()))
          .applyQuaternion(spots.turn.clone().invert());
        expect(Math.abs(Math.asin(-toes.y) / DEG - heel)).toBeLessThan(0.5);
        expect(ankleOf(body, spots.turn).bend).toBeLessThan(1);
      }
  });

  it('stays in line through a mix of poses, at every lean', () => {
    const both = { ankleLeft: 100, ankleRight: 100, ballLeft: 100, ballRight: 100 };
    const poses: SeatedPoses = {
      straight: { ...STRAIGHT, ...both, heelLeft: 25, heelRight: 25 },
      left: { ...LEFT, ...both },
      right: { ...mirrorSeatedReference(LEFT), ...both },
      leanFull: 30,
    };
    for (let deg = -40; deg <= 40; deg += 8) {
      const spots = bike(deg);
      const body = sat({ ...spots, poses });
      expect(ankleOf(body, spots.turn).bend, `lean ${String(deg)}`).toBeLessThan(1);
      for (const miss of body.seated.miss) expect(miss).toBeLessThan(0.1 * MM);
    }
  });
});

describe('upright when slow, the pose at speed when fast', () => {
  const UPRIGHT: SeatedReference = {
    elbowLeft: 5,
    headNod: -3,
    kneeLeft: [0.2, -0.1, 0.35],
    kneeRight: [-0.2, -0.1, 0.35],
  };
  const poses: SeatedPoses = { upright: UPRIGHT, straight: STRAIGHT, left: LEFT, leanFull: 30 };

  /**
   * Ride a fresh body for some seconds at a speed that may change, on a machine that leans.
   *
   * @param more What the seat also says.
   * @param speedAt The machine's speed at a time, m/s.
   * @param seconds How long.
   * @param leanDeg The machine's lean.
   * @returns The pose, and how far back and to the left the hips sat on every frame (hundredths of the height).
   */
  const ridden = (
    more: Partial<SeatedSpots>,
    speedAt: (t: number) => number,
    seconds: number,
    leanDeg = 0,
  ): { seated: SeatedPose; back: number[]; side: number[] } => {
    const body = rig();
    const seated = createSeatedPose({ root: body.root }) as SeatedPose;
    const back: number[] = [];
    const side: number[] = [];
    let z = 0;
    for (let frame = 0; frame < seconds * 60; frame += 1) {
      z += speedAt(frame / 60) / 60;
      const spots = bike(leanDeg);
      for (const spot of [spots.seat, ...spots.hands, ...spots.feet])
        (spot as SeatedSpot).position.z += z;
      seated.restore();
      seated.apply({ ...spots, ...more }, 1 / 60);
      const by = hipsOf(body).sub(spots.seat.position).applyQuaternion(spots.turn.clone().invert());
      back.push((-by.z / STATURE) * 100);
      side.push((by.x / STATURE) * 100);
    }
    return { seated, back, side };
  };
  const last = (values: number[]): number => values[values.length - 1];

  it('sits in the upright pose standing still and slow, in the pose at speed when fast, and between them between', () => {
    // (the straight pose sets the hips 4 hundredths back; the upright one leaves them on the seat spot)
    expect(last(ridden({ poses }, () => 0, 1).back)).toBeCloseTo(0, 6);
    expect(last(ridden({ poses }, () => 30, 1).back)).toBeCloseTo(4, 4);
    expect(last(ridden({ poses }, () => 45, 1).back)).toBeCloseTo(4, 4);
    expect(last(ridden({ poses }, () => 15, 1).back)).toBeCloseTo(2, 2);
    // she is visibly between the two all the way: at 30, 60 and 90 km/h
    const between = [30, 60, 90].map((kmh) => last(ridden({ poses }, () => kmh / 3.6, 1).back) / 4);
    expect(between[0]).toBeGreaterThan(0.15);
    expect(between[0]).toBeLessThan(0.25);
    expect(between[1]).toBeGreaterThan(0.5);
    expect(between[1]).toBeLessThan(0.65);
    expect(between[2]).toBeGreaterThan(0.85);
    expect(between[2]).toBeLessThan(0.97);
    // the two ends are a game's to set
    const own: SeatedPoses = { ...poses, speedUpright: 2, speedTuck: 12 };
    expect(last(ridden({ poses: own }, () => 1.5, 1).back)).toBeCloseTo(0, 6);
    expect(last(ridden({ poses: own }, () => 12, 1).back)).toBeCloseTo(4, 4);
    expect(last(ridden({ poses: own }, () => 7, 1).back)).toBeCloseTo(2, 2);
    // with no upright pose the speed changes nothing
    const plain: SeatedPoses = { straight: STRAIGHT, left: LEFT, leanFull: 30 };
    expect(last(ridden({ poses: plain }, () => 0, 1).back)).toBeCloseTo(4, 6);
    expect(last(ridden({ poses: plain }, () => 30, 1).back)).toBeCloseTo(4, 6);
    // every hand and foot on its spot at any speed
    for (const speed of [0, 10, 20, 30])
      for (const miss of ridden({ poses }, () => speed, 1).seated.miss)
        expect(miss).toBeLessThan(0.1 * MM);
  });

  it('lays a turn on whichever pose she is in: part of it when slow, all of it at speed', () => {
    // (the left turn's pose sets the hips 5 hundredths to the inside)
    expect(last(ridden({ poses }, () => 30, 1, 30).side)).toBeCloseTo(5, 4);
    expect(last(ridden({ poses }, () => 0, 1, 30).side)).toBeCloseTo(5 * SEATED_POSES.turnSlow, 4);
    expect(last(ridden({ poses: { ...poses, turnSlow: 1 } }, () => 0, 1, 30).side)).toBeCloseTo(
      5,
      4,
    );
    // at speed in a turn the hips are as far back as the turn's pose has them (1); slow, as the
    // upright one has them (0) and part of the turn's difference from the pose at speed (1 - 4)
    expect(last(ridden({ poses }, () => 30, 1, 30).back)).toBeCloseTo(1, 4);
    expect(last(ridden({ poses }, () => 0, 1, 30).back)).toBeCloseTo(
      (1 - 4) * SEATED_POSES.turnSlow,
      4,
    );
  });

  it('with the feel: does not snap down when the speed jumps, and comes up a little behind it', () => {
    const jump = ridden({ poses, feel: {} }, (t) => (t < 1 ? 0 : t < 7 ? 30 : 0), 13);
    // standing: upright
    expect(jump.back[55]).toBeCloseTo(0, 3);
    // a tenth of a second after the jump: hardly begun; half a second after: on the way; five seconds after: there
    expect(jump.back[66]).toBeLessThan(0.6);
    expect(jump.back[90]).toBeGreaterThan(0.6);
    expect(jump.back[90]).toBeLessThan(3.6);
    expect(jump.back[400]).toBeCloseTo(4, 1);
    // never much past the pose at speed
    expect(Math.max(...jump.back)).toBeLessThan(4.3);
    // the speed falls to nothing at 7 s: still low a tenth of a second later, upright again at the end
    expect(jump.back[426]).toBeGreaterThan(3.4);
    expect(last(jump.back)).toBeCloseTo(0, 1);
  });
});

describe('arms out straight, and the pose under braking', () => {
  /**
   * The angle inside an elbow, degrees (180: the arm out straight).
   *
   * @param body The body.
   * @param body.bone A bone by name.
   * @param side Which arm.
   * @returns The angle.
   */
  const elbowOf = (body: { bone: (name: string) => Bone }, side: 'Left' | 'Right'): number => {
    const e = worldOf(body.bone(`${side}ForeArm`));
    return (
      worldOf(body.bone(`${side}Arm`))
        .sub(e)
        .angleTo(worldOf(body.bone(`${side}Hand`)).sub(e)) / DEG
    );
  };
  /**
   * How far the line from the hips to the shoulders stands up from level, degrees.
   *
   * @param body The body.
   * @param body.bone A bone by name.
   * @returns The angle.
   */
  const backOf = (body: { bone: (name: string) => Bone }): number => {
    const by = worldOf(body.bone('LeftArm'))
      .add(worldOf(body.bone('RightArm')))
      .multiplyScalar(0.5)
      .sub(hipsOf(body));
    return Math.atan2(by.y, by.z) / DEG;
  };

  it('straightens the arms as far as a pose asks: the back stands more upright, the hands stay on their grips', () => {
    const spots = bike(0);
    const plain = sat({ ...spots, pose: {} });
    const half = sat({ ...spots, pose: { armsStraight: 50 } });
    const full = sat({ ...spots, pose: { armsStraight: 100 } });
    // nine tenths of the arm's length in use: the elbows well bent
    expect(elbowOf(plain, 'Left')).toBeLessThan(135);
    // nearly all of it: within 10 degrees of straight, and never quite straight
    expect(elbowOf(full, 'Left')).toBeGreaterThan(170);
    expect(elbowOf(full, 'Left')).toBeLessThan(177);
    expect(elbowOf(half, 'Left')).toBeGreaterThan(elbowOf(plain, 'Left') + 8);
    expect(elbowOf(half, 'Left')).toBeLessThan(elbowOf(full, 'Left') - 8);
    // the back leans the least that lets the hands reach: straighter arms, a more upright back
    expect(backOf(full)).toBeGreaterThan(backOf(half) + 2);
    expect(backOf(half)).toBeGreaterThan(backOf(plain) + 2);
    expect(full.seated.lean).toBeLessThan(plain.seated.lean - 5 * DEG);
    for (const body of [plain, half, full]) {
      for (const miss of body.seated.miss) expect(miss).toBeLessThan(0.1 * MM);
      expect(body.seated.kept).toBe(1);
    }
    // more than all of it is all of it; less than none is none
    expect(numbersOf(sat({ ...spots, pose: { armsStraight: 300 } }))).toEqual(numbersOf(full));
    expect(numbersOf(sat({ ...spots, pose: { armsStraight: -20 } }))).toEqual(numbersOf(plain));
  });

  it('keeps both hands on their grips when the bars are turned under arms out straight', () => {
    const body = rig();
    const seated = createSeatedPose({ root: body.root }) as SeatedPose;
    let worst = 0;
    for (let frame = 0; frame < 180; frame += 1) {
      // (the bars swing 14 degrees each way, twice a second: the far grip goes 7 cm further off)
      const bars = 14 * DEG * Math.sin((frame / 60) * 2 * Math.PI * 2);
      const spots = bike(0);
      for (const grip of spots.hands) {
        const at = (grip as SeatedSpot).position;
        at.sub(new Vector3(0, 0.82, 0.6))
          .applyAxisAngle(new Vector3(0, 1, 0), bars)
          .add(new Vector3(0, 0.82, 0.6));
      }
      seated.restore();
      seated.apply({ ...spots, pose: { armsStraight: 100, hipsBack: 2 } }, 1 / 60);
      if (frame > 30) worst = Math.max(worst, seated.miss[0], seated.miss[1]);
      expect(seated.kept).toBe(1);
    }
    expect(worst).toBeLessThan(0.1 * MM);
  });

  it('mirrors and mixes the arms like any other amount', () => {
    expect(mirrorSeatedReference({ armsStraight: 60 }).armsStraight).toBe(60);
    expect(mixSeatedReferences({ armsStraight: 100 }, {}, 0.25, {}, 0, {}).armsStraight).toBe(75);
  });

  const UPRIGHT: SeatedReference = { armsStraight: 100, headNod: -3 };
  const BRAKE: SeatedReference = { armsStraight: 100, hipsBack: -2, headNod: -6 };
  const poses: SeatedPoses = {
    upright: UPRIGHT,
    straight: STRAIGHT,
    left: LEFT,
    brake: BRAKE,
    leanFull: 30,
  };

  it('mixes toward the braking pose by the braking, a turn still laid on top', () => {
    // (the pose at speed sets the hips 4 hundredths back, the left turn's 1; the braking one 2 forward)
    expect(mixSeatedPoses(poses, 1, 0, 0, {}).hipsBack).toBe(4);
    expect(mixSeatedPoses(poses, 1, 0, 0, {}, 1).hipsBack).toBe(-2);
    expect(mixSeatedPoses(poses, 1, 0, 0, {}, 0.5).hipsBack).toBe(1);
    expect(mixSeatedPoses(poses, 0, 0, 0, {}, 1).hipsBack).toBe(-2);
    expect(mixSeatedPoses(poses, 0, 0, 0, {}, 1).armsStraight).toBe(100);
    // in a turn at speed: the braking pose, and the turn's difference from the pose at speed
    expect(mixSeatedPoses(poses, 1, 1, 1, {}, 1).hipsBack).toBeCloseTo(-2 + (1 - 4), 9);
    expect(mixSeatedPoses(poses, 1, 1, 1, {}, 1).hipsSide).toBeCloseTo(5, 9);
    // a set with no braking pose: the braking changes nothing
    const plain: SeatedPoses = { upright: UPRIGHT, straight: STRAIGHT, left: LEFT };
    expect(mixSeatedPoses(plain, 0.5, 0.3, 0.6, {}, 1)).toEqual(
      mixSeatedPoses(plain, 0.5, 0.3, 0.6, {}),
    );
  });

  /**
   * Ride a fresh body on a machine whose speed changes.
   *
   * @param more What the seat also says.
   * @param speedAt The machine's speed at a time, m/s.
   * @param seconds How long.
   * @returns Of every frame: how far back the hips sat (hundredths of the height), how far the
   *   back stood up from level and how far the chest was pitched forward (degrees), the
   *   furthest a hand was from its grip (metres), how much of the pose was in use.
   */
  const ridden = (
    more: Partial<SeatedSpots>,
    speedAt: (t: number) => number,
    seconds: number,
  ): { back: number[]; up: number[]; pitch: number[]; miss: number[]; kept: number[] } => {
    const body = rig();
    const seated = createSeatedPose({ root: body.root }) as SeatedPose;
    const out = {
      back: [] as number[],
      up: [] as number[],
      pitch: [] as number[],
      miss: [] as number[],
      kept: [] as number[],
    };
    let z = 0;
    for (let frame = 0; frame < seconds * 60; frame += 1) {
      z += speedAt(frame / 60) / 60;
      const spots = bike(0);
      for (const spot of [spots.seat, ...spots.hands, ...spots.feet])
        (spot as SeatedSpot).position.z += z;
      seated.restore();
      seated.apply({ ...spots, ...more }, 1 / 60);
      out.back.push(((spots.seat.position.z - hipsOf(body).z) / STATURE) * 100);
      out.up.push(backOf(body));
      const up = new Vector3(0, 1, 0).applyQuaternion(
        body.bone('Chest').getWorldQuaternion(new Quaternion()),
      );
      out.pitch.push(Math.atan2(up.z, up.y) / DEG);
      out.miss.push(Math.max(seated.miss[0], seated.miss[1]));
      out.kept.push(seated.kept);
    }
    return out;
  };
  /**
   * At 30 m/s for a second, braked at 8 m/s2 for two seconds, then steady at 14 m/s.
   *
   * @param t Seconds into the ride.
   * @returns The speed, m/s.
   */
  const braked = (t: number): number => (t < 1 ? 30 : t < 3 ? 30 - 8 * (t - 1) : 14);
  /**
   * At 30 m/s for a second, then slowing gently, by 1 m/s each second.
   *
   * @param t Seconds into the ride.
   * @returns The speed, m/s.
   */
  const eased = (t: number): number => (t < 1 ? 30 : 30 - (t - 1));

  it('goes to the braking pose while the machine brakes, whatever its speed, and back when the braking ends', () => {
    const ride = ridden({ poses }, braked, 5);
    // at speed: the pose at speed (hips 4 back); half a second into the braking: the braking pose (2 forward)
    expect(ride.back[55]).toBeCloseTo(4, 3);
    expect(ride.back[90]).toBeCloseTo(-2, 2);
    expect(ride.back[170]).toBeCloseTo(-2, 2);
    expect(ride.up[90]).toBeGreaterThan(ride.up[55] + 5);
    // a second after it ends: where the speed alone puts her
    const steady = ridden({ poses }, () => 14, 2);
    expect(ride.back[299]).toBeCloseTo(steady.back[119], 2);
    // a gentle slowing (1 m/s2, under `brakeFrom`) is not braking
    const gentle = ridden({ poses }, eased, 3);
    const rolled = ridden({ poses: { ...poses, brake: null } }, eased, 3);
    expect(gentle.back[170]).toBeCloseTo(rolled.back[170], 6);
    // the two ends are a game's to set
    const own = ridden({ poses: { ...poses, brakeFrom: 0.2, brakeFull: 0.8 } }, eased, 3);
    expect(own.back[170]).toBeCloseTo(-2, 2);
    for (const miss of ride.miss) expect(miss).toBeLessThan(0.1 * MM);
  });

  it('with the feel: braking brings her up at once and never folds her forward first; without a braking pose she folds', () => {
    const feel = {};
    const up = ridden({ poses, feel }, braked, 5);
    const folded = ridden({ poses: { ...poses, brake: null }, feel }, braked, 5);
    // without a braking pose the feel pitches the chest forward under braking
    expect(Math.max(...folded.pitch.slice(60, 120))).toBeGreaterThan(folded.pitch[55] + 4);
    // with one the back never sinks under where it was, and is well up within half a second
    expect(Math.min(...up.up.slice(60, 180))).toBeGreaterThan(up.up[55] - 0.5);
    expect(up.up[90]).toBeGreaterThan(up.up[55] + 5);
    // the hips pass the pose's place a little and settle there (a spring); no hand leaves its grip
    expect(Math.min(...up.back.slice(60, 180))).toBeLessThan(-2.05);
    expect(Math.min(...up.back.slice(60, 180))).toBeGreaterThan(-3.5);
    expect(up.back[170]).toBeCloseTo(-2, 1);
    for (const miss of up.miss) expect(miss).toBeLessThan(0.1 * MM);
  });

  it('with the feel and the arms out straight, a hard drive pulls no hand off its grip and takes none of the pose back', () => {
    // (standing, then driven at 8 m/s2; the speeds set so that she stays in the upright pose)
    const own: SeatedPoses = { ...poses, speedUpright: 80, speedTuck: 90 };
    const ride = ridden({ poses: own, feel: {} }, (t) => (t < 1 ? 0 : 8 * (t - 1)), 4);
    for (const miss of ride.miss) expect(miss).toBeLessThan(0.1 * MM);
    // the hips stay where the pose has them: only the feel gives way (her arms hold her)
    for (const back of ride.back) expect(back).toBeCloseTo(0, 3);
    expect(Math.min(...ride.kept)).toBeLessThan(0.5);
    // and the chest is not thrown back
    expect(Math.min(...ride.pitch.slice(60))).toBeGreaterThan(ride.pitch[55] - 0.5);
  });

  it('with the feel, a rider who gets lower with speed takes the drive up: thrown back as it comes on, then down again', () => {
    // (arms bent, so that the chest is free; the speeds set so that the speed's own mix stays out of it)
    const stance: SeatedReference = { headNod: -3 };
    const bent: SeatedPoses = {
      upright: stance,
      straight: STRAIGHT,
      speedUpright: 80,
      speedTuck: 90,
    };
    const drive = (t: number): number => (t < 1 ? 0 : 6 * (t - 1));
    const lowering = ridden({ poses: bent, feel: {} }, drive, 4);
    const plain = ridden({ poses: { straight: stance }, feel: {} }, drive, 4);
    const thrown = (ride: typeof plain, frame: number): number =>
      ride.pitch[55] - ride.pitch[frame];
    // 0.3 s into the drive both are thrown back
    expect(thrown(plain, 78)).toBeGreaterThan(2);
    expect(thrown(lowering, 78)).toBeGreaterThan(2);
    // 2.5 s into it the plain rider still is (1.2 degrees for each m/s2); the other has taken most of it up
    expect(thrown(plain, 210)).toBeGreaterThan(6);
    expect(thrown(lowering, 210)).toBeLessThan(0.3 * thrown(plain, 210));
    expect(thrown(lowering, 210)).toBeGreaterThan(0);
  });
});

describe('a keep-out shape under the rider', () => {
  /**
   * A level table as a keep-out map: from 5 cm ahead of the seat spot to 60 cm ahead, half a
   * metre to each side.
   *
   * @param height The table's top, metres.
   * @param along How far the whole table is moved along the machine, metres.
   * @returns The shape, in a frame that stands at the world's origin.
   */
  const table = (height: number, along = 0): NonNullable<SeatedSpots['keepOut']> => ({
    frame: { position: new Vector3(), quaternion: new Quaternion() },
    map: {
      x0: -0.5,
      z0: 0.05 + along,
      step: 0.05,
      columns: 21,
      rows: 12,
      heights: new Float32Array(21 * 12).fill(height),
    },
  });
  const low: SeatedReference = { lean: 30, backRound: 15 };

  /**
   * A slab as a keep-out shape with its sides (a tank's top): from 5 cm ahead of the seat
   * spot, this far to each side of the machine's middle, level on top, this thick.
   *
   * @param height Its top, metres.
   * @param half How far it reaches to each side, metres.
   * @param rows How many places of 5 cm it is long.
   * @param thick How far down from its top it reaches, metres.
   * @returns The shape, in a frame that stands at the world's origin.
   */
  const block = (
    height: number,
    half = 0.12,
    rows = 12,
    thick = 0.12,
  ): NonNullable<SeatedSpots['keepOut']> => {
    const heights = new Float32Array(21 * rows).fill(-Infinity);
    for (let r = 0; r < rows; r += 1)
      for (let c = 0; c < 21; c += 1)
        if (Math.abs(-0.5 + c * 0.05) <= half + 1e-9) heights[r * 21 + c] = height;
    const up = Math.round(height / 0.05) + 2;
    const left = new Float32Array(rows * up).fill(Number.NaN);
    const right = new Float32Array(rows * up).fill(Number.NaN);
    for (let r = 0; r < up; r += 1)
      if (r * 0.05 <= height + 0.025 && r * 0.05 >= height - thick - 0.025) {
        left.fill(half, r * rows, (r + 1) * rows);
        right.fill(-half, r * rows, (r + 1) * rows);
      }
    return {
      frame: { position: new Vector3(), quaternion: new Quaternion() },
      map: { x0: -0.5, z0: 0.05, step: 0.05, columns: 21, rows, heights },
      sides: {
        y0: 0,
        z0: 0.05,
        step: 0.05,
        columns: rows,
        rows: up,
        left,
        right,
      },
    };
  };
  /**
   * A rider's body of one ball: about the chest joint of the body above, 5 cm ahead of it.
   *
   * @param radius The ball's radius, metres.
   * @returns The body.
   */
  const chestOnly = (radius: number): NonNullable<NonNullable<SeatedSpots['keepOut']>['body']> => ({
    balls: [{ part: 'chest', joint: 'Chest', at: [0, 1.33, 0.05], radius }],
  });
  /**
   * Where that ball's middle is, world.
   *
   * @param body The body.
   * @param body.bone A bone by name.
   * @returns The place.
   */
  const chestBall = (body: { bone: (name: string) => Bone }): Vector3 =>
    worldOf(body.bone('Chest')).add(
      new Vector3(0, 0, 0.05).applyQuaternion(
        body.bone('Chest').getWorldQuaternion(new Quaternion()),
      ),
    );

  it('holds the back up where the chest would go into the shape: it comes to rest on it, the hands still on their grips', () => {
    const spots = bike(0);
    const free = sat({ ...spots, pose: low });
    // a slab that reaches 3 cm into her chest (a ball of 6 cm) where nothing stops her
    const top = chestBall(free).y - 0.06 + 0.03;
    const held = sat({ ...spots, pose: low, keepOut: { ...block(top), body: chestOnly(0.06) } });
    expect(free.seated.heldUp).toBe(0);
    expect(Number.isNaN(free.seated.keepGap)).toBe(true);
    expect(held.seated.heldUp).toBeGreaterThan(2 * DEG);
    expect(held.seated.lean).toBeLessThan(free.seated.lean - 2 * DEG);
    // the chest lies on the slab with the gap asked (a centimetre), not short of it
    expect(held.seated.keepGap).toBeGreaterThan(0);
    expect(chestBall(held).y - 0.06).toBeGreaterThan(top + 0.008);
    expect(chestBall(held).y - 0.06).toBeLessThan(top + 0.025);
    // a caller may ask for any ball: the chest's own is out of the slab, one sunk 5 cm into it is in
    expect(held.seated.gapAt(chestBall(held), 0.06)).toBeGreaterThan(0.005);
    expect(
      held.seated.gapAt(new Vector3(0, top - 0.05 + 0.06, chestBall(held).z), 0.06),
    ).toBeLessThan(-0.04);
    expect(Number.isNaN(free.seated.gapAt(chestBall(free), 0.06))).toBe(true);
    for (const miss of held.seated.miss) expect(miss).toBeLessThan(0.1 * MM);
  });

  it('comes to rest on the shape and never passes it, however low the pose asks; a body of its own from the skeleton where none is stated', () => {
    const spots = bike(0);
    const top = chestBall(sat({ ...spots, pose: low })).y - 0.06 + 0.03;
    let last = 0;
    for (const lean of [0, 10, 20, 35, 50]) {
      const held = sat({
        ...spots,
        pose: { ...low, lean },
        keepOut: { ...block(top), body: chestOnly(0.06) },
      });
      expect(held.seated.keepGap).toBeGreaterThan(0);
      expect(chestBall(held).y - 0.06).toBeGreaterThan(top + 0.008);
      // (the more is asked, the nearer the shape, never less near)
      expect(held.seated.lean).toBeGreaterThan(last - 1e-6);
      last = held.seated.lean;
    }
    // no body stated: shapes from the skeleton's proportions (a broader trunk than that ball)
    // are held off a slab 6 cm lower; on the first slab nothing is left to give way for
    // them, and the pose says by how much a part is inside
    const own = sat({ ...spots, pose: low, keepOut: block(top - 0.06) });
    expect(own.seated.keepGap).toBeGreaterThan(0);
    expect(own.seated.heldUp).toBeGreaterThan(1 * DEG);
    expect(sat({ ...spots, pose: low, keepOut: block(top) }).seated.keepGap).toBeLessThan(-0.01);
  });

  it("stops where the rider's own body touches when the seat states it", () => {
    const spots = bike(0);
    const top = chestBall(sat({ ...spots, pose: low })).y - 0.04 + 0.01;
    const slim = sat({ ...spots, pose: low, keepOut: { ...block(top), body: chestOnly(0.04) } });
    const broad = sat({ ...spots, pose: low, keepOut: { ...block(top), body: chestOnly(0.09) } });
    // a slim chest lies lower on the same shape than a broad one, each with its own gap left
    expect(slim.seated.lean).toBeGreaterThan(broad.seated.lean + 2 * DEG);
    for (const [body, radius] of [
      [slim, 0.04],
      [broad, 0.09],
    ] as const) {
      expect(chestBall(body).y - radius).toBeGreaterThan(top + 0.008);
      expect(chestBall(body).y - radius).toBeLessThan(top + 0.03);
      expect(body.seated.keepGap).toBeGreaterThan(0);
    }
  });

  it('with its sides: a knee that would be inside a side is moved outward until the leg lies against it, the foot on its rest', () => {
    const spots = bike(0);
    const pose: SeatedReference = { kneeLeft: [0.1, -0.2, 0.3], kneeRight: [-0.1, -0.2, 0.3] };
    const plain = sat({ ...spots, pose });
    // a block 22 cm to each side, from 30 cm up to 70 cm: both knees and thighs are inside its sides
    const shape = block(0.7, 0.22, 12, 0.4);
    const beside = sat({ ...spots, pose, keepOut: shape });
    expect(beside.seated.keepGap).toBeGreaterThan(0);
    expect(worldOf(beside.bone('LeftShin')).x).toBeGreaterThan(
      worldOf(plain.bone('LeftShin')).x + 0.05,
    );
    expect(worldOf(beside.bone('RightShin')).x).toBeLessThan(
      worldOf(plain.bone('RightShin')).x - 0.05,
    );
    for (const miss of beside.seated.miss) expect(miss).toBeLessThan(0.1 * MM);
    // the knee goes no further out than it needs: the leg lies against the side
    expect(worldOf(beside.bone('LeftShin')).x).toBeLessThan(0.22 + 0.25);
    // without the sides a leg is left where the pose has it
    const topOnly = sat({ ...spots, pose, keepOut: { frame: shape.frame, map: shape.map } });
    expect(
      worldOf(topOnly.bone('LeftShin')).distanceTo(worldOf(plain.bone('LeftShin'))),
    ).toBeLessThan(0.1 * MM);
  });

  it('tips the head back up where only the head would be inside, the back left as it is', () => {
    const spots = bike(0);
    // a body of one ball ahead of the face (a chin), and a block that reaches 2 cm into it
    const body: NonNullable<NonNullable<SeatedSpots['keepOut']>['body']> = {
      balls: [{ part: 'head', joint: 'Head', at: [0, 1.58, 0.12], radius: 0.05 }],
    };
    const chinOf = (seated: ReturnType<typeof sat>): Vector3 =>
      worldOf(seated.bone('Head')).add(
        new Vector3(0, 0, 0.12).applyQuaternion(
          seated.bone('Head').getWorldQuaternion(new Quaternion()),
        ),
      );
    const free = sat({ ...spots, pose: low });
    const top = chinOf(free).y - 0.05 + 0.02;
    const held = sat({ ...spots, pose: low, keepOut: { ...block(top, 0.12, 18, 0.3), body } });
    expect(held.seated.keepGap).toBeGreaterThan(0);
    expect(chinOf(held).y - 0.05).toBeGreaterThan(top + 0.005);
    expect(Math.abs(held.seated.lean - free.seated.lean)).toBeLessThan(0.5 * DEG);
    // (the hips and the chest are where they were)
    expect(worldOf(held.bone('Chest')).distanceTo(worldOf(free.bone('Chest')))).toBeLessThan(
      5 * MM,
    );
  });

  it('where the lean alone cannot keep the trunk out, what the pose adds gives way: still no part inside, the hands on their grips', () => {
    const spots = bike(0);
    // a slab that the seat alone clears by 3 cm at the chest, and a pose that sits her 6 cm lower
    const top = chestBall(sat(spots)).y - 0.06 - 0.03;
    const sunk: SeatedReference = { hipsDown: 4, backRound: 20, lean: 30 };
    const free = sat({ ...spots, pose: sunk });
    expect(chestBall(free).y - 0.06).toBeLessThan(top - 0.02);
    const held = sat({ ...spots, pose: sunk, keepOut: { ...block(top), body: chestOnly(0.06) } });
    expect(held.seated.keepGap).toBeGreaterThan(0);
    expect(chestBall(held).y - 0.06).toBeGreaterThan(top + 0.008);
    for (const miss of held.seated.miss) expect(miss).toBeLessThan(0.1 * MM);
  });

  it('measures a limb that something laid over the pose has driven where it now is (found by the seat-moves builder)', () => {
    const spots = bike(0);
    // a body of one ball half way down the left forearm, and a table under the arms
    const body: NonNullable<NonNullable<SeatedSpots['keepOut']>['body']> = {
      balls: [{ part: 'left forearm', joint: 'LeftForeArm', at: [0.21, 1.02, 0.01], radius: 0.04 }],
    };
    const gapWith = (swing: number): number => {
      const rider = rig();
      rider.root.updateMatrixWorld(true);
      const seated = createSeatedPose({ root: rider.root }) as SeatedPose;
      const over = {
        acting: 0,
        trunk: (): void => undefined,
        // (the move turns the forearm about the elbow, which stays where it is)
        limbs: (): void => {
          rider.bone('LeftForeArm').rotateX(swing);
        },
      };
      for (let frame = 0; frame < 30; frame += 1) {
        seated.restore();
        seated.apply({ ...spots, keepOut: { ...table(0.7), body } }, 1 / 60, over);
      }
      return seated.keepGap;
    };
    // the gap follows the forearm the move has swung: it is not the pose's own any more
    expect(Math.abs(gapWith(0.6) - gapWith(0))).toBeGreaterThan(0.01);
  });

  /**
   * The same slab as distances ({@link block} with its own numbers): a grid of places 5 cm
   * apart from 10 cm outside the slab on every side, each with its true distance to the
   * slab's surface (under 0 inside).
   *
   * @param height The slab's top, metres.
   * @param half How far it reaches to each side, metres.
   * @param rows How many places of 5 cm it is long.
   * @param thick How far down from its top it reaches, metres.
   * @returns The field.
   */
  const slabField = (
    height: number,
    half = 0.12,
    rows = 12,
    thick = 0.12,
  ): NonNullable<NonNullable<SeatedSpots['keepOut']>['field']> => {
    const step = 0.05;
    const low = [-half, height - thick, 0.05];
    const high = [half, height, 0.05 + (rows - 1) * 0.05];
    const first = low.map((value) => value - 0.1);
    const count = low.map((value, k) => Math.ceil((high[k] - value + 0.2) / step - 1e-9) + 1);
    const distances = new Float32Array(count[0] * count[1] * count[2]);
    for (let l = 0; l < count[2]; l += 1)
      for (let r = 0; r < count[1]; r += 1)
        for (let c = 0; c < count[0]; c += 1) {
          const p = [first[0] + c * step, first[1] + r * step, first[2] + l * step];
          // (how far past each face, the largest; outside: the way to the nearest face, edge or corner)
          const past = p.map((value, k) => Math.max(low[k] - value, value - high[k]));
          const out = Math.hypot(...past.map((value) => Math.max(0, value)));
          distances[(l * count[1] + r) * count[0] + c] = out > 0 ? out : Math.max(...past);
        }
    return {
      x0: first[0],
      y0: first[1],
      z0: first[2],
      step,
      columns: count[0],
      rows: count[1],
      layers: count[2],
      distances,
    };
  };

  it('with the shape as distances, says a true distance that has no jump as a ball comes down past the top of the shape, or in from beside it (found by the seat-moves builder)', () => {
    const spots = bike(0);
    const top = 0.9;
    // (a slab 30 cm wide and 10 cm thick: its faces lie on the field's own places)
    const slab = block(top, 0.15, 12, 0.1);
    const maps = sat({ ...spots, keepOut: slab }).seated;
    const both = sat({
      ...spots,
      keepOut: { ...slab, field: slabField(top, 0.15, 12, 0.1) },
    }).seated;
    const radius = 0.06;
    const middle = new Vector3(0, 0, 0.3);
    // A ball comes down over the slab from 60 cm above its top to 3 cm inside it, 5 mm a step.
    let before = Number.NaN;
    let mapsStep = 0;
    let mapsBefore = Number.NaN;
    let endless = 0;
    for (let y = top + 0.6 + radius; y > top - 0.03 + radius; y -= 0.005) {
      middle.y = y;
      const gap = both.gapAt(middle, radius);
      // (over a level top the distance is the height over it: said to a tenth of a millimetre, from any height)
      expect(gap).toBeCloseTo(y - radius - top, 4);
      if (!Number.isNaN(before)) expect(Math.abs(gap - before)).toBeLessThan(0.0051);
      before = gap;
      // the two maps alone: no end to the gap until the ball is at a height the sides have, then at once a few centimetres
      const old = maps.gapAt(middle, radius);
      if (!Number.isFinite(old)) endless += 1;
      else if (!Number.isFinite(mapsBefore)) mapsStep = old;
      mapsBefore = old;
    }
    expect(endless).toBeGreaterThan(100);
    expect(mapsStep).toBeGreaterThan(0.005);
    expect(mapsStep).toBeLessThan(0.08);
    // The same from 60 cm beside the slab, at the height of its middle, to 3 cm inside its side.
    middle.set(0, top - 0.05, 0.3);
    before = Number.NaN;
    for (let x = 0.15 + 0.6 + radius; x > 0.15 - 0.03 + radius; x -= 0.005) {
      middle.x = x;
      const gap = both.gapAt(middle, radius);
      expect(gap).toBeCloseTo(x - radius - 0.15, 4);
      if (!Number.isNaN(before)) expect(Math.abs(gap - before)).toBeLessThan(0.0051);
      before = gap;
    }
    // Past a corner of the slab (up and to the side at once) it is the way to the corner's edge, within the grid's 5 cm places.
    middle.set(0.15 + 0.3, top + 0.4, 0.3);
    expect(both.gapAt(middle, radius)).toBeGreaterThan(0.5 - radius - 0.01);
    expect(both.gapAt(middle, radius)).toBeLessThan(0.5 - radius + 0.01);
  });

  it('with the shape as distances, is held off the shape exactly as without them: the same pose to the last bit, and the smallest gap a number', () => {
    const spots = bike(0);
    const free = sat({ ...spots, pose: low });
    const top = chestBall(free).y - 0.06 + 0.03;
    const shape = { ...block(top), body: chestOnly(0.06) };
    const held = sat({ ...spots, pose: low, keepOut: shape });
    const told = sat({ ...spots, pose: low, keepOut: { ...shape, field: slabField(top) } });
    expect(numbersOf(told)).toEqual(numbersOf(held));
    expect(told.seated.heldUp).toBe(held.seated.heldUp);
    // the chest lies on the slab with the gap asked: the distance says so (a centimetre, as the pose leaves it)
    expect(told.seated.keepGap).toBeGreaterThan(0.008);
    expect(told.seated.keepGap).toBeLessThan(0.025);
    expect(told.seated.keepGap).toBeCloseTo(chestBall(told).y - 0.06 - top, 3);
    // a slab the body is nowhere near: without the distances the gap has no end, with them it is the distance
    const far = { ...block(0.3, 0.12, 12, 0.12), body: chestOnly(0.06) };
    const farMaps = sat({ ...spots, pose: low, keepOut: far });
    const farBoth = sat({ ...spots, pose: low, keepOut: { ...far, field: slabField(0.3) } });
    expect(farMaps.seated.keepGap).toBe(Infinity);
    expect(farBoth.seated.keepGap).toBeGreaterThan(0.3);
    expect(farBoth.seated.keepGap).toBeLessThan(1.5);
    expect(numbersOf(farBoth)).toEqual(numbersOf(farMaps));
    // a field that does not hold what it says is not used
    const short = { ...slabField(top), distances: new Float32Array(8) };
    expect(sat({ ...spots, pose: low, keepOut: { ...shape, field: short } }).seated.keepGap).toBe(
      held.seated.keepGap,
    );
  });

  it('says which pose is in use', () => {
    const spots = bike(0);
    expect(sat(spots).seated.reference).toBeNull();
    expect(sat({ ...spots, pose: low }).seated.reference).toEqual(low);
  });

  it('changes nothing where the body does not come near the shape, and nothing at all when none is given', () => {
    const spots = bike(0);
    const free = sat({ ...spots, pose: low });
    // (the same table far ahead of the machine, and one far under it)
    expect(numbersOf(sat({ ...spots, pose: low, keepOut: table(1, 3) }))).toEqual(numbersOf(free));
    expect(numbersOf(sat({ ...spots, pose: low, keepOut: table(0.2) }))).toEqual(numbersOf(free));
    expect(numbersOf(sat({ ...spots, pose: low, keepOut: null }))).toEqual(numbersOf(free));
  });
});
