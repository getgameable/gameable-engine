import { Bone, Group, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  createSeatedPose,
  SEATED,
  SEATED_FEEL,
  type SeatedFeel,
  type SeatedPose,
  type SeatedSpot,
  type SeatedSpots,
} from './seated';
import {
  readSeatedReference,
  SEATED_REFERENCE_KEYS,
  type SeatedReference,
} from './seatedReference';

const DEG = Math.PI / 180;
const MM = 0.001;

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

/** A machine at one moment: where it is, how far it leans to its left, how far its bars are turned. */
interface Machine {
  at: Vector3;
  leanDeg: number;
  barsDeg: number;
}

/**
 * A motorbike's five spots at a moment: the seat 0.8 m up, the grips half a metre ahead of
 * it, the rests under it; the whole thing leaned about its own forward through the ground.
 *
 * @param machine Where it is, its lean and its bars.
 * @returns The spots, and the machine's own turn.
 */
function bike(machine: Machine): SeatedSpots & { turn: Quaternion } {
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -machine.leanDeg * DEG);
  const at = (x: number, y: number, z: number, steer = 0): SeatedSpot => {
    const steered = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), steer * DEG);
    const local = new Vector3(x, y, z - 0.7).applyQuaternion(steered).add(new Vector3(0, 0, 0.7));
    return {
      position: local.applyQuaternion(turn).add(machine.at),
      quaternion: new Quaternion().copy(turn).multiply(steered),
    };
  };
  return {
    turn,
    seat: at(0, 0.8, 0),
    hands: [at(0.3, 0.82, 0.5, machine.barsDeg), at(-0.3, 0.82, 0.5, machine.barsDeg)],
    feet: [at(0.25, 0.35, -0.05), at(-0.25, 0.35, -0.05)],
  };
}

/** A ride of some seconds, a frame at a time: the machine rolled into a turn and out, its bars turned, braked and driven. */
const ride = (frame: number): Machine => {
  const t = frame / 60;
  const speed = t < 2 ? 12 : t < 3 ? 12 - 7 * (t - 2) : t < 4 ? 5 + 6 * (t - 3) : 11;
  return {
    at: new Vector3(0.4 * Math.sin(t), 0, 0).add(new Vector3(0, 0, 1).multiplyScalar(speed * t)),
    leanDeg: 28 * Math.sin(t * 1.7) * (t < 4.5 ? 1 : 0),
    barsDeg: 11 * Math.sin(t * 2.3 + 0.4) * (t < 4.5 ? 1 : 0),
  };
};

const worldOf = (bone: Object3D): Vector3 => bone.getWorldPosition(new Vector3());

/** Every number the pose leaves on the bones: each bone's turn, and the hips' place. */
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

/** A hand-set pose: one whole pose, the two sides not alike. */
const HAND_SET: SeatedReference = {
  hipsTurn: 4,
  hipsTilt: 3,
  chestTurn: -6,
  chestTilt: -4,
  backRound: 8,
  shoulderLeft: 7,
  shoulderRight: -3,
  elbowLeft: 16,
  elbowRight: -8,
  wristLeft: 6,
  wristRight: -5,
  headTurn: 9,
  headTilt: -5,
  headNod: 3,
  footLeft: 12,
  footRight: 4,
  heelLeft: 10,
  heelRight: 2,
};

