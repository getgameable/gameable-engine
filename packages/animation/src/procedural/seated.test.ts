import { Bone, Group, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  createSeatedPose,
  SEATED,
  seatedJointsFor,
  SOMA_SEATED_JOINTS,
  type SeatedSpot,
  type SeatedSpots,
} from './seated';

const DEG = Math.PI / 180;

/**
 * A small SOMA-shaped body at rest, standing on the rig's origin and facing +z: the trunk,
 * the neck and the head, both arms hanging with a hand of three knuckles and a finger each,
 * both legs with a foot and its ball.
 *
 * @param stance Degrees the whole body is turned at rest (a captured stance is not square).
 * @returns The rig root and its bones by name.
 */
function rig(stance = 0): { root: Group; bone: (name: string) => Bone } {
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
  world.rotation.y = stance * DEG;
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
    // The palm faces the body: the index finger to the front, the little finger behind.
    const index = add(`${side}HandIndex1`, hand, 0, -0.085, 0.03);
    const middle = add(`${side}HandMiddle1`, hand, 0, -0.09, 0.005);
    add(`${side}HandPinky1`, hand, 0, -0.08, -0.03);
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
  };
}

/**
 * A place in the world with a facing.
 *
 * @param x Where, x.
 * @param y Where, y.
 * @param z Where, z.
 * @returns The spot, facing +z.
 */
const spot = (x: number, y: number, z: number): SeatedSpot => ({
  position: new Vector3(x, y, z),
  quaternion: new Quaternion(),
});

/**
 * A motorbike's five spots, the seat at `seat`: the grips half a metre ahead at the seat's
 * height, the rests under the seat and a little behind.
 *
 * @param seat Where the seat is.
 * @param turn How the whole thing is turned.
 * @param bars Degrees the bars are turned to the left about up.
 * @returns The spots.
 */
function bike(seat: Vector3, turn = new Quaternion(), bars = 0): SeatedSpots {
  const at = (x: number, y: number, z: number, steer = 0): SeatedSpot => {
    const steered = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), steer * DEG);
    // The bars turn about a point 0.2 m ahead of the grips.
    const local = new Vector3(x, y, z - 0.7).applyQuaternion(steered).add(new Vector3(0, 0, 0.7));
    return {
      position: local.applyQuaternion(turn).add(seat),
      quaternion: new Quaternion().copy(turn).multiply(steered),
    };
  };
  return {
    seat: at(0, 0, 0),
    hands: [at(0.3, 0.02, 0.5, bars), at(-0.3, 0.02, 0.5, bars)],
    feet: [at(0.25, -0.45, -0.05), at(-0.25, -0.45, -0.05)],
  };
}

const worldOf = (bone: Object3D): Vector3 => bone.getWorldPosition(new Vector3());

describe('seatedJointsFor', () => {
  it('finds the names of a body it knows and nothing for a head by itself', () => {
    expect(seatedJointsFor(rig().root)).toBe(SOMA_SEATED_JOINTS);
    const head = new Group();
    const b = new Bone();
    b.name = 'head';
    head.add(b);
    expect(seatedJointsFor(head)).toBeNull();
    expect(createSeatedPose({ root: head })).toBeNull();
  });
});

