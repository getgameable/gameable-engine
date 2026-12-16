import { Bone, Matrix4, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';

import { createLimbHold, SOMA_HOLD_LIMBS, type HoldLimb, type LimbHold } from './limbHold';

const DT = 1 / 60;
const DEG = Math.PI / 180;
const EASE_IN = 0.12;
const EASE_OUT = 0.18;
/** The arm's and the leg's bone lengths, metres. */
const ARM = 0.28;
const FOREARM = 0.26;
const THIGH = 0.42;
const SHIN = 0.42;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

/** How the "mixer" poses the limbs each frame, degrees. */
interface Pose {
  /** How far the arms hang down from straight out sideways. */
  hang: number;
  /** The elbows' bend (forward); negative is past straight, the wrong way. */
  elbow: number;
  /** The thighs' lift forward, and the knees' bend. */
  thigh: number;
  knee: number;
}

interface Stage {
  character: Object3D;
  root: Object3D;
  bones: Map<string, Bone>;
  hold: LimbHold;
  pose: Pose;
  /** The bone of a name. */
  bone: (name: string) => Bone;
  /** The quaternion the mixer gives a bone under the pose in force. */
  posed: (name: string) => Quaternion;
  /** One frame: the layer's restore, the mixer, the layer's update. */
  frame: () => void;
  /** Frames until so many seconds have passed. */
  run: (seconds: number) => void;
  /** A bone's place in the world. */
  at: (name: string) => Vector3;
  /** A point given in the rig's own frame, in the world. */
  world: (x: number, y: number, z: number) => Vector3;
}

/**
 * A small character somewhere in the world (moved, turned, and scaled when asked), its arms
 * held out sideways at rest, under a limb hold; with a stand-in for the mixer.
 *
 * @param limbs The limbs the layer takes.
 * @param scale The character's size.
 * @returns The stage.
 */
function stage(limbs: readonly HoldLimb[] = SOMA_HOLD_LIMBS, scale = 1): Stage {
  const character = new Object3D();
  character.position.set(3, 0.5, -2);
  character.quaternion.setFromAxisAngle(Y, 40 * DEG);
  character.scale.setScalar(scale);
  const root = new Object3D();
  character.add(root);
  const bones = new Map<string, Bone>();
  const make = (name: string, parent: Object3D, x: number, y: number, z: number): Bone => {
    const b = new Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    bones.set(name, b);
    return b;
  };
  const hips = make('Hips', root, 0, 0.9, 0);
  const spine = make('Spine1', hips, 0, 0.15, 0);
  const chest = make('Chest', spine, 0, 0.2, 0);
  for (const [side, x] of [
    ['Left', 1],
    ['Right', -1],
  ] as const) {
    const shoulder = make(`${side}Shoulder`, chest, 0.05 * x, 0.15, 0);
    const arm = make(`${side}Arm`, shoulder, 0.12 * x, 0, 0);
    const forearm = make(`${side}ForeArm`, arm, ARM * x, 0, 0);
    make(`${side}Hand`, forearm, FOREARM * x, 0, 0);
    const thigh = make(`${side}Leg`, hips, 0.1 * x, 0, 0);
    const shin = make(`${side}Shin`, thigh, 0, -THIGH, 0);
    make(`${side}Foot`, shin, 0, -SHIN, 0);
  }
  // The layer is made with the rig at rest.
  const hold = createLimbHold({ root, limbs, easeIn: EASE_IN, easeOut: EASE_OUT });
  hold.on = true;
  const pose: Pose = { hang: 70, elbow: 40, thigh: 20, knee: 30 };
  const bone = (name: string): Bone => bones.get(name) as Bone;
  const posed = (name: string): Quaternion => {
    const q = new Quaternion();
    const sign = name.startsWith('Left') ? 1 : -1;
    // the arm hangs down and a little out; the forearm folds forward; the thigh lifts
    // forward and the knee bends back under it
    if (name.endsWith('ForeArm')) q.setFromAxisAngle(Y, -sign * pose.elbow * DEG);
    else if (name.endsWith('Arm')) q.setFromAxisAngle(Z, -sign * pose.hang * DEG);
    else if (name.endsWith('Leg')) q.setFromAxisAngle(X, -pose.thigh * DEG);
    else if (name.endsWith('Shin')) q.setFromAxisAngle(X, pose.knee * DEG);
    else if (name === 'Spine1') q.setFromAxisAngle(Y, 10 * DEG);
    return q;
  };
  const frame = (): void => {
    hold.restore();
    for (const [name, b] of bones) b.quaternion.copy(posed(name));
    hold.update(DT);
  };
  const run = (seconds: number): void => {
    for (let i = 0; i < Math.round(seconds / DT); i++) frame();
  };
  const at = (name: string): Vector3 => {
    character.updateMatrixWorld(true);
    return bone(name).getWorldPosition(new Vector3());
  };
  const world = (x: number, y: number, z: number): Vector3 => {
    character.updateMatrixWorld(true);
    return root.localToWorld(new Vector3(x, y, z));
  };
  return { character, root, bones, hold, pose, bone, posed, frame, run, at, world };
}

/**
 * A point the left hand can reach: off the left shoulder, given in the rig's own frame.
 *
 * @param s The stage.
 * @param x To the character's left of the shoulder.
 * @param y Over it.
 * @param z Ahead of it.
 * @returns The point, in the world.
 */
function offShoulder(s: Stage, x: number, y: number, z: number): Vector3 {
  const shoulder = s.root.worldToLocal(s.at('LeftArm'));
  return s.world(shoulder.x + x, shoulder.y + y, shoulder.z + z);
}

/**
 * Whether every bone holds exactly what the mixer gave it.
 *
 * @param s The stage.
 * @returns True when no bone was written by the layer.
 */
function untouched(s: Stage): boolean {
  for (const [name, b] of s.bones) if (!b.quaternion.equals(s.posed(name))) return false;
  return true;
}

/**
 * The elbow's bend about the forearm's own hinge in this rig (its local Y): degrees, positive
 * forward (the right way) for the arm of that side.
 *
 * @param s The stage.
 * @param side Which arm.
 * @returns The bend, and how far the forearm's turn is from a pure hinge turn (0 is pure).
 */
function elbow(s: Stage, side: 'Left' | 'Right'): { bend: number; offHinge: number } {
  const q = s.bone(`${side}ForeArm`).quaternion;
  const sign = side === 'Left' ? -1 : 1;
  return { bend: (sign * 2 * Math.atan2(q.y, q.w)) / DEG, offHinge: Math.hypot(q.x, q.z) };
}

describe('SOMA_HOLD_LIMBS', () => {
  it('numbers the hands, then the feet, left before right', () => {
    expect(SOMA_HOLD_LIMBS.map((limb) => limb.end)).toEqual([
      'LeftHand',
      'RightHand',
      'LeftFoot',
      'RightFoot',
    ]);
    expect(SOMA_HOLD_LIMBS[0]).toMatchObject({ upper: 'LeftArm', lower: 'LeftForeArm' });
    expect(SOMA_HOLD_LIMBS[3]).toMatchObject({ upper: 'RightLeg', lower: 'RightShin' });
  });
});

describe('createLimbHold', () => {
  it('is off by default, and on with no hold it leaves every bone untouched to the bit', () => {
    const s = stage();
    s.hold.on = false;
    const point = offShoulder(s, 0.1, -0.2, 0.3);
    s.hold.hold(0, point.x, point.y, point.z);
    s.run(0.5);
    expect(untouched(s)).toBe(true);
    expect(s.hold.measures.weight[0]).toBe(0);
    // made off:
    expect(createLimbHold({ root: s.root, limbs: SOMA_HOLD_LIMBS }).on).toBe(false);
    // switched on: the hold asked for while it was off is forgotten, and nothing is written
    s.hold.on = true;
    for (let i = 0; i < 60; i++) {
      s.pose.elbow = 40 + 30 * Math.sin(i / 10);
      s.frame();
      expect(untouched(s)).toBe(true);
    }
    expect([...s.hold.measures.weight]).toEqual([0, 0, 0, 0]);
    expect([...s.hold.measures.pull]).toEqual([0, 0, 0, 0]);
  });

  it.each([1, 1.3])(
    'holds a hand on a point in the world within a millimetre, the character moved, turned and sized %s',
    (scale) => {
      const s = stage(SOMA_HOLD_LIMBS, scale);
      s.run(0.5);
      const from = s.at('LeftHand');
      const point = offShoulder(s, 0.1, -0.2, 0.3);
      expect(from.distanceTo(point)).toBeGreaterThan(0.15);
      s.hold.hold(0, point.x, point.y, point.z);
      s.run(EASE_IN + 2 * DT);
      expect(s.at('LeftHand').distanceTo(point)).toBeLessThan(0.001);
      expect(s.hold.measures.weight[0]).toBe(1);
      expect(s.hold.measures.error[0]).toBeLessThan(0.001);
      expect(s.hold.measures.pull[0]).toBeCloseTo(from.distanceTo(point), 3);
      // it stays there as the pose underneath moves, and the other limbs are the mixer's
      for (let i = 0; i < 60; i++) {
        s.pose.hang = 70 + 15 * Math.sin(i / 8);
        s.frame();
        expect(s.at('LeftHand').distanceTo(point)).toBeLessThan(0.001);
      }
      for (const name of ['RightArm', 'RightForeArm', 'RightHand', 'LeftLeg', 'LeftShin', 'Spine1'])
        expect(s.bone(name).quaternion.equals(s.posed(name))).toBe(true);
      // endOf says where the hand is
      const out = s.hold.endOf(0, new Float32Array(3));
      expect(new Vector3(out[0], out[1], out[2]).distanceTo(s.at('LeftHand'))).toBeLessThan(1e-5);
    },
  );

  it('eases a hold in without a pop: every frame a small step nearer the point', () => {
    const s = stage();
    s.run(0.5);
    const point = offShoulder(s, 0.1, -0.2, 0.3);
    let before = s.at('LeftHand');
    const whole = before.distanceTo(point);
    s.hold.hold(0, point.x, point.y, point.z);
    const steps: number[] = [];
    let weight = 0;
    for (let i = 0; i < 12; i++) {
      s.frame();
      const now = s.at('LeftHand');
      steps.push(now.distanceTo(before));
      // nearer the point than the frame before, or there
      expect(now.distanceTo(point)).toBeLessThanOrEqual(before.distanceTo(point) + 1e-6);
      expect(s.hold.measures.weight[0]).toBeGreaterThanOrEqual(weight);
      weight = s.hold.measures.weight[0];
      before = now;
    }
    // the first step is a few per cent of the way, and no step is more than an eased move's fastest
    expect(steps[0]).toBeLessThan(0.06 * whole);
    expect(Math.max(...steps)).toBeLessThan((1.6 * whole * DT) / EASE_IN);
    expect(before.distanceTo(point)).toBeLessThan(0.001);
  });

  it('begins a hold asked at once at its full weight: the hand is on the point from the first update', () => {
    const s = stage();
    s.run(0.5);
    // a point a hair from where the hand is drawn (a floor it has just reached)
    const own = s.at('LeftHand');
    const point = own.clone();
    point.y += 0.004;
    s.hold.hold(0, point.x, point.y, point.z, null, true);
    s.frame();
    expect(s.hold.measures.weight[0]).toBe(1);
    expect(s.at('LeftHand').distanceTo(point)).toBeLessThan(0.001);
    // an eased hold asked the same way is not there yet
    const eased = stage();
    eased.run(0.5);
    const far = offShoulder(eased, 0.1, -0.2, 0.3);
    eased.hold.hold(0, far.x, far.y, far.z);
    eased.frame();
    expect(eased.hold.measures.weight[0]).toBeLessThan(0.2);
    // a limb a hold has just let go is drawn away from its pose: asked at once it is eased
    // in all the same, and does not jump to the new point
    const freed = stage();
    freed.run(0.5);
    const held = offShoulder(freed, 0.1, -0.2, 0.3);
    freed.hold.hold(0, held.x, held.y, held.z);
    freed.run(0.5);
    freed.hold.release(0);
    freed.frame();
    const drawn = freed.at('LeftHand');
    const next = offShoulder(freed, 0.25, -0.1, 0.1);
    freed.hold.hold(0, next.x, next.y, next.z, null, true);
    freed.frame();
    expect(freed.hold.measures.weight[0]).toBeLessThan(1);
    expect(freed.at('LeftHand').distanceTo(drawn)).toBeLessThan(0.05);
  });

  it('keeps a limb at rest over a height from the first update, in height only', () => {
    const s = stage();
    s.run(0.5);
    // the pose has the hand 5 cm under a floor: a hold to the floor straight over it
    const own = s.at('LeftHand');
    const floor = own.y + 0.05;
    s.hold.hold(0, own.x, floor, own.z);
    s.hold.keepOver(0, floor);
    s.frame();
    const drawn = s.at('LeftHand');
    expect(drawn.y).toBeGreaterThan(floor - 0.001);
    expect(Math.hypot(drawn.x - own.x, drawn.z - own.z)).toBeLessThan(0.002);
    // without it the same hold is eased: after one update the hand is still under the floor
    const eased = stage();
    eased.run(0.5);
    eased.hold.hold(0, own.x, floor, own.z);
    eased.frame();
    expect(eased.at('LeftHand').y).toBeLessThan(floor - 0.04);
    // and it is forgotten when the limb is at rest again: the next hold is eased as ever
    s.run(0.3);
    s.hold.release(0);
    s.run(EASE_OUT + 0.1);
    expect(s.hold.measures.weight[0]).toBe(0);
    s.hold.hold(0, own.x, floor, own.z);
    s.frame();
    expect(s.at('LeftHand').y).toBeLessThan(floor - 0.04);
  });

  it('keeps a limb a hold has just let go over a height without a step, while its pose sinks under it', () => {
    /**
     * A hand held on a floor, let go while the pose takes it down through the floor, and
     * from then on only kept out of it (a hold to the floor straight over where the pose
     * has the hand), as a get-up does at a push-off.
     *
     * @param keep Whether the height is kept (`fresh`: only for a hold begun at rest).
     * @returns The lowest the hand went against the floor, and its largest step in a frame.
     */
    const pushOff = (keep: 'no' | 'yes' | 'fresh'): { lowest: number; step: number } => {
      const s = stage();
      const twin = stage();
      s.pose.hang = twin.pose.hang = 40;
      s.run(0.5);
      twin.run(0.5);
      const planted = s.at('LeftHand');
      const floor = planted.y - 0.01;
      s.hold.hold(0, planted.x, planted.y, planted.z);
      s.run(0.3);
      s.hold.release(0);
      let lowest = Infinity;
      let step = 0;
      let before = s.at('LeftHand');
      for (let i = 0; i < 30; i++) {
        // the pose takes the hand down, well under the floor
        s.pose.hang = twin.pose.hang = Math.min(75, 40 + i * 3.5);
        twin.frame();
        const posed = twin.at('LeftHand');
        if (posed.y < floor) {
          s.hold.hold(0, posed.x, floor, posed.z);
          if (keep !== 'no') s.hold.keepOver(0, floor, keep === 'fresh');
        }
        s.frame();
        const now = s.at('LeftHand');
        lowest = Math.min(lowest, now.y - floor);
        step = Math.max(step, now.distanceTo(before));
        before = now;
      }
      return { lowest, step };
    };
    const eased = pushOff('no');
    const kept = pushOff('yes');
    const fresh = pushOff('fresh');
    // eased as every hold, the hand dips well under the floor for a moment
    expect(eased.lowest).toBeLessThan(-0.02);
    // kept over it, it never does, and it moves no further in a frame than it did eased
    expect(kept.lowest).toBeGreaterThan(-0.001);
    expect(kept.step).toBeLessThanOrEqual(eased.step + 1e-6);
    // kept only for a hold begun at rest, a limb just let go is eased exactly as before
    expect(fresh.lowest).toBeCloseTo(eased.lowest, 9);
    expect(fresh.step).toBeCloseTo(eased.step, 9);
  });

  it('begins a hold exactly as the pose stands: the elbow does not jump, learnt hinge or not', () => {
    for (const learn of [0, 2]) {
      // (not learnt: the hinge the layer starts from is 45 degrees off this rig's own)
      const s = stage();
      s.run(learn);
      s.frame();
      const own = s.at('LeftHand');
      let before = s.at('LeftForeArm');
      s.hold.hold(0, own.x, own.y, own.z);
      const steps: number[] = [];
      for (let i = 0; i < 30; i++) {
        s.frame();
        const now = s.at('LeftForeArm');
        steps.push(now.distanceTo(before));
        before = now;
        expect(s.at('LeftHand').distanceTo(own)).toBeLessThan(0.001);
      }
      expect(steps[0]).toBeLessThan(0.001);
      expect(Math.max(...steps)).toBeLessThan(0.004);
    }
  });

  it('reaches as far as the arm goes for a point out of reach, and says how far short', () => {
    const s = stage();
    s.run(0.5);
    const point = offShoulder(s, 0.6, 0.9, 1.2);
    s.hold.hold(0, point.x, point.y, point.z);
    s.run(0.5);
    const shoulder = s.at('LeftArm');
    const hand = s.at('LeftHand');
    const reach = hand.distanceTo(shoulder);
    // the arm is as straight as it is let, and points at the point
    expect(reach).toBeGreaterThan((ARM + FOREARM) * 0.994);
    expect(reach).toBeLessThanOrEqual((ARM + FOREARM) * 0.9951);
    const to = point.clone().sub(shoulder).normalize();
    expect(hand.clone().sub(shoulder).normalize().dot(to)).toBeGreaterThan(0.99999);
    // the measure is the gap left
    const gap = point.distanceTo(shoulder) - reach;
    expect(gap).toBeGreaterThan(1);
    expect(s.hold.measures.error[0]).toBeCloseTo(gap, 3);
    for (const b of s.bones.values())
      expect(
        Number.isFinite(b.quaternion.x + b.quaternion.y + b.quaternion.z + b.quaternion.w),
      ).toBe(true);
    // a point that is not a number is not taken: the hold stays where it was
    s.hold.hold(0, NaN, 0, 0);
    s.frame();
    expect(s.hold.measures.error[0]).toBeCloseTo(gap, 3);
  });

  it('bends the elbow about its own hinge, the way the pose bends it', () => {
    const s = stage();
    // two seconds of a clearly bent arm: the hinge is learnt
    s.run(2);
    expect(elbow(s, 'Left').bend).toBeCloseTo(40, 3);
    for (const [x, y, z] of [
      [0.1, -0.2, 0.3],
      [-0.15, -0.1, 0.25],
      [0.2, -0.35, 0.05],
      [0.05, 0.1, 0.2],
    ]) {
      const point = offShoulder(s, x, y, z);
      s.hold.hold(0, point.x, point.y, point.z);
      s.run(0.5);
      expect(s.at('LeftHand').distanceTo(point)).toBeLessThan(0.001);
      // the forearm turned about its hinge alone (the upper arm took the roll), forward
      const solved = elbow(s, 'Left');
      expect(solved.offHinge).toBeLessThan(0.01);
      expect(solved.bend).toBeGreaterThan(5);
      expect(solved.bend).toBeLessThan(175);
    }
    // the right arm, mirrored: its own hinge, its own way
    const right = s.world(-0.3, 1.1, 0.3);
    s.hold.hold(1, right.x, right.y, right.z);
    s.run(0.5);
    expect(s.at('RightHand').distanceTo(right)).toBeLessThan(0.001);
    expect(elbow(s, 'Right').offHinge).toBeLessThan(0.01);
    expect(elbow(s, 'Right').bend).toBeGreaterThan(5);
  });

  it('moves the elbow steadily while the point wanders all round the shoulder and the pose moves', () => {
    const s = stage();
    s.run(2);
    const shoulder = s.root.worldToLocal(s.at('LeftArm'));
    const reach = new Vector3();
    const aim = new Vector3();
    let before = s.at('LeftForeArm');
    let worstStep = 0;
    let worstBend = Infinity;
    let worstOffHinge = 0;
    let worstError = 0;
    let alongHinge = 1;
    let counted = 0;
    let skip = 60;
    for (let i = 0; i < 6000; i++) {
      const t = i * DT;
      // the pose: the arm swings, the elbow works
      s.pose.hang = 70 + 15 * Math.sin(t * 3);
      s.pose.elbow = 30 + 25 * Math.sin(t * 2.1);
      // the point: every direction off the shoulder, 20 to 50 cm away, up to 0.7 m/s
      const r = 0.35 + 0.15 * Math.sin(t * 0.9);
      const az = t * 1.3;
      const el = 1.4 * Math.sin(t * 0.37);
      aim.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
      const point = s.world(shoulder.x + r * aim.x, shoulder.y + r * aim.y, shoulder.z + r * aim.z);
      s.hold.hold(0, point.x, point.y, point.z);
      // where the pose itself reaches, and its elbow's hinge, in the rig's frame
      s.hold.restore();
      for (const [name, b] of s.bones) b.quaternion.copy(s.posed(name));
      reach
        .copy(s.root.worldToLocal(s.at('LeftHand')))
        .sub(shoulder)
        .normalize();
      const hinge = new Vector3(0, -1, 0).applyQuaternion(s.posed('LeftArm'));
      hinge.applyQuaternion(s.posed('Spine1'));
      s.frame();
      const now = s.at('LeftForeArm');
      // (A point straight behind the pose's own reach has no steady answer: left out, with
      // the frames it takes to come back from it.)
      if (reach.dot(aim) < Math.cos(150 * DEG)) skip = 3;
      skip -= 1;
      if (skip < 0) {
        counted += 1;
        worstStep = Math.max(worstStep, now.distanceTo(before));
        worstBend = Math.min(worstBend, elbow(s, 'Left').bend);
        worstOffHinge = Math.max(worstOffHinge, elbow(s, 'Left').offHinge);
        worstError = Math.max(worstError, s.at('LeftHand').distanceTo(point));
        alongHinge = Math.min(alongHinge, 1 - Math.abs(aim.dot(hinge)));
      }
      before = now;
    }
    expect(counted).toBeGreaterThan(4500);
    // the point passed within a few degrees of the elbow's own hinge (across the chest) ...
    expect(alongHinge).toBeLessThan(0.01);
    // ... and no frame whipped the elbow round: it moves about as fast as the point does
    expect(worstStep).toBeLessThan(0.03);
    // the hand on its point, the elbow bent forward about its hinge, every frame
    expect(worstError).toBeLessThan(0.001);
    expect(worstBend).toBeGreaterThan(0);
    expect(worstOffHinge).toBeLessThan(0.02);
  });

  it('bends a straight arm the way an elbow goes: back and down, before any pose has said', () => {
    for (const hang of [80, 5]) {
      // an arm that hangs, and one held out sideways; never bent
      const s = stage();
      s.pose.hang = hang;
      s.pose.elbow = 0;
      s.run(0.5);
      const shoulder = s.root.worldToLocal(s.at('LeftArm'));
      // a point ahead of the body, nearer the shoulder than the arm is long
      const point = s.world(shoulder.x + 0.1, shoulder.y - 0.1, shoulder.z + 0.3);
      s.hold.hold(0, point.x, point.y, point.z);
      s.run(0.5);
      expect(s.at('LeftHand').distanceTo(point)).toBeLessThan(0.001);
      // the elbow, off the line from the shoulder to the hand, in the rig's own frame
      const hand = s.root.worldToLocal(s.at('LeftHand'));
      const joint = s.root.worldToLocal(s.at('LeftForeArm'));
      const line = hand.clone().sub(shoulder).normalize();
      const off = joint.clone().sub(shoulder);
      off.addScaledVector(line, -off.dot(line));
      expect(off.length()).toBeGreaterThan(0.1);
      // back and down
      expect(off.normalize().dot(new Vector3(0, -1, -1).normalize())).toBeGreaterThan(0.5);
    }
  });

  it('keeps the hinge it learnt when the arm straightens, and turns an elbow bent past straight the right way', () => {
    const s = stage();
    s.run(2);
    // the pose now reads the elbow 10 degrees past straight (as a take's read can for a few frames)
    s.pose.elbow = -10;
    s.run(0.2);
    expect(untouched(s)).toBe(true);
    const point = offShoulder(s, 0.1, -0.2, 0.3);
    s.hold.hold(0, point.x, point.y, point.z);
    s.run(0.5);
    // held: the elbow bends forward about the hinge it learnt, the hand on its point
    expect(s.at('LeftHand').distanceTo(point)).toBeLessThan(0.001);
    expect(elbow(s, 'Left').bend).toBeGreaterThan(5);
    expect(elbow(s, 'Left').offHinge).toBeLessThan(0.01);
    // A point where the pose's own hand is: the hand stays, the elbow is turned the right
    // way by as much, and it goes across in small steps (in one frame it would jump 4 cm).
    const s2 = stage();
    s2.run(2);
    s2.pose.elbow = -10;
    s2.run(0.2);
    const own = s2.at('LeftHand');
    let before = s2.at('LeftForeArm');
    const wrongWay = before.clone();
    s2.hold.hold(0, own.x, own.y, own.z);
    const steps: number[] = [];
    for (let i = 0; i < 30; i++) {
      s2.frame();
      const now = s2.at('LeftForeArm');
      steps.push(now.distanceTo(before));
      before = now;
      // (through the straight arm, which is half a millimetre longer)
      expect(s2.at('LeftHand').distanceTo(own)).toBeLessThan(0.003);
    }
    expect(s2.at('LeftHand').distanceTo(own)).toBeLessThan(0.001);
    expect(elbow(s2, 'Left').bend).toBeCloseTo(10, 0);
    expect(before.distanceTo(wrongWay)).toBeGreaterThan(0.04);
    expect(steps[0]).toBeLessThan(0.004);
    expect(Math.max(...steps)).toBeLessThan(0.012);
    // and let go: back to the pose as it reads, again in small steps
    s2.hold.release(0);
    for (let i = 0; i < Math.round(EASE_OUT / DT) + 1; i++) {
      s2.frame();
      const now = s2.at('LeftForeArm');
      expect(now.distanceTo(before)).toBeLessThan(0.012);
      before = now;
    }
    expect(untouched(s2)).toBe(true);
  });

  it('lets go without a pop: back at the pose within the ease out, then writes nothing', () => {
    const s = stage();
    s.run(0.5);
    const point = offShoulder(s, 0.1, -0.2, 0.3);
    s.hold.hold(0, point.x, point.y, point.z);
    s.run(0.5);
    const held = s.at('LeftHand');
    s.hold.restore();
    // (the layer's writing taken off: where the pose itself has the hand)
    const home = s.at('LeftHand');
    const whole = home.distanceTo(held);
    s.frame();
    s.hold.release(0);
    let before = s.at('LeftHand');
    const steps: number[] = [];
    for (let i = 0; i < Math.round(EASE_OUT / DT) + 1; i++) {
      s.frame();
      const now = s.at('LeftHand');
      steps.push(now.distanceTo(before));
      expect(now.distanceTo(home)).toBeLessThanOrEqual(before.distanceTo(home) + 1e-6);
      before = now;
    }
    // never dropped in one frame
    expect(steps[0]).toBeLessThan(0.05 * whole);
    expect(Math.max(...steps)).toBeLessThan((1.6 * whole * DT) / EASE_OUT);
    // back, and the bones are the mixer's to the bit from then on
    expect(untouched(s)).toBe(true);
    expect(s.hold.measures.weight[0]).toBe(0);
    expect(s.hold.measures.pull[0]).toBe(0);
    s.run(0.2);
    expect(untouched(s)).toBe(true);
    // a release of a limb nothing holds does nothing
    s.hold.release(0);
    s.hold.release(7);
    s.frame();
    expect(untouched(s)).toBe(true);
  });

  it('takes a limb again while its last hold eases out, from where the ease has it', () => {
    const s = stage();
    s.run(0.5);
    const point = offShoulder(s, 0.1, -0.2, 0.3);
    const other = offShoulder(s, 0.2, -0.1, 0.25);
    s.hold.hold(0, point.x, point.y, point.z);
    s.run(0.5);
    s.hold.release(0);
    for (let i = 0; i < 4; i++) s.frame();
    const weight = s.hold.measures.weight[0];
    expect(weight).toBeGreaterThan(0.3);
    expect(weight).toBeLessThan(1);
    // held again, on another point: no step back to the pose, no snap to the new point
    let before = s.at('LeftHand');
    const startsAt = before.clone();
    s.hold.hold(0, other.x, other.y, other.z);
    let worst = 0;
    for (let i = 0; i < 10; i++) {
      s.frame();
      const now = s.at('LeftHand');
      worst = Math.max(worst, now.distanceTo(before));
      expect(now.distanceTo(other)).toBeLessThanOrEqual(before.distanceTo(other) + 1e-6);
      // the weight goes on from where it was, never from nothing
      expect(s.hold.measures.weight[0]).toBeGreaterThanOrEqual(weight);
      if (i === 0) expect(now.distanceTo(startsAt)).toBeLessThan(0.06 * startsAt.distanceTo(other));
      before = now;
    }
    expect(worst).toBeLessThan((1.6 * startsAt.distanceTo(other) * DT) / EASE_IN);
    expect(before.distanceTo(other)).toBeLessThan(0.001);
    expect(s.hold.measures.weight[0]).toBe(1);
  });

  it('puts the pose back before the mixer runs again, and leaves a bone something else changed', () => {
    const s = stage();
    s.run(0.5);
    const point = offShoulder(s, 0.1, -0.2, 0.3);
    s.hold.hold(0, point.x, point.y, point.z);
    s.run(0.5);
    for (const name of ['LeftArm', 'LeftForeArm', 'LeftHand'])
      expect(s.bone(name).quaternion.equals(s.posed(name))).toBe(false);
    // something else writes the forearm after the layer
    const later = new Quaternion().setFromAxisAngle(Z, 0.3);
    s.bone('LeftForeArm').quaternion.copy(later);
    s.hold.restore();
    expect(s.bone('LeftArm').quaternion.equals(s.posed('LeftArm'))).toBe(true);
    expect(s.bone('LeftHand').quaternion.equals(s.posed('LeftHand'))).toBe(true);
    expect(s.bone('LeftForeArm').quaternion.equals(later)).toBe(true);
  });

  it('holds a foot the same way: the ankle on its point, the knee bent forward', () => {
    const s = stage();
    s.run(1);
    const hip = s.root.worldToLocal(s.at('LeftLeg'));
    // a step up ahead: 25 cm ahead of the hip, 50 cm under it
    const point = s.world(hip.x + 0.05, hip.y - 0.5, hip.z + 0.25);
    s.hold.hold(2, point.x, point.y, point.z);
    s.run(EASE_IN + 2 * DT);
    expect(s.at('LeftFoot').distanceTo(point)).toBeLessThan(0.001);
    expect(s.hold.measures.weight[2]).toBe(1);
    // the knee is ahead of the line from the hip to the ankle
    const foot = s.root.worldToLocal(s.at('LeftFoot'));
    const knee = s.root.worldToLocal(s.at('LeftShin'));
    const line = foot.clone().sub(hip).normalize();
    const off = knee.clone().sub(hip);
    off.addScaledVector(line, -off.dot(line));
    expect(off.z).toBeGreaterThan(0.05);
    // the shin turned about the knee's hinge alone (this rig's X), the right way
    const shin = s.bone('LeftShin').quaternion;
    expect(Math.hypot(shin.y, shin.z)).toBeLessThan(0.01);
    expect(shin.x * shin.w).toBeGreaterThan(0);
    // the arms and the other leg are the mixer's
    for (const name of ['LeftArm', 'LeftForeArm', 'RightLeg', 'RightShin'])
      expect(s.bone(name).quaternion.equals(s.posed(name))).toBe(true);
    // a straight leg that was never bent: the knee still goes forward
    const s2 = stage();
    s2.pose.thigh = 0;
    s2.pose.knee = 0;
    s2.run(0.2);
    const up = s2.world(hip.x, hip.y - 0.6, hip.z + 0.1);
    s2.hold.hold(2, up.x, up.y, up.z);
    s2.run(0.5);
    expect(s2.at('LeftFoot').distanceTo(up)).toBeLessThan(0.001);
    const knee2 = s2.root.worldToLocal(s2.at('LeftShin'));
    expect(knee2.z).toBeGreaterThan(hip.z + 0.1);
  });

  it("holds the end joint's rotation when one is given, and the pose's own when none is", () => {
    const s = stage();
    s.run(0.5);
    const point = offShoulder(s, 0.1, -0.2, 0.3);
    const turnOf = (name: string): Quaternion => {
      s.character.updateMatrixWorld(true);
      return s.bone(name).getWorldQuaternion(new Quaternion());
    };
    const own = turnOf('LeftHand');
    s.hold.hold(0, point.x, point.y, point.z);
    s.run(0.5);
    // no rotation given: the hand keeps the pose's own turn in the world, though the arm moved
    expect(turnOf('LeftHand').angleTo(own) / DEG).toBeLessThan(0.1);
    // a rotation given: eased to, never snapped to
    const flat = new Quaternion().setFromAxisAngle(new Vector3(1, 1, 0).normalize(), 1.2);
    s.hold.hold(0, point.x, point.y, point.z, [flat.x * 2, flat.y * 2, flat.z * 2, flat.w * 2]);
    let before = turnOf('LeftHand');
    let worst = 0;
    for (let i = 0; i < 12; i++) {
      s.frame();
      const now = turnOf('LeftHand');
      worst = Math.max(worst, now.angleTo(before));
      before = now;
    }
    expect(worst / DEG).toBeLessThan((1.6 * (own.angleTo(flat) / DEG) * DT) / EASE_IN);
    expect(before.angleTo(flat) / DEG).toBeLessThan(0.1);
    expect(s.at('LeftHand').distanceTo(point)).toBeLessThan(0.001);
    // let go: the rotation eases back with the place
    s.hold.release(0);
    s.run(EASE_OUT + 2 * DT);
    expect(untouched(s)).toBe(true);
  });

  it('keeps each limb its number when the rig lacks one, and never holds the missing one', () => {
    const limbs: HoldLimb[] = [
      { upper: 'LeftWing', lower: 'LeftWingTip', end: 'LeftFeather' },
      { upper: 'LeftArm', lower: 'LeftForeArm', end: 'LeftHand' },
      // not a chain: the hand is not the arm's child
      { upper: 'RightArm', lower: 'RightHand', end: 'RightForeArm' },
    ];
    const s = stage(limbs);
    s.run(0.3);
    const point = offShoulder(s, 0.1, -0.2, 0.3);
    s.hold.hold(0, point.x, point.y, point.z);
    s.hold.hold(2, point.x, point.y, point.z);
    s.hold.hold(1, point.x, point.y, point.z);
    s.hold.hold(-1, point.x, point.y, point.z);
    s.hold.hold(3, point.x, point.y, point.z);
    s.run(0.5);
    expect(s.at('LeftHand').distanceTo(point)).toBeLessThan(0.001);
    expect([...s.hold.measures.weight]).toEqual([0, 1, 0]);
    const out = new Float32Array([7, 8, 9]);
    expect([...s.hold.endOf(0, out)]).toEqual([7, 8, 9]);
    expect([...s.hold.endOf(5, out)]).toEqual([7, 8, 9]);
    s.hold.endOf(1, out);
    expect(new Vector3(out[0], out[1], out[2]).distanceTo(point)).toBeLessThan(0.001);
  });

  it('lets every hold go at once when the gate shuts or it is reset', () => {
    const s = stage();
    s.run(0.3);
    const point = offShoulder(s, 0.1, -0.2, 0.3);
    s.hold.hold(0, point.x, point.y, point.z);
    s.run(0.5);
    s.hold.gate = 0;
    s.frame();
    expect(untouched(s)).toBe(true);
    expect(s.hold.measures.weight[0]).toBe(0);
    s.hold.gate = 1;
    s.run(0.3);
    expect(untouched(s)).toBe(true);
    s.hold.hold(0, point.x, point.y, point.z);
    s.run(0.5);
    expect(untouched(s)).toBe(false);
    s.hold.reset();
    s.run(0.1);
    expect(untouched(s)).toBe(true);
  });

  it('makes nothing after construction: a thousand frames of holds, releases and restores', () => {
    const s = stage();
    s.run(0.3);
    const point = offShoulder(s, 0.1, -0.2, 0.3);
    const foot = s.world(0.15, 0.3, 0.3);
    const orient = new Float32Array([0, 0.6, 0, 0.8]);
    const out = new Float32Array(3);
    // Every typed array the layer could make goes through these constructors, and every copy
    // of a vector, a rotation or a matrix through `clone`: counted here. (A `new Vector3()`
    // written in the layer's own code cannot be counted from a test.)
    const made = { count: 0 };
    const kinds = ['Float32Array', 'Float64Array', 'Uint8Array', 'Int32Array', 'Array'] as const;
    for (const kind of kinds)
      vi.stubGlobal(
        kind,
        new Proxy(globalThis[kind], {
          construct(target, args: unknown[]) {
            made.count += 1;
            return Reflect.construct(target, args) as object;
          },
        }),
      );
    const clones = [
      vi.spyOn(Vector3.prototype, 'clone'),
      vi.spyOn(Quaternion.prototype, 'clone'),
      vi.spyOn(Matrix4.prototype, 'clone'),
    ];
    // (the count works: an array made here is seen)
    const probe = new Float32Array(1);
    const seen = made.count * probe.length;
    made.count = 0;
    try {
      for (let i = 0; i < 1000; i++) {
        s.hold.restore();
        if (i % 60 < 35) s.hold.hold(0, point.x + 0.001 * (i % 7), point.y, point.z, orient);
        else s.hold.release(0);
        if (i % 90 < 50) s.hold.hold(2, foot.x, foot.y, foot.z);
        else s.hold.release(2);
        s.hold.update(DT);
        s.hold.endOf(0, out);
      }
      for (const spy of clones) expect(spy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      for (const spy of clones) spy.mockRestore();
    }
    expect(seen).toBe(1);
    expect(made.count).toBe(0);
    expect(Number.isFinite(out[0] + out[1] + out[2])).toBe(true);
  });
});