describe('a seated pose with none of the optional inputs', () => {
  it('is the same to the last bit over 300 frames of a ride, whether the inputs are left out or given as nothing', () => {
    const a = rig();
    const b = rig();
    const c = rig();
    const poseA = createSeatedPose({ root: a.root }) as SeatedPose;
    const poseB = createSeatedPose({ root: b.root }) as SeatedPose;
    const poseC = createSeatedPose({ root: c.root }) as SeatedPose;
    let differing = 0;
    for (let frame = 0; frame < 300; frame += 1) {
      const machine = ride(frame);
      poseA.apply(bike(machine), 1 / 60);
      poseB.apply({ ...bike(machine), knees: [null, null], pose: null, feel: null }, 1 / 60);
      poseC.apply({ ...bike(machine), knees: null }, 1 / 60);
      const na = numbersOf(a);
      const nb = numbersOf(b);
      const nc = numbersOf(c);
      for (let k = 0; k < na.length; k += 1)
        if (!Object.is(na[k], nb[k]) || !Object.is(na[k], nc[k])) differing += 1;
      poseA.restore();
      poseB.restore();
      poseC.restore();
    }
    expect(differing).toBe(0);
    expect(poseB.kept).toBe(1);
    expect(Number.isNaN(poseB.kneeMiss[0]) && Number.isNaN(poseB.kneeMiss[1])).toBe(true);
  });
});

describe('knee spots', () => {
  /** Where the middle of a knee joint goes for a spot: half the knee's width out from it. */
  const half = (scale: number): number => SEATED.kneeHalf * 1.5 * scale; // (the body's head joint is 1.5 m over its ankles)

  for (const scale of [1, 1.25, 1.4]) {
    it(`rest each knee at its spot with the feet and the hands still on theirs, the rider ${String(scale)} times its size`, () => {
      const body = rig();
      body.root.scale.setScalar(scale);
      const seated = createSeatedPose({ root: body.root }) as SeatedPose;
      const machine: Machine = { at: new Vector3(3, 0, -2), leanDeg: 0, barsDeg: 0 };
      // Where the knees are with no spot: forward and a little out. A spot is then put where
      // the leg can bring its knee: the same knee turned in toward the machine's middle.
      const plain = bike(machine);
      seated.apply(plain, 1 / 60);
      const hipMiddle = worldOf(body.bone('LeftLeg')).add(worldOf(body.bone('RightLeg')));
      const ankles = [worldOf(body.bone('LeftFoot')), worldOf(body.bone('RightFoot'))];
      const kneesPlain = [worldOf(body.bone('LeftShin')), worldOf(body.bone('RightShin'))];
      const hipJoints = [worldOf(body.bone('LeftLeg')), worldOf(body.bone('RightLeg'))];
      seated.restore();
      const spots: [SeatedSpot, SeatedSpot] = [0, 1].map((side) => {
        const outward = side === 0 ? 1 : -1;
        const hip = hipJoints[side];
        const axis = ankles[side].clone().sub(hip).normalize();
        // the plain knee swung 25 degrees about the line from the hip to the ankle, inward
        const knee = kneesPlain[side]
          .clone()
          .sub(hip)
          .applyAxisAngle(axis, 25 * DEG * outward)
          .add(hip);
        return {
          position: knee.add(new Vector3(-outward * half(scale), 0, 0)),
          quaternion: new Quaternion(),
        };
      }) as [SeatedSpot, SeatedSpot];
      seated.apply({ ...plain, knees: spots }, 1 / 60);
      for (let side = 0; side < 2; side += 1) {
        const outward = side === 0 ? 1 : -1;
        const knee = worldOf(body.bone(side === 0 ? 'LeftShin' : 'RightShin'));
        const asked = spots[side].position.clone().add(new Vector3(outward * half(scale), 0, 0));
        expect(knee.distanceTo(asked)).toBeLessThan(1 * MM);
        expect(seated.kneeMiss[side]).toBeLessThan(1 * MM);
        // the knee moved: it is not where the plain pose had it
        expect(knee.distanceTo(kneesPlain[side])).toBeGreaterThan(40 * MM * scale);
      }
      // the feet and the hands on their spots, the hips on the seat
      for (let k = 0; k < 4; k += 1) expect(seated.miss[k]).toBeLessThan(1 * MM);
      expect(worldOf(body.bone('LeftFoot')).distanceTo(ankles[0])).toBeLessThan(0.01 * MM);
      expect(worldOf(body.bone('RightFoot')).distanceTo(ankles[1])).toBeLessThan(0.01 * MM);
      const middle = worldOf(body.bone('LeftLeg')).add(worldOf(body.bone('RightLeg')));
      expect(middle.distanceTo(hipMiddle)).toBeLessThan(0.01 * MM);
    });
  }

  it('keep a knee against the side of a spot its leg cannot bring it to, as near the spot as it can be, and say how far off', () => {
    const body = rig();
    const seated = createSeatedPose({ root: body.root }) as SeatedPose;
    const plain = bike({ at: new Vector3(), leanDeg: 0, barsDeg: 0 });
    // a spot far ahead on the left: out of the knee's circle; none on the right
    const far: SeatedSpot = { position: new Vector3(0.2, 0.9, 0.9), quaternion: new Quaternion() };
    seated.apply({ ...plain, knees: [far, null] }, 1 / 60);
    const hip = worldOf(body.bone('LeftLeg'));
    const knee = worldOf(body.bone('LeftShin'));
    const ankle = worldOf(body.bone('LeftFoot'));
    const asked = far.position.clone().add(new Vector3(SEATED.kneeHalf * 1.5, 0, 0));
    // the knee is as far from the middle as the spot asks (it lies against the same side) ...
    expect(Math.abs(knee.x - asked.x)).toBeLessThan(0.05 * MM);
    // ... and of every place on its circle about the hip-to-ankle line that is so, the nearest the spot
    const axis = ankle.clone().sub(hip).normalize();
    let nearest = Infinity;
    for (let k = 0; k < 36000; k += 1) {
      const tried = knee
        .clone()
        .sub(hip)
        .applyAxisAngle(axis, (k / 36000) * 2 * Math.PI)
        .add(hip);
      if (Math.abs(tried.x - asked.x) < 0.2 * MM)
        nearest = Math.min(nearest, tried.distanceTo(asked));
    }
    expect(seated.kneeMiss[0]).toBeGreaterThan(0.3);
    expect(Math.abs(seated.kneeMiss[0] - nearest)).toBeLessThan(0.3 * MM);
    expect(Math.abs(knee.distanceTo(asked) - seated.kneeMiss[0])).toBeLessThan(0.01 * MM);
    expect(Number.isNaN(seated.kneeMiss[1])).toBe(true);
    for (let k = 0; k < 4; k += 1) expect(seated.miss[k]).toBeLessThan(1 * MM);
  });
});