describe('createSeatedPose', () => {
  it('sits the middle of the hip joints over the seat, the hip line square across it', () => {
    const { root, bone } = rig(12);
    const seated = createSeatedPose({ root });
    expect(seated).not.toBeNull();
    const spots = bike(new Vector3(0, 0.8, 0));
    seated?.apply(spots, 1 / 60);
    const l = worldOf(bone('LeftLeg'));
    const r = worldOf(bone('RightLeg'));
    const middle = l.clone().add(r).multiplyScalar(0.5);
    // head joint 1.58 over the ankles at 0.08: the rise is a share of 1.5 m
    const rise = 1.5 * SEATED.hipRise;
    expect(middle.x).toBeCloseTo(0, 4);
    expect(middle.y).toBeCloseTo(0.8 + rise, 3);
    expect(middle.z).toBeCloseTo(0, 3);
    // square across the seat although the stance was turned 12 degrees
    expect(l.z - r.z).toBeCloseTo(0, 4);
    expect(l.x).toBeGreaterThan(r.x);
  });

  it('holds both hands to the grips and both feet to the rests', () => {
    const { root, bone } = rig();
    const seated = createSeatedPose({ root });
    const spots = bike(new Vector3(0, 0.8, 0));
    seated?.apply(spots, 1 / 60);
    for (const value of seated?.miss ?? []) expect(value).toBeLessThan(0.002);
    // the bar lies in the palm: ahead of the wrist along the knuckles and under it
    for (const [side, grip] of [
      ['Left', spots.hands[0]],
      ['Right', spots.hands[1]],
    ] as const) {
      const wrist = worldOf(bone(`${side}Hand`));
      const knuckle = worldOf(bone(`${side}HandMiddle1`));
      const at = grip?.position ?? new Vector3();
      expect(knuckle.z).toBeGreaterThan(wrist.z);
      expect(wrist.y).toBeGreaterThan(at.y);
      expect(wrist.distanceTo(at)).toBeLessThan(0.09);
      // the finger closes down round the bar
      expect(worldOf(bone(`${side}HandMiddleEnd`)).y).toBeLessThan(knuckle.y);
    }
    // each sole on its rest: the ankle over it, the toes ahead and level
    for (const [side, rest] of [
      ['Left', spots.feet[0]],
      ['Right', spots.feet[1]],
    ] as const) {
      const ankle = worldOf(bone(`${side}Foot`));
      const ball = worldOf(bone(`${side}ToeBase`));
      const at = rest?.position ?? new Vector3();
      expect(ankle.y - at.y).toBeCloseTo(0.06 + SEATED.soleUnder * Math.hypot(0.06, 0.13), 3);
      expect(ball.z).toBeGreaterThan(ankle.z);
      expect(ball.x).toBeCloseTo(ankle.x, 3);
      expect(ankle.z).toBeLessThan(at.z);
      expect(ball.z).toBeGreaterThan(at.z);
    }
    // the knees are forward of the hips, the elbows below the shoulders
    expect(worldOf(bone('LeftShin')).z).toBeGreaterThan(worldOf(bone('LeftLeg')).z);
    expect(worldOf(bone('LeftForeArm')).y).toBeLessThan(worldOf(bone('LeftArm')).y);
  });

  it('leans the back forward only as far as the hands need', () => {
    const { root, bone } = rig();
    const seated = createSeatedPose({ root });
    seated?.apply(bike(new Vector3(0, 0.8, 0)), 1 / 60);
    const lean = seated?.lean ?? 0;
    expect(lean).toBeGreaterThan(SEATED.leanMin);
    expect(lean).toBeLessThan(SEATED.leanMax);
    // the shoulders are ahead of the hips; each arm uses the share of its length the pose allows
    const shoulder = worldOf(bone('LeftArm'));
    expect(shoulder.z).toBeGreaterThan(worldOf(bone('Hips')).z + 0.1);
    const reach = shoulder.distanceTo(worldOf(bone('LeftHand')));
    const length = Math.hypot(0.02, 0.28) + Math.hypot(0.26, 0.02);
    expect(reach / length).toBeGreaterThan(SEATED.reach - 0.02);
    expect(reach / length).toBeLessThan(SEATED.reach + 0.02);
    // with no grips the back is nearly upright and the arms are left alone
    const free = rig();
    const loose = createSeatedPose({ root: free.root });
    const before = free.bone('LeftArm').quaternion.clone();
    const spots = bike(new Vector3(0, 0.8, 0));
    loose?.apply({ seat: spots.seat, hands: [null, null], feet: spots.feet }, 1 / 60);
    expect(loose?.lean).toBeCloseTo(SEATED.leanFree, 6);
    expect(free.bone('LeftArm').quaternion.angleTo(before)).toBeLessThan(1e-6);
    expect(Number.isNaN(loose?.miss[0])).toBe(true);
  });

  it('lies back against a seat that leans back, the arms out straighter, hands still on the grips', () => {
    // A recumbent seat: its back leans 24 degrees, the grips ahead of it at chest height, the
    // rests far forward and low.
    const back = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -24 * DEG);
    const lying = (recline: number): SeatedSpots => ({
      seat: { position: new Vector3(0, 0.75, 0), quaternion: back.clone() },
      hands: [spot(0.25, 1.05, 0.4), spot(-0.25, 1.05, 0.4)],
      feet: [spot(0.25, 0.5, 0.75), spot(-0.25, 0.5, 0.75)],
      recline,
    });
    const chestOverHips = (recline: number): { z: number; miss: number } => {
      const { root, bone } = rig();
      const seated = createSeatedPose({ root });
      seated?.apply(lying(recline), 1 / 60);
      return {
        z: worldOf(bone('Chest')).z - worldOf(bone('Hips')).z,
        miss: Math.max(seated?.miss[0] ?? 1, seated?.miss[1] ?? 1),
      };
    };
    const upright = chestOverHips(0);
    const rested = chestOverHips(24 * DEG);
    // Told the seat leans back, she lies further back than when she is not told...
    expect(rested.z).toBeLessThan(upright.z - 0.03);
    // ... her chest behind her hips, and both hands still hold.
    expect(rested.z).toBeLessThan(0);
    expect(rested.miss).toBeLessThan(0.005);
    expect(upright.miss).toBeLessThan(0.005);
  });

  it('goes with the seat wherever it is and however it is turned', () => {
    const turn = new Quaternion()
      .setFromAxisAngle(new Vector3(0, 1, 0), 110 * DEG)
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -20 * DEG));
    const { root, bone } = rig();
    const seated = createSeatedPose({ root });
    const spots = bike(new Vector3(7, 0.9, -3), turn);
    seated?.apply(spots, 1 / 60);
    for (const value of seated?.miss ?? []) expect(value).toBeLessThan(0.002);
    // the head looks where the seat goes: its forward along the seat's, flat on the ground
    const ahead = new Vector3(0, 0, 1).applyQuaternion(
      bone('Head').getWorldQuaternion(new Quaternion()),
    );
    const forward = new Vector3(0, 0, 1).applyQuaternion(turn);
    forward.y = 0;
    forward.normalize();
    expect(ahead.x).toBeCloseTo(forward.x, 1);
    expect(ahead.z).toBeCloseTo(forward.z, 1);
    // and stays more level than the seat: its up is nearer the world's than the seat's is
    const headUp = new Vector3(0, 1, 0).applyQuaternion(
      bone('Head').getWorldQuaternion(new Quaternion()),
    );
    const seatUp = new Vector3(0, 1, 0).applyQuaternion(turn);
    expect(headUp.y).toBeGreaterThan(seatUp.y);
  });

  it('follows the bars as they turn, both hands still on them', () => {
    const { root, bone } = rig();
    const seated = createSeatedPose({ root });
    const straight = bike(new Vector3(0, 0.8, 0));
    seated?.apply(straight, 1 / 60);
    const before = worldOf(bone('LeftHand'));
    seated?.restore();
    const turned = bike(new Vector3(0, 0.8, 0), new Quaternion(), 14);
    seated?.apply(turned, 1 / 60);
    for (const value of seated?.miss ?? []) expect(value).toBeLessThan(0.002);
    const after = worldOf(bone('LeftHand'));
    // turned to the left, the left grip comes back toward the rider
    expect(after.z).toBeLessThan(before.z - 0.03);
    // and the head turns into the turn
    const ahead = new Vector3(0, 0, 1).applyQuaternion(
      bone('Head').getWorldQuaternion(new Quaternion()),
    );
    expect(ahead.x).toBeGreaterThan(0.1);
  });

  it('takes its writing off again, every bone as the animation left it', () => {
    const { root, bone } = rig();
    const seated = createSeatedPose({ root });
    // an animation's pose: the hips lower, an arm raised, a knee bent
    bone('Hips').position.set(0.02, 0.9, 0.01);
    bone('LeftArm').quaternion.setFromAxisAngle(new Vector3(0, 0, 1), 0.7);
    bone('RightShin').quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 0.4);
    const kept = new Map<string, { q: Quaternion; p: Vector3 }>();
    root.traverse((node) => {
      kept.set(node.name, { q: node.quaternion.clone(), p: node.position.clone() });
    });
    seated?.apply(bike(new Vector3(0, 0.8, 0)), 1 / 60);
    expect(
      bone('LeftArm').quaternion.angleTo(kept.get('LeftArm')?.q ?? new Quaternion()),
    ).toBeGreaterThan(0.1);
    seated?.restore();
    root.traverse((node) => {
      const was = kept.get(node.name);
      expect(node.quaternion.angleTo(was?.q ?? new Quaternion())).toBeLessThan(1e-9);
      expect(node.position.distanceTo(was?.p ?? new Vector3())).toBeLessThan(1e-9);
    });
  });

  it('says how far a hand is from a grip it cannot reach', () => {
    const { root } = rig();
    const seated = createSeatedPose({ root });
    const spots = bike(new Vector3(0, 0.8, 0));
    const far: SeatedSpots = {
      seat: spots.seat,
      hands: [spot(0.3, 0.8, 2.5), spots.hands[1]],
      feet: spots.feet,
    };
    seated?.apply(far, 1 / 60);
    expect(seated?.miss[0]).toBeGreaterThan(0.5);
  });
});
