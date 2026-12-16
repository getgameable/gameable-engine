/**
 * The feet's layer on a flat floor: a pose that has a sole under the floor has that foot
 * lifted onto it, the leg solved to the lifted foot, and nothing pops.
 */
import { Bone, Object3D, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { createFootPlant, type FootPlant } from './footPlant';

const THIGH = 0.42;
const SHIN = 0.42;
/** The ankle and the ball of the foot over the floor as the rig stands at rest, metres. */
const ANKLE = 0.08;
const BALL = 0.03;
const FOOT = 0.12;
/** A rig that stands at rest ON its floor: straight legs, the soles at 0. */
const HIPS_Y = THIGH + SHIN + ANKLE;

interface Leg {
  thigh: Bone;
  shin: Bone;
  foot: Bone;
  toe: Bone;
}

/**
 * A pelvis on two legs under a character object, standing at rest on its floor, with the
 * feet's layer on it.
 *
 * @param ground The ground's height everywhere, when it is not the character's own floor.
 * @returns The character, its hips, its legs and the layer.
 */
function standing(ground?: number): {
  character: Object3D;
  hips: Bone;
  legs: Leg[];
  plant: FootPlant;
} {
  const character = new Object3D();
  const root = new Object3D();
  character.add(root);
  const hips = new Bone();
  hips.name = 'Hips';
  hips.position.set(0, HIPS_Y, 0);
  root.add(hips);
  const legs = (['Left', 'Right'] as const).map((side, k) => {
    const thigh = new Bone();
    thigh.name = `${side}Leg`;
    thigh.position.set(k === 0 ? 0.1 : -0.1, 0, 0);
    const shin = new Bone();
    shin.name = `${side}Shin`;
    shin.position.set(0, -THIGH, 0);
    const foot = new Bone();
    foot.name = `${side}Foot`;
    foot.position.set(0, -SHIN, 0);
    const toe = new Bone();
    toe.name = `${side}ToeBase`;
    toe.position.set(0, BALL - ANKLE, FOOT);
    hips.add(thigh);
    thigh.add(shin);
    shin.add(foot);
    foot.add(toe);
    return { thigh, shin, foot, toe };
  });
  character.updateMatrixWorld(true);
  // (made while the rig stands at rest: the soles are read off it)
  const plant = createFootPlant({
    root,
    hips: 'Hips',
    legs: [
      { thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' },
      { thigh: 'RightLeg', shin: 'RightShin', foot: 'RightFoot', toe: 'RightToeBase' },
    ],
    ground: ground === undefined ? null : () => ground,
  });
  plant.on = true;
  return { character, hips, legs, plant };
}

const X = new Vector3(1, 0, 0);

/**
 * Pose a leg as a take would: the ankle at `(y, z)` under the hip joint, the knee forward,
 * the sole pitched heel up by `pitch` (turns about X only).
 *
 * @param leg The leg.
 * @param hipsY The hips' height.
 * @param y The ankle's height over the floor.
 * @param z The ankle ahead of (+) or behind the hips.
 * @param pitch How far the heel is up, radians.
 */
function poseLeg(leg: Leg, hipsY: number, y: number, z: number, pitch = 0): void {
  const ty = y - hipsY;
  const d = Math.min(Math.hypot(ty, z), (THIGH + SHIN) * 0.9999);
  const line = Math.atan2(-z, -ty);
  const atHip = Math.acos((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d));
  const knee = Math.PI - Math.acos((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN));
  const thigh = line - atHip;
  leg.thigh.quaternion.setFromAxisAngle(X, thigh);
  leg.shin.quaternion.setFromAxisAngle(X, knee);
  leg.foot.quaternion.setFromAxisAngle(X, -(thigh + knee) + pitch);
}

// A knee's bend, radians, as the bones have it.
const kneeOf = (leg: Leg): number => 2 * Math.acos(Math.min(1, Math.abs(leg.shin.quaternion.w)));

const DT = 1 / 60;
const world = new Vector3();
// A joint's height in the world.
const heightOf = (bone: Bone, character: Object3D): number => {
  character.updateMatrixWorld(true);
  return bone.getWorldPosition(world).y;
};

/** The ball of a foot is left alone this far under the floor; what is deeper is lifted by the rest. */
const GIVE = 0.025;

describe('createFootPlant on a flat floor', () => {
  it('lifts a foot the pose has deep under the floor up to 2.5 cm under it, the leg solved, the other left alone', () => {
    const { character, hips, legs, plant } = standing();
    const contacts = new Float32Array([1, 1]);
    // The hips 8 cm down, knees bent; the left foot posed 6 cm under the floor, the right on it.
    const pose = (): void => {
      hips.position.y = HIPS_Y - 0.08;
      poseLeg(legs[0], HIPS_Y - 0.08, ANKLE - 0.06, 0.05);
      poseLeg(legs[1], HIPS_Y - 0.08, ANKLE, -0.05);
    };
    pose();
    const kneeAsPosed = kneeOf(legs[0]);
    const rightAsPosed = legs[1].thigh.quaternion.clone();
    for (let f = 0; f < 60; f++) {
      plant.restore();
      pose();
      plant.update({ dt: DT, contacts, speed: 0, holdAtRest: true });
    }
    // 2.5 cm under and no deeper (it was 6)
    expect(heightOf(legs[0].toe, character)).toBeGreaterThan(BALL - GIVE - 0.001);
    expect(heightOf(legs[0].toe, character)).toBeLessThan(BALL - GIVE + 0.001);
    expect(plant.measures.lift[0]).toBeCloseTo(0.035, 3);
    // the leg took it: the knee bends further, the pelvis did not move
    expect(kneeOf(legs[0])).toBeGreaterThan(kneeAsPosed + 0.05);
    expect(plant.measures.pelvisDrop).toBe(0);
    // the foot that stands on the floor is not lifted, and its leg is as posed
    expect(plant.measures.lift[1]).toBe(0);
    expect(legs[1].thigh.quaternion.angleTo(rightAsPosed)).toBeLessThan(1e-6);
    expect(heightOf(legs[1].foot, character)).toBeCloseTo(ANKLE, 4);
  });

  it('never pulls a foot down that the pose has over the floor', () => {
    const { character, hips, legs, plant } = standing();
    const contacts = new Float32Array([1, 0]);
    for (let f = 0; f < 30; f++) {
      plant.restore();
      hips.position.y = HIPS_Y - 0.05;
      poseLeg(legs[0], HIPS_Y - 0.05, ANKLE + 0.02, 0);
      poseLeg(legs[1], HIPS_Y - 0.05, ANKLE + 0.15, 0.1);
      plant.update({ dt: DT, contacts, speed: 0, holdAtRest: true });
    }
    expect(plant.measures.lift[0]).toBe(0);
    expect(plant.measures.lift[1]).toBe(0);
    expect(heightOf(legs[0].foot, character)).toBeCloseTo(ANKLE + 0.02, 4);
  });

  it("leaves a walk's own landing alone: the heel 4 cm in the floor, the ball 2", () => {
    // A heel strike as a walk's takes have it under the reading the walk plays by: toes up
    // 10 degrees, the ankle 4 cm under where it stands at rest, the ball 2 cm under. The
    // leg is nearly straight there, and bends 3 degrees for every millimetre its foot is
    // lifted: nothing is lifted, nothing is solved, the leg is exactly as posed.
    const { character, hips, legs, plant } = standing();
    const contacts = new Float32Array([1, 1]);
    const pitch = -Math.asin(0.02 / FOOT);
    const pose = (): void => {
      hips.position.y = HIPS_Y - 0.1;
      poseLeg(legs[0], HIPS_Y - 0.1, ANKLE - 0.04, 0.2, pitch);
      poseLeg(legs[1], HIPS_Y - 0.1, ANKLE, -0.2);
    };
    pose();
    character.updateMatrixWorld(true);
    const ballAsPosed = heightOf(legs[0].toe, character);
    expect(ballAsPosed).toBeLessThan(BALL - 0.015);
    expect(ballAsPosed).toBeGreaterThan(BALL - GIVE);
    const thigh = legs[0].thigh.quaternion.clone();
    const shin = legs[0].shin.quaternion.clone();
    for (let f = 0; f < 30; f++) {
      plant.restore();
      pose();
      plant.update({ dt: DT, contacts, speed: 0, holdAtRest: true });
      expect(plant.measures.lift[0]).toBe(0);
    }
    expect(legs[0].thigh.quaternion.angleTo(thigh)).toBeLessThan(1e-6);
    expect(legs[0].shin.quaternion.angleTo(shin)).toBeLessThan(1e-6);
    expect(heightOf(legs[0].toe, character)).toBeCloseTo(ballAsPosed, 5);
  });

  it('brings up the ball of a foot pitched heel up, the sole still pitched', () => {
    const { character, hips, legs, plant } = standing();
    const contacts = new Float32Array([1, 1]);
    const pitch = Math.PI / 6;
    // The ankle at its height at rest, the sole pitched 30 degrees heel up about the ankle:
    // the ball goes 5.6 cm under the floor (a run's push-off under a floor read too high).
    for (let f = 0; f < 60; f++) {
      plant.restore();
      hips.position.y = HIPS_Y - 0.08;
      poseLeg(legs[0], HIPS_Y - 0.08, ANKLE, 0, pitch);
      poseLeg(legs[1], HIPS_Y - 0.08, ANKLE, 0);
      plant.update({ dt: DT, contacts, speed: 0, holdAtRest: true });
    }
    expect(heightOf(legs[0].toe, character)).toBeGreaterThan(BALL - GIVE - 0.001);
    expect(heightOf(legs[0].toe, character)).toBeLessThan(BALL - GIVE + 0.001);
    expect(heightOf(legs[0].foot, character) - heightOf(legs[0].toe, character)).toBeGreaterThan(
      ANKLE - BALL + 0.04,
    );
  });

  it('follows a landing that comes in low without a pop, and lets go as smoothly', () => {
    const { character, hips, legs, plant } = standing();
    const contacts = new Float32Array([1, 1]);
    let last = NaN;
    let worstStep = 0;
    let lowest = Infinity;
    // (a take has had the body for a while: the feet are known)
    for (let f = 0; f < 30; f++) {
      plant.restore();
      hips.position.y = HIPS_Y - 0.1;
      poseLeg(legs[0], HIPS_Y - 0.1, ANKLE + 0.1, 0.05);
      poseLeg(legs[1], HIPS_Y - 0.1, ANKLE, -0.05);
      plant.update({ dt: DT, contacts, speed: 0, holdAtRest: true });
    }
    // The left foot comes down from 10 cm over the floor to 7 cm under it and back up,
    // over a second: a blend carrying a landing through the floor.
    for (let f = 0; f < 60; f++) {
      const y = ANKLE + 0.1 - 0.17 * Math.sin((Math.PI * f) / 59);
      plant.restore();
      hips.position.y = HIPS_Y - 0.1;
      poseLeg(legs[0], HIPS_Y - 0.1, y, 0.05);
      poseLeg(legs[1], HIPS_Y - 0.1, ANKLE, -0.05);
      plant.update({ dt: DT, contacts, speed: 0, holdAtRest: true });
      const drawn = heightOf(legs[0].foot, character);
      lowest = Math.min(lowest, drawn);
      if (!Number.isNaN(last)) worstStep = Math.max(worstStep, Math.abs(drawn - last));
      last = drawn;
    }
    // it stops 2.5 cm under, and never moves faster than the pose itself did (9 mm a frame)
    expect(lowest).toBeGreaterThan(ANKLE - GIVE - 0.001);
    expect(lowest).toBeLessThan(ANKLE - GIVE + 0.001);
    expect(worstStep).toBeLessThan(0.0095);
  });

  it('eases in when the feet become known, and leaves an explicit clip as it is', () => {
    const { character, hips, legs, plant } = standing();
    const contacts = new Float32Array([1, 1]);
    // (6.5 cm under: 4 cm of it to lift)
    const pose = (): void => {
      hips.position.y = HIPS_Y - 0.08;
      poseLeg(legs[0], HIPS_Y - 0.08, ANKLE - 0.065, 0);
      poseLeg(legs[1], HIPS_Y - 0.08, ANKLE, 0);
    };
    // Nothing says where the feet are (an explicit clip has the body): the pose stands.
    for (let f = 0; f < 30; f++) {
      plant.restore();
      pose();
      plant.update({ dt: DT, contacts: null, speed: 0 });
    }
    expect(plant.measures.lift[0]).toBe(0);
    expect(heightOf(legs[0].foot, character)).toBeCloseTo(ANKLE - 0.065, 4);
    // A take takes the body: the foot comes up over a few frames, not in one.
    plant.restore();
    pose();
    plant.update({ dt: DT, contacts, speed: 0, holdAtRest: true });
    expect(plant.measures.lift[0]).toBeLessThan(0.008);
    for (let f = 0; f < 45; f++) {
      plant.restore();
      pose();
      plant.update({ dt: DT, contacts, speed: 0, holdAtRest: true });
    }
    expect(plant.measures.lift[0]).toBeGreaterThan(0.035);
    // The take lets the body go: the foot stays up while the body settles into its own
    // stance (a second and a half), then goes back to the pose as gently.
    for (let f = 0; f < 80; f++) {
      plant.restore();
      pose();
      plant.update({ dt: DT, contacts: null, speed: 0 });
    }
    expect(plant.measures.lift[0]).toBeGreaterThan(0.035);
    let last = plant.measures.lift[0];
    let worstStep = 0;
    for (let f = 0; f < 90; f++) {
      plant.restore();
      pose();
      plant.update({ dt: DT, contacts: null, speed: 0 });
      worstStep = Math.max(worstStep, Math.abs(plant.measures.lift[0] - last));
      last = plant.measures.lift[0];
    }
    expect(plant.measures.lift[0]).toBe(0);
    expect(worstStep).toBeLessThan(0.008);
  });

  it('lifts against the ground under the foot when that is not the floor the character stands on', () => {
    const { character, hips, legs, plant } = standing(0.1);
    const contacts = new Float32Array([1, 1]);
    for (let f = 0; f < 60; f++) {
      plant.restore();
      hips.position.y = HIPS_Y - 0.25;
      poseLeg(legs[0], HIPS_Y - 0.25, ANKLE - 0.055, 0);
      poseLeg(legs[1], HIPS_Y - 0.25, ANKLE, 0);
      plant.update({ dt: DT, contacts, speed: 0, holdAtRest: true });
    }
    // the ground is 10 cm up: the right foot on it, the left (posed 5.5 cm under its floor)
    // 2.5 cm under it
    expect(heightOf(legs[1].foot, character)).toBeCloseTo(0.1 + ANKLE, 3);
    expect(heightOf(legs[0].foot, character)).toBeCloseTo(0.1 + ANKLE - GIVE, 3);
  });
});

describe('createFootPlant: a hold the leg cannot reach', () => {
  it('lets go instead of sinking the body, and holds again at the next landing', () => {
    const { character, hips, legs, plant } = standing();
    const contacts = new Float32Array([1, 1]);
    const HIPS = HIPS_Y - 0.02;
    let deepest = 0;
    let heldAtEnd = 1;
    // The body travels on 60 cm while both feet go on reading as down and the pose keeps
    // them under the hips (a take that turned and stepped away over feet it calls planted):
    // the holds are left behind, on the long leash a standing body has.
    const frame = (speed: number): void => {
      character.position.z += speed * DT;
      plant.restore();
      hips.position.y = HIPS;
      poseLeg(legs[0], HIPS, ANKLE, 0.02);
      poseLeg(legs[1], HIPS, ANKLE, -0.02);
      plant.update({ dt: DT, contacts, speed, holdAtRest: true, maxPull: 0.45 });
      character.updateMatrixWorld(true);
      deepest = Math.max(deepest, plant.measures.pelvisDrop);
    };
    for (let f = 0; f < 20; f++) frame(0);
    const steps = plant.measures.steps;
    expect(steps).toBe(2);
    expect(plant.measures.held[0]).toBe(1);
    for (let f = 0; f < 60; f++) {
      frame(1);
      heldAtEnd = plant.measures.held[0];
    }
    // The pelvis gave 4 cm to the holds and no more (held to the end of their leash it
    // would have gone down 30), the holds let go, and no landing was said for it.
    expect(deepest).toBeLessThan(0.045);
    expect(deepest).toBeGreaterThan(0.02);
    expect(heldAtEnd).toBe(0);
    expect(plant.measures.steps).toBe(steps);
    // ... the feet back where the pose has them, the body back up
    for (let f = 0; f < 60; f++) frame(0);
    expect(plant.measures.pull[0]).toBeLessThan(0.002);
    expect(plant.measures.pelvisDrop).toBeLessThan(0.002);
    // The foot lifts and lands again: it is held again.
    contacts[0] = 0;
    for (let f = 0; f < 10; f++) frame(0);
    contacts[0] = 1;
    for (let f = 0; f < 10; f++) frame(0);
    expect(plant.measures.held[0]).toBe(1);
    expect(plant.measures.steps).toBe(steps + 1);
  });

  it('still gives the pelvis to the ground as far as a step down asks', () => {
    // The ground is 15 cm under the floor the character stands on: nothing is held, the
    // pelvis goes down for the legs to reach it, further than a hold is ever given.
    const { hips, legs, plant } = standing(-0.15);
    const contacts = new Float32Array([0, 0]);
    for (let f = 0; f < 60; f++) {
      plant.restore();
      hips.position.y = HIPS_Y - 0.02;
      poseLeg(legs[0], HIPS_Y - 0.02, ANKLE, 0);
      poseLeg(legs[1], HIPS_Y - 0.02, ANKLE, 0);
      plant.update({ dt: DT, contacts, speed: 0, holdAtRest: true });
    }
    expect(plant.measures.pelvisDrop).toBeGreaterThan(0.1);
  });
});

describe('createFootPlant: a foot in the air', () => {
  it('is not held, and no step is said, until it comes down; then it is held where it lands', () => {
    const steps: number[] = [];
    const { character, hips, legs, plant } = standing();
    // (the same layer, with its landings heard)
    const heard = createFootPlant({
      root: hips.parent as Object3D,
      hips: 'Hips',
      legs: [
        { thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' },
        { thigh: 'RightLeg', shin: 'RightShin', foot: 'RightFoot', toe: 'RightToeBase' },
      ],
      onStep: (leg) => steps.push(leg),
    });
    plant.on = false;
    heard.on = true;
    const contacts = new Float32Array([1, 1]);
    const HIPS = HIPS_Y - 0.06;
    const at = new Vector3();
    // Both feet read as down from the first frame (a search jumped, mid-stride, to a take
    // that stands on both), but the pose still has the left foot 12 cm up, swinging
    // forward; it comes down over a fifth of a second. The body walks on at 0.5 m/s, and
    // from its landing the take carries the foot back under the hips at four fifths of
    // that (a take whose foot slips: left to the pose it would slide 5 cm in half a second).
    const leftAt = (f: number): { y: number; z: number } => {
      const down = Math.min(1, Math.max(0, (f - 30) / 12));
      const back = Math.max(0, f - 42) * 0.4 * DT;
      return { y: ANKLE + 0.12 * (1 - down), z: -0.1 + Math.min(f, 42) * 0.005 - back };
    };
    const frame = (f: number): void => {
      character.position.z += 0.5 * DT;
      heard.restore();
      hips.position.y = HIPS;
      const left = leftAt(f);
      poseLeg(legs[0], HIPS, left.y, left.z);
      poseLeg(legs[1], HIPS, ANKLE, 0);
      // (the leash a take's feet are given)
      heard.update({ dt: DT, contacts, speed: 0.5, holdAtRest: true, maxPull: 0.3 });
      character.updateMatrixWorld(true);
    };
    for (let f = 0; f < 30; f++) {
      frame(f);
      // in the air: not held, not pulled, drawn exactly where the pose has it
      expect(heard.measures.held[0]).toBe(0);
      expect(heard.measures.pull[0]).toBe(0);
      expect(heightOf(legs[0].foot, character)).toBeCloseTo(ANKLE + 0.12, 4);
    }
    // the right foot, on the floor, landed at once; the left has said nothing
    expect(steps).toEqual([1]);
    let landedAt = -1;
    let before = NaN;
    let worstStep = 0;
    for (let f = 30; f < 50; f++) {
      frame(f);
      const y = heightOf(legs[0].foot, character);
      if (!Number.isNaN(before)) worstStep = Math.max(worstStep, Math.abs(y - before));
      before = y;
      if (landedAt < 0 && heard.measures.held[0] === 1) landedAt = f;
    }
    // It landed once the sole was within 2.5 cm of the floor (10 cm of its 12 down: frame
    // 40) and is held, its one step said, once it has come to rest (frame 42, where the
    // pose stops carrying it forward); nothing snapped on the way (the pose's own 1 cm a frame).
    expect(landedAt).toBeGreaterThanOrEqual(42);
    expect(landedAt).toBeLessThanOrEqual(44);
    expect(steps).toEqual([1, 0]);
    expect(worstStep).toBeLessThan(0.0105);
    // Held where it came down: the body walks on 25 cm, the foot stays (the ball of it
    // within a centimetre over the ground, where the pose alone would have slid it 5).
    legs[0].toe.getWorldPosition(at);
    const z0 = at.z;
    for (let f = 50; f < 80; f++) frame(f);
    legs[0].toe.getWorldPosition(at);
    expect(Math.abs(at.z - z0)).toBeLessThan(0.01);
    expect(heard.measures.held[0]).toBe(1);
  });

  it('keeps a held foot held as its sole rises at the end of its stance', () => {
    const { hips, legs, plant } = standing();
    const contacts = new Float32Array([1, 1]);
    const HIPS = HIPS_Y - 0.06;
    for (let f = 0; f < 60; f++) {
      // landed on the floor; from frame 20 the whole foot rises 5 cm while it still reads
      // as down (a push-off as the takes have it): only a landing waits for the floor
      const rise = 0.05 * Math.min(1, Math.max(0, (f - 20) / 20));
      plant.restore();
      hips.position.y = HIPS;
      poseLeg(legs[0], HIPS, ANKLE + rise, 0);
      poseLeg(legs[1], HIPS, ANKLE, 0);
      plant.update({ dt: DT, contacts, speed: 0, holdAtRest: true });
      expect(plant.measures.held[0]).toBe(1);
    }
    expect(plant.measures.steps).toBe(2);
  });
});

describe('createFootPlant: a foot that comes down while the pose is carried between two takes', () => {
  // The body walks at 1.2 m/s. Both feet are read as down; the pose still has the left foot
  // going forward over the ground at 0.6 m/s for a quarter of a second (the blend between
  // two takes carrying it), then standing where it got to.
  const run = (carried: boolean | undefined): { travel: number; held: number; pull: number } => {
    const { character, hips, legs, plant } = standing();
    const contacts = new Float32Array([1, 1]);
    const HIPS = HIPS_Y - 0.1;
    const at = new Vector3();
    let z0 = NaN;
    let travel = 0;
    for (let f = 0; f < 21; f++) {
      character.position.z += 1.2 * DT;
      plant.restore();
      hips.position.y = HIPS;
      const glide = Math.min(f, 15) * 0.6 * DT;
      poseLeg(legs[0], HIPS, ANKLE, 0.15 + glide - f * 1.2 * DT);
      poseLeg(legs[1], HIPS, ANKLE, 0);
      plant.update(
        carried === undefined
          ? { dt: DT, contacts, speed: 1.2, holdAtRest: true, maxPull: 0.3 }
          : { dt: DT, contacts, speed: 1.2, holdAtRest: true, maxPull: 0.3, carried },
      );
      character.updateMatrixWorld(true);
      legs[0].toe.getWorldPosition(at);
      if (f === 0) z0 = at.z;
      travel = Math.max(travel, Math.abs(at.z - z0));
    }
    return { travel, held: plant.measures.held[0], pull: plant.measures.pull[0] };
  };

  it('goes on with the pose until the pose stands, as before, when nothing says it is carried', () => {
    const plain = run(undefined);
    const no = run(false);
    // the foot travels the pose's own 15 cm over the floor before it is held
    expect(plain.travel).toBeGreaterThan(0.12);
    expect(plain.held).toBe(1);
    expect(no.travel).toBe(plain.travel);
    expect(no.pull).toBe(plain.pull);
  });

  it('is held from where it lands when the pose is carried: the leg takes the difference', () => {
    const { travel, held, pull } = run(true);
    expect(held).toBe(1);
    expect(travel).toBeLessThan(0.01);
    // the pose went on 15 cm; the hold has the foot that far behind it, inside its leash
    expect(pull).toBeGreaterThan(0.13);
    expect(pull).toBeLessThan(0.17);
  });
});

describe('createFootPlant: a step is said when the foot has come to rest', () => {
  // The body walks at 1.2 m/s with both feet read as down from the first frame. The pose
  // still has the left foot going forward over the ground at 0.6 m/s for `glide` frames
  // (a take states a contact before the foot stands), then standing; `lift`: the frame
  // the take lifts the left foot again.
  const walk = (glide: number, lift = Infinity) => {
    const { character, hips, legs, plant } = standing();
    const said: number[] = [];
    let now = 0;
    const heard = createFootPlant({
      root: hips.parent as Object3D,
      hips: 'Hips',
      legs: [
        { thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' },
        { thigh: 'RightLeg', shin: 'RightShin', foot: 'RightFoot', toe: 'RightToeBase' },
      ],
      onStep: (leg) => {
        if (leg === 0) said.push(now);
      },
    });
    plant.on = false;
    heard.on = true;
    const contacts = new Float32Array([1, 1]);
    const HIPS = HIPS_Y - 0.1;
    const heldAt: number[] = [];
    let pullWhileGoing = 0;
    for (let f = 0; f < 21; f++) {
      now = f;
      character.position.z += 1.2 * DT;
      heard.restore();
      hips.position.y = HIPS;
      contacts[0] = f >= lift ? 0 : 1;
      poseLeg(legs[0], HIPS, ANKLE, 0.15 + Math.min(f, glide) * 0.6 * DT - f * 1.2 * DT);
      poseLeg(legs[1], HIPS, ANKLE, 0);
      heard.update({ dt: DT, contacts, speed: 1.2, holdAtRest: true, maxPull: 0.3 });
      if (heard.measures.held[0] === 1) heldAt.push(f);
      else pullWhileGoing = Math.max(pullWhileGoing, heard.measures.pull[0]);
    }
    return { said, heldAt, pullWhileGoing, steps: heard.measures.steps };
  };

  it('not when its contact begins: the foot goes with the pose until it stands, then it is held and said', () => {
    const { said, heldAt, pullWhileGoing } = walk(8);
    // (the pose's foot stands from frame 8; the layer sees it at rest a frame later)
    expect(said).toHaveLength(1);
    expect(said[0]).toBeGreaterThanOrEqual(8);
    expect(said[0]).toBeLessThanOrEqual(10);
    expect(heldAt[0]).toBe(said[0]);
    // until then it was drawn where the pose had it
    expect(pullWhileGoing).toBeLessThan(1e-6);
  });

  it('a foot that never rests is said when its wait runs out, a quarter of a second', () => {
    const { said, heldAt } = walk(100);
    expect(said).toHaveLength(1);
    expect(said[0]).toBeGreaterThanOrEqual(14);
    expect(said[0]).toBeLessThanOrEqual(16);
    expect(heldAt[0]).toBe(said[0]);
  });

  it('a foot that lifts before it came to rest is said as it lifts: no landing goes unsaid', () => {
    const { said, heldAt } = walk(100, 6);
    expect(said).toEqual([6]);
    expect(heldAt).toHaveLength(0);
  });
});

describe('createFootPlant: the heel at a landing, an option that is off', () => {
  // A heel strike as a walk's takes can have it: toes up 10 degrees, the ankle 4 cm under
  // where it stands at rest (the ball 2 cm under), the leg nearly straight; the other foot
  // behind, on the floor.
  const pitch = -Math.asin(0.02 / FOOT);
  const HIPS = HIPS_Y - 0.1;
  // The heel's pad against the floor: on the sole, a third of the foot's length behind the ankle.
  const padUnderAnkle = new Vector3(0, -ANKLE, -0.35 * FOOT).applyAxisAngle(X, pitch).y;
  const padOf = (leg: Leg, character: Object3D): number =>
    heightOf(leg.foot, character) + padUnderAnkle;
  // (as posed it is 4.6 cm in the floor)
  const DEPTH = -(ANKLE - 0.04 + padUnderAnkle);
  const landing = (heel?: 'as-posed' | 'knee' | 'shared' | 'step') => {
    const made = standing();
    if (heel !== undefined) made.plant.heel = heel;
    const contacts = new Float32Array([1, 1]);
    const pose = (): void => {
      made.hips.position.y = HIPS;
      poseLeg(made.legs[0], HIPS, ANKLE - 0.04, 0.2, pitch);
      poseLeg(made.legs[1], HIPS, ANKLE, -0.2);
    };
    pose();
    const kneeAsPosed = kneeOf(made.legs[0]);
    const thighAsPosed = made.legs[0].thigh.quaternion.clone();
    for (let f = 0; f < 60; f++) {
      made.plant.restore();
      pose();
      made.plant.update({ dt: DT, contacts, speed: 0, holdAtRest: true });
    }
    return { ...made, kneeAsPosed, thighAsPosed };
  };

  it('is off unless asked: the landing is left exactly as the take has it', () => {
    const { character, hips, legs, plant, thighAsPosed } = landing();
    expect(plant.heel).toBe('as-posed');
    expect(plant.measures.lift[0]).toBe(0);
    expect(plant.measures.pelvisRise).toBe(0);
    expect(plant.measures.pelvisDrop).toBe(0);
    expect(hips.position.y).toBe(HIPS);
    expect(legs[0].thigh.quaternion.angleTo(thighAsPosed)).toBe(0);
    expect(DEPTH).toBeGreaterThan(0.045);
    expect(padOf(legs[0], character)).toBeCloseTo(-DEPTH, 4);
  });

  it("'knee': the heel's pad stands on the floor, the knee takes all of it, the hips stay", () => {
    const { character, hips, legs, plant, kneeAsPosed } = landing('knee');
    expect(padOf(legs[0], character)).toBeGreaterThan(-0.001);
    expect(padOf(legs[0], character)).toBeLessThan(0.001);
    expect(plant.measures.lift[0]).toBeCloseTo(DEPTH, 4);
    expect(hips.position.y).toBe(HIPS);
    expect(plant.measures.pelvisRise).toBe(0);
    // the leg pays for it: over 15 degrees more bend for under 5 cm (a straighter leg, more)
    expect(kneeOf(legs[0]) - kneeAsPosed).toBeGreaterThan((15 * Math.PI) / 180);
    // the foot behind is where it was posed
    expect(heightOf(legs[1].foot, character)).toBeCloseTo(ANKLE, 4);
  });

  it("'shared': the pelvis comes up by half of it, the other leg reaches down, the knee bends less", () => {
    const knee = landing('knee');
    const { character, hips, legs, plant, kneeAsPosed } = landing('shared');
    expect(padOf(legs[0], character)).toBeGreaterThan(-0.001);
    expect(padOf(legs[0], character)).toBeLessThan(0.001);
    expect(plant.measures.pelvisRise).toBeCloseTo(0.5 * DEPTH, 4);
    expect(hips.position.y).toBeCloseTo(HIPS + 0.5 * DEPTH, 4);
    // the other foot stays on the floor where the pose had it: its leg reached down
    expect(heightOf(legs[1].foot, character)).toBeCloseTo(ANKLE, 3);
    // and the landing knee bends less than when it takes all of it, more than as posed
    expect(kneeOf(legs[0])).toBeLessThan(kneeOf(knee.legs[0]) - 0.05);
    expect(kneeOf(legs[0])).toBeGreaterThan(kneeAsPosed + 0.05);
  });

  it("'step': the foot is set down further out, the leg as long as it can be, the hips stay", () => {
    const knee = landing('knee');
    const posed = landing();
    const { character, hips, legs, plant, kneeAsPosed } = landing('step');
    const at = new Vector3();
    const was = new Vector3();
    legs[0].foot.getWorldPosition(at);
    posed.legs[0].foot.getWorldPosition(was);
    expect(padOf(legs[0], character)).toBeGreaterThan(-0.001);
    expect(padOf(legs[0], character)).toBeLessThan(0.001);
    expect(hips.position.y).toBe(HIPS);
    expect(plant.measures.pelvisRise).toBe(0);
    // the step is longer: over 5 cm further from the hip for under 5 cm of heel
    expect(at.z - was.z).toBeGreaterThan(0.05);
    expect(Math.abs(at.x - was.x)).toBeLessThan(0.002);
    // the knee is spared: no more bend than a leg at its reach has (under 12 degrees), far
    // less than when the knee takes all of it
    expect(kneeOf(legs[0])).toBeLessThan(Math.max(kneeAsPosed, (12 * Math.PI) / 180));
    expect(kneeOf(legs[0])).toBeLessThan(kneeOf(knee.legs[0]) - 0.15);
    // the foot behind is where it was posed
    expect(heightOf(legs[1].foot, character)).toBeCloseTo(ANKLE, 3);
  });
});