describe('a reference pose', () => {
  for (const scale of [1, 1.25, 1.4]) {
    it(`is followed with the hips on the seat, the bars in the palms and the soles on the rests, the rider ${String(scale)} times its size`, () => {
      const plain = rig();
      const posed = rig();
      plain.root.scale.setScalar(scale);
      posed.root.scale.setScalar(scale);
      const seatedPlain = createSeatedPose({ root: plain.root }) as SeatedPose;
      const seatedPosed = createSeatedPose({ root: posed.root }) as SeatedPose;
      const machine: Machine = { at: new Vector3(-1, 0, 4), leanDeg: 0, barsDeg: 0 };
      const spots = bike(machine);
      for (let frame = 0; frame < 90; frame += 1) {
        seatedPlain.restore();
        seatedPosed.restore();
        seatedPlain.apply(spots, 1 / 60);
        seatedPosed.apply({ ...spots, pose: HAND_SET }, 1 / 60);
      }
      // every hand and foot where the pose wants it, all of the pose in use
      for (let k = 0; k < 4; k += 1) expect(seatedPosed.miss[k]).toBeLessThan(1 * MM);
      expect(seatedPosed.kept).toBe(1);
      // the hips on the seat: the middle of the hip joints where it was
      const middleOf = (body: typeof plain): Vector3 =>
        worldOf(body.bone('LeftLeg'))
          .add(worldOf(body.bone('RightLeg')))
          .multiplyScalar(0.5);
      expect(middleOf(posed).distanceTo(middleOf(plain))).toBeLessThan(0.01 * MM);
      for (const [k, side] of ['Left', 'Right'].entries()) {
        // the bar in the palm: the wrist is as far from the grip as before (the hand has
        // turned about the bar), and the sole on the rest the same way
        const grip = spots.hands[k]?.position as Vector3;
        const rest = spots.feet[k]?.position as Vector3;
        const wristWas = worldOf(plain.bone(`${side}Hand`)).distanceTo(grip);
        const wristIs = worldOf(posed.bone(`${side}Hand`)).distanceTo(grip);
        expect(Math.abs(wristIs - wristWas)).toBeLessThan(0.05 * MM);
        const ankleWas = worldOf(plain.bone(`${side}Foot`)).distanceTo(rest);
        const ankleIs = worldOf(posed.bone(`${side}Foot`)).distanceTo(rest);
        expect(Math.abs(ankleIs - ankleWas)).toBeLessThan(0.05 * MM);
      }
      // and it is another pose: the chest turned to the right, the two elbows at different heights
      const line = worldOf(posed.bone('LeftArm')).sub(worldOf(posed.bone('RightArm')));
      const lineWas = worldOf(plain.bone('LeftArm')).sub(worldOf(plain.bone('RightArm')));
      expect(Math.abs(Math.atan2(lineWas.z, lineWas.x))).toBeLessThan(0.01 * DEG);
      expect(Math.atan2(line.z, line.x) / DEG).toBeGreaterThan(3);
      const elbows = worldOf(posed.bone('LeftForeArm')).y - worldOf(posed.bone('RightForeArm')).y;
      const elbowsWas =
        worldOf(plain.bone('LeftForeArm')).y - worldOf(plain.bone('RightForeArm')).y;
      expect(Math.abs(elbowsWas)).toBeLessThan(0.01 * MM);
      expect(Math.abs(elbows)).toBeGreaterThan(15 * MM * scale);
    });
  }

  it('leans the back further forward when asked, and the elbows bend more with the hands on the grips', () => {
    const plain = rig();
    const leaned = rig();
    const seatedPlain = createSeatedPose({ root: plain.root }) as SeatedPose;
    const seatedLeaned = createSeatedPose({ root: leaned.root }) as SeatedPose;
    const spots = bike({ at: new Vector3(), leanDeg: 0, barsDeg: 0 });
    for (let frame = 0; frame < 120; frame += 1) {
      seatedPlain.restore();
      seatedLeaned.restore();
      seatedPlain.apply(spots, 1 / 60);
      seatedLeaned.apply({ ...spots, pose: { lean: 12, backRound: 10 } }, 1 / 60);
    }
    const inside = (body: typeof plain): number => {
      const e = worldOf(body.bone('LeftForeArm'));
      const a = worldOf(body.bone('LeftArm')).sub(e);
      const c = worldOf(body.bone('LeftHand')).sub(e);
      return a.angleTo(c) / DEG;
    };
    expect(inside(plain) - inside(leaned)).toBeGreaterThan(8);
    for (let k = 0; k < 4; k += 1) expect(seatedLeaned.miss[k]).toBeLessThan(1 * MM);
    // the back is rounded: the chest is pitched further over the hips than before
    const pitch = (body: typeof plain, name: string): number => {
      const up = new Vector3(0, 1, 0).applyQuaternion(
        body.bone(name).getWorldQuaternion(new Quaternion()),
      );
      return Math.atan2(up.z, up.y) / DEG;
    };
    const curve = (body: typeof plain): number => pitch(body, 'Chest') - pitch(body, 'Hips');
    expect(curve(leaned) - curve(plain)).toBeGreaterThan(6);
  });

  it('gives way, never the grip: on bars a hand can hardly reach, the pose is taken back until it holds', () => {
    const plain = rig();
    const posed = rig();
    const seatedPlain = createSeatedPose({ root: plain.root }) as SeatedPose;
    const seatedPosed = createSeatedPose({ root: posed.root }) as SeatedPose;
    const spots = bike({ at: new Vector3(), leanDeg: 0, barsDeg: 0 });
    // the grips a long way ahead: the arms are out nearly straight at the most lean
    for (const grip of spots.hands) (grip as SeatedSpot).position.z += 0.46;
    const turned: SeatedReference = { chestTurn: 30, shoulderLeft: -20 };
    seatedPlain.apply(spots, 1 / 60);
    seatedPosed.apply({ ...spots, pose: turned }, 1 / 60);
    expect(seatedPosed.kept).toBeLessThan(1);
    for (let k = 0; k < 2; k += 1)
      expect(seatedPosed.miss[k]).toBeLessThanOrEqual(seatedPlain.miss[k] + 0.05 * MM);
  });

  it('is read back off the pose it made: the same amounts within a degree and a half', () => {
    const posed = rig();
    const seated = createSeatedPose({ root: posed.root }) as SeatedPose;
    const spots = bike({ at: new Vector3(2, 0, 1), leanDeg: 0, barsDeg: 0 });
    for (let frame = 0; frame < 60; frame += 1) {
      seated.restore();
      seated.apply({ ...spots, pose: HAND_SET }, 1 / 60);
    }
    // the frame as a take would store it: each joint against its parent
    const turns = new Map(posed.all.map((b) => [b.name, b.quaternion.clone()]));
    const read = readSeatedReference({
      root: rig().root,
      rotation: (name, out) => {
        const turn = turns.get(name);
        return turn === undefined ? null : out.copy(turn);
      },
    }) as SeatedReference;
    for (const key of SEATED_REFERENCE_KEYS)
      expect(Math.abs((read[key] ?? 0) - (HAND_SET[key] ?? 0)), key).toBeLessThan(1.5);
    // (how far the back leans is the machine's to decide: it is never read)
    expect(read.lean).toBeUndefined();
    // and a rider sat by the reading is the rider sat by the record, to a few millimetres
    const again = rig();
    const seatedAgain = createSeatedPose({ root: again.root }) as SeatedPose;
    for (let frame = 0; frame < 60; frame += 1) {
      seatedAgain.restore();
      seatedAgain.apply({ ...spots, pose: read }, 1 / 60);
    }
    for (const name of ['Head', 'LeftForeArm', 'RightForeArm', 'LeftArm', 'RightArm', 'Chest'])
      expect(worldOf(again.bone(name)).distanceTo(worldOf(posed.bone(name))), name).toBeLessThan(
        12 * MM,
      );
  });

  it('reads nothing from a body at rest but the stance itself, and nothing at all from a head by itself', () => {
    const head = new Group();
    const b = new Bone();
    b.name = 'head';
    head.add(b);
    expect(readSeatedReference({ root: head, rotation: () => null })).toBeNull();
    const read = readSeatedReference({ root: rig().root, rotation: () => null, facingDeg: 0 });
    expect(read).not.toBeNull();
    for (const key of ['hipsTurn', 'hipsTilt', 'chestTurn', 'chestTilt', 'headTurn'] as const)
      expect(Math.abs(read?.[key] ?? 1)).toBeLessThan(0.05);
  });
});

describe('the feel', () => {
  /** How far the shoulder line is tipped: the left shoulder lower is positive, degrees. */
  const shoulderTilt = (body: ReturnType<typeof rig>): number => {
    const line = worldOf(body.bone('LeftArm')).sub(worldOf(body.bone('RightArm')));
    return -Math.asin(line.y / line.length()) / DEG;
  };
  /** The angle inside an elbow, degrees: 180 is the arm out straight. */
  const elbow = (body: ReturnType<typeof rig>, side: string): number => {
    const e = worldOf(body.bone(`${side}ForeArm`));
    const a = worldOf(body.bone(`${side}Arm`)).sub(e);
    const c = worldOf(body.bone(`${side}Hand`)).sub(e);
    return a.angleTo(c) / DEG;
  };

  it('never moves a hand, a foot or the hips off its spot, over a ride with turns, braking and drive', () => {
    const bolted = rig();
    const sprung = rig();
    const seatedBolted = createSeatedPose({ root: bolted.root }) as SeatedPose;
    const seatedSprung = createSeatedPose({ root: sprung.root }) as SeatedPose;
    const feel: SeatedFeel = { mass: 58 };
    let worst = 0;
    let legsApart = 0;
    let moved = 0;
    for (let frame = 0; frame < 480; frame += 1) {
      const spots = bike(ride(frame));
      seatedBolted.restore();
      seatedSprung.restore();
      seatedBolted.apply(spots, 1 / 60);
      seatedSprung.apply({ ...spots, feel }, 1 / 60);
      for (let k = 0; k < 4; k += 1) worst = Math.max(worst, seatedSprung.miss[k]);
      for (const name of ['LeftLeg', 'RightLeg', 'LeftShin', 'RightShin', 'LeftFoot', 'RightFoot'])
        legsApart = Math.max(
          legsApart,
          worldOf(sprung.bone(name)).distanceTo(worldOf(bolted.bone(name))),
        );
      moved = Math.max(
        moved,
        worldOf(sprung.bone('Head')).distanceTo(worldOf(bolted.bone('Head'))),
      );
    }
    expect(worst).toBeLessThan(1 * MM);
    // the hips and the legs are the bolted rider's own: the feel is in the trunk, the head and the arms
    expect(legsApart).toBeLessThan(0.001 * MM);
    // and it is not the bolted rider: the head has been centimetres from where the direct pose has it
    expect(moved).toBeGreaterThan(20 * MM);
  });

  it('lags a sudden lean, passes its rest by a little, and comes to rest on the pose without it', () => {
    const bolted = rig();
    const sprung = rig();
    const seatedBolted = createSeatedPose({ root: bolted.root }) as SeatedPose;
    const seatedSprung = createSeatedPose({ root: sprung.root }) as SeatedPose;
    const tilts: number[] = [];
    let rest = 0;
    for (let frame = 0; frame < 360; frame += 1) {
      // upright for half a second, then leaned 20 degrees to the left and held
      const spots = bike({ at: new Vector3(), leanDeg: frame < 30 ? 0 : 20, barsDeg: 0 });
      seatedBolted.restore();
      seatedSprung.restore();
      seatedBolted.apply(spots, 1 / 60);
      seatedSprung.apply({ ...spots, feel: {} }, 1 / 60);
      tilts.push(shoulderTilt(sprung));
      rest = shoulderTilt(bolted);
    }
    // at rest the direct pose leans the chest 20 degrees with the seat and 6 more into the turn
    expect(rest).toBeGreaterThan(24);
    expect(rest).toBeLessThan(27);
    // the frame the seat leans, the chest is left behind: at least 8 degrees short of its rest
    expect(tilts[30]).toBeLessThan(rest - 8);
    // then it passes its rest: by more than 1 degree and less than 6
    const most = Math.max(...tilts);
    expect(most - rest).toBeGreaterThan(1);
    expect(most - rest).toBeLessThan(6);
    // and settles: within a quarter of a degree from 1.2 s after the lean, and on the bolted pose at the end
    for (let frame = 30 + 72; frame < 360; frame += 1)
      expect(Math.abs(tilts[frame] - rest)).toBeLessThan(0.25);
    for (const b of sprung.all)
      expect(b.quaternion.angleTo(bolted.bone(b.name).quaternion) / DEG).toBeLessThan(0.01);
  });

  it('is slower into a hold and out of it for a heavier rider', () => {
    const settle = (mass: number): number => {
      const body = rig();
      const seated = createSeatedPose({ root: body.root }) as SeatedPose;
      const tilts: number[] = [];
      for (let frame = 0; frame < 480; frame += 1) {
        const spots = bike({ at: new Vector3(), leanDeg: frame < 30 ? 0 : 20, barsDeg: 0 });
        seated.restore();
        seated.apply({ ...spots, feel: { mass } }, 1 / 60);
        tilts.push(shoulderTilt(body));
      }
      const rest = tilts[tilts.length - 1];
      let last = 30;
      for (let frame = 30; frame < 480; frame += 1)
        if (Math.abs(tilts[frame] - rest) > 0.5) last = frame;
      return (last - 30) / 60;
    };
    const light = settle(58);
    const heavy = settle(120);
    expect(light).toBeGreaterThan(0.3);
    expect(heavy).toBeGreaterThan(light * 1.25);
    expect(heavy).toBeLessThan(1.6);
  });

  it('lets the elbows give under braking and stretch under drive, the hands on the grips', () => {
    const body = rig();
    const seated = createSeatedPose({ root: body.root }) as SeatedPose;
    let z = 0;
    let speed = 20;
    let steady = 0;
    let braking = 180;
    let driving = 0;
    let worst = 0;
    for (let frame = 0; frame < 300; frame += 1) {
      const t = frame / 60;
      // steady for a second, braked at 7 m/s2 for a second, driven at 5 m/s2 for a second, steady
      const change = t < 1 ? 0 : t < 2 ? -7 : t < 3 ? 5 : 0;
      speed += change / 60;
      z += speed / 60;
      seated.restore();
      seated.apply(
        { ...bike({ at: new Vector3(0, 0, z), leanDeg: 0, barsDeg: 0 }), feel: {} },
        1 / 60,
      );
      const bend = elbow(body, 'Left');
      if (frame === 59) steady = bend;
      if (t >= 1 && t < 2) braking = Math.min(braking, bend);
      if (t >= 2 && t < 3) driving = Math.max(driving, bend);
      worst = Math.max(worst, seated.miss[0], seated.miss[1]);
    }
    expect(steady - braking).toBeGreaterThan(3);
    expect(driving - steady).toBeGreaterThan(2);
    expect(worst).toBeLessThan(1 * MM);
    // and at a steady speed again the arms are as they were
    expect(Math.abs(elbow(body, 'Left') - steady)).toBeLessThan(0.1);
  });

  it('follows the bars with the chest after them, and the head after the chest', () => {
    const body = rig();
    const seated = createSeatedPose({ root: body.root }) as SeatedPose;
    const heading = (name: string): number => {
      const forward = new Vector3(0, 0, 1).applyQuaternion(
        body.bone(name).getWorldQuaternion(new Quaternion()),
      );
      return Math.atan2(forward.x, forward.z) / DEG;
    };
    const chest: number[] = [];
    const head: number[] = [];
    for (let frame = 0; frame < 300; frame += 1) {
      // the bars turned 12 degrees to the left in a quarter of a second, from frame 30, and held
      const barsDeg = 12 * Math.min(1, Math.max(0, (frame - 30) / 15));
      const spots = bike({ at: new Vector3(), leanDeg: 0, barsDeg });
      seated.restore();
      seated.apply({ ...spots, feel: {} }, 1 / 60);
      chest.push(heading('Chest'));
      head.push(heading('Head'));
    }
    const half = (values: number[]): number => {
      const rest = values[values.length - 1];
      return values.findIndex((value, frame) => frame >= 30 && value - values[0] > rest / 2);
    };
    // the direct pose has the chest at its rest (half the bars' turn) the frame the bars stop,
    // frame 45; sprung, the chest is still more than a degree short of it then, and the head
    // is half way to its own rest later than the chest is to its
    expect(chest[299]).toBeGreaterThan(5.5);
    expect(chest[45]).toBeLessThan(chest[299] - 1);
    expect(half(chest)).toBeGreaterThan(38);
    expect(half(head)).toBeGreaterThan(half(chest) + 2);
    // both pass their rest and come back to it
    expect(Math.max(...chest)).toBeGreaterThan(chest[chest.length - 1] + 0.3);
    expect(Math.max(...head)).toBeGreaterThan(head[head.length - 1] + 0.3);
    expect(Math.abs(chest[299] - chest[240])).toBeLessThan(0.05);
  });

  it('states its numbers', () => {
    expect(SEATED_FEEL.trunkHz).toBe(1.5);
    expect(SEATED_FEEL.trunkDamping).toBe(0.5);
    expect(SEATED_FEEL.headHz).toBe(1);
    expect(SEATED_FEEL.headDamping).toBe(0.6);
  });
});
