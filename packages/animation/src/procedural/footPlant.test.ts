import { Bone, Object3D, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { createFootPlant, type FootGround } from './footPlant';

/** A leg's lengths and the ankle's height over the floor, metres. */
const THIGH = 0.42;
const SHIN = 0.42;
const ANKLE = 0.06;
const HIPS_Y = 0.8;
/** Half a step: the stance runs from this far ahead of the hips to this far behind. */
const REACH_Z = 0.25;

interface Leg {
  thigh: Bone;
  shin: Bone;
  foot: Bone;
  toe: Bone;
}

/**
 * A pelvis on two legs under a character object, feet on the floor.
 *
 * @returns The character (what the game moves), the rig root and the legs.
 */
function rig(): { character: Object3D; root: Object3D; hips: Bone; legs: Leg[] } {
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
    toe.position.set(0, -0.04, 0.12);
    hips.add(thigh);
    thigh.add(shin);
    shin.add(foot);
    foot.add(toe);
    return { thigh, shin, foot, toe };
  });
  return { character, root, hips, legs };
}

const X = new Vector3(1, 0, 0);

/**
 * Pose a leg as a clip would: the ankle at `(y, z)` under the hip joint, in the leg's own
 * plane, the knee forward and the sole flat (turns about X only).
 *
 * @param leg The leg.
 * @param y The ankle's height over the floor.
 * @param z The ankle's place ahead of (+) or behind the hips.
 */
function poseLeg(leg: Leg, y: number, z: number): void {
  const ty = y - HIPS_Y;
  const d = Math.min(Math.hypot(ty, z), (THIGH + SHIN) * 0.9999);
  const line = Math.atan2(-z, -ty);
  const atHip = Math.acos((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d));
  const knee = Math.PI - Math.acos((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN));
  const thigh = line - atHip;
  leg.thigh.quaternion.setFromAxisAngle(X, thigh);
  leg.shin.quaternion.setFromAxisAngle(X, knee);
  leg.foot.quaternion.setFromAxisAngle(X, -(thigh + knee));
}

/**
 * A gait in place: each foot is down for `duty` of the cycle, travelling back under the hips
 * at the speed the clip carries the body, then swings forward. The left foot lands at phase
 * 0, the right half a cycle later.
 *
 * @param legs The legs.
 * @param phase The cycle's phase, 0 to 1.
 * @param duty The share of the cycle a foot is down.
 * @param contacts Filled with each foot's contact (1 down, 0 up).
 */
function poseGait(legs: Leg[], phase: number, duty: number, contacts: Float32Array): void {
  for (let k = 0; k < 2; k++) {
    const p = (phase + (k === 0 ? 0 : 0.5)) % 1;
    if (p < duty) {
      poseLeg(legs[k], ANKLE, REACH_Z - (2 * REACH_Z * p) / duty);
      contacts[k] = 1;
    } else {
      const s = (p - duty) / (1 - duty);
      poseLeg(legs[k], ANKLE + 0.12 * Math.sin(Math.PI * s), -REACH_Z + 2 * REACH_Z * s);
      contacts[k] = 0;
    }
  }
}

interface Walked {
  /** The furthest a foot travelled over the ground during one stance, metres. */
  worstTravel: number;
  /** The furthest an ankle in its stance was from its height over the ground, metres. */
  worstHeight: number;
  /** The deepest the pelvis was lowered, metres. */
  deepestDrop: number;
  /** The steepest a foot in its stance was pitched, radians. */
  steepestPitch: number;
  steps: number;
  landings: number[];
}

/**
 * Walk the rig for a while and measure its feet in the world.
 *
 * @param options The run.
 * @param options.speed The character's speed over the ground, metres a second.
 * @param options.clipSpeed The speed the gait's feet carry the body at.
 * @param options.duty The share of the cycle a foot is down.
 * @param options.on Whether the feet's layer is on.
 * @param options.ground The ground, when it is not the flat floor.
 * @param options.floorAt The height of the floor under the character at `z` (its capsule's).
 * @param options.seconds How long.
 * @returns The measures.
 */
function walk(options: {
  speed: number;
  clipSpeed: number;
  duty: number;
  on: boolean;
  ground?: FootGround;
  floorAt?: (z: number) => number;
  seconds?: number;
}): Walked {
  const { character, root, legs } = rig();
  const landings: number[] = [];
  const plant = createFootPlant({
    root,
    hips: 'Hips',
    legs: [
      { thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' },
      { thigh: 'RightLeg', shin: 'RightShin', foot: 'RightFoot', toe: 'RightToeBase' },
    ],
    ground: options.ground ?? null,
    onStep: (leg) => landings.push(leg),
  });
  plant.on = options.on;
  const dt = 1 / 60;
  // The gait's cadence: a foot covers the stance's length at the clip's speed in `duty` of a cycle.
  const cycle = (2 * REACH_Z) / options.clipSpeed / options.duty;
  const contacts = new Float32Array(2);
  const context = { dt, contacts, speed: options.speed };
  const foot = new Vector3();
  const toe = new Vector3();
  const out: Walked = {
    worstTravel: 0,
    worstHeight: 0,
    deepestDrop: 0,
    steepestPitch: 0,
    steps: 0,
    landings,
  };
  const start = [new Vector3(), new Vector3()];
  const downFor = [0, 0];
  let phase = 0;
  const frames = Math.round((options.seconds ?? 6) / dt);
  for (let f = 0; f < frames; f++) {
    character.position.z += options.speed * dt;
    character.position.y = options.floorAt?.(character.position.z) ?? 0;
    phase = (phase + dt / cycle) % 1;
    plant.restore();
    poseGait(legs, phase, options.duty, contacts);
    plant.update(context);
    character.updateMatrixWorld(true);
    out.deepestDrop = Math.max(out.deepestDrop, plant.measures.pelvisDrop);
    for (let k = 0; k < 2; k++) {
      legs[k].foot.getWorldPosition(foot);
      if (contacts[k] === 1) {
        if (downFor[k] === 0) start[k].copy(foot);
        downFor[k] += dt;
        // The first second is the layer settling from a standing start.
        if (f * dt > 1) {
          out.worstTravel = Math.max(
            out.worstTravel,
            Math.hypot(foot.x - start[k].x, foot.z - start[k].z),
          );
          if (downFor[k] > 0.2 && options.ground) {
            const under = options.ground(foot.x, 0, foot.z);
            out.worstHeight = Math.max(out.worstHeight, Math.abs(foot.y - under - ANKLE));
            legs[k].toe.getWorldPosition(toe);
            out.steepestPitch = Math.max(
              out.steepestPitch,
              Math.atan2(toe.y - foot.y + 0.04, Math.hypot(toe.x - foot.x, toe.z - foot.z)),
            );
          }
        }
      } else {
        if (downFor[k] > 0) out.steps += 1;
        downFor[k] = 0;
      }
    }
  }
  return out;
}

describe('createFootPlant', () => {
  it('writes nothing while it is off', () => {
    const { root, legs } = rig();
    const plant = createFootPlant({
      root,
      hips: 'Hips',
      legs: [{ thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot' }],
    });
    poseLeg(legs[0], ANKLE, 0.2);
    const before = legs[0].thigh.quaternion.clone();
    plant.update({ dt: 1 / 60, contacts: new Float32Array([1, 0]), speed: 1.4 });
    expect(legs[0].thigh.quaternion.equals(before)).toBe(true);
    expect(plant.measures.steps).toBe(0);
  });

  it('holds a planted foot under 1 cm a step at a walk on flat ground', () => {
    // The gait's feet carry the body 8 % slower than the capsule moves it: 5 cm a step unheld.
    const loose = walk({ speed: 1.4, clipSpeed: 1.29, duty: 0.6, on: false });
    const held = walk({ speed: 1.4, clipSpeed: 1.29, duty: 0.6, on: true });
    expect(loose.worstTravel).toBeGreaterThan(0.03);
    expect(held.worstTravel).toBeLessThan(0.01);
    expect(held.steps).toBeGreaterThan(8);
  });

  it('holds a planted foot under 1 cm a step at a run on flat ground', () => {
    const loose = walk({ speed: 4.5, clipSpeed: 4.1, duty: 0.35, on: false });
    const held = walk({ speed: 4.5, clipSpeed: 4.1, duty: 0.35, on: true });
    expect(loose.worstTravel).toBeGreaterThan(0.03);
    expect(held.worstTravel).toBeLessThan(0.01);
  });

  it('says every landing, left and right in turn', () => {
    const held = walk({ speed: 1.4, clipSpeed: 1.4, duty: 0.6, on: true, seconds: 3 });
    expect(held.landings.length).toBeGreaterThan(4);
    // (Both feet are down when the walk begins: the first two landings are that.)
    for (let i = 3; i < held.landings.length; i++)
      expect(held.landings[i]).not.toBe(held.landings[i - 1]);
  });

  it('stands the feet on a 15 degree slope and pitches them to it', () => {
    const rise = Math.tan((15 * Math.PI) / 180);
    const ground: FootGround = (_x, _y, z) => z * rise;
    const held = walk({
      speed: 1.4,
      clipSpeed: 1.4,
      duty: 0.6,
      on: true,
      ground,
      floorAt: (z) => z * rise,
    });
    // Each planted ankle at its own height over the slope under it, the foot held there.
    expect(held.worstHeight).toBeLessThan(0.02);
    expect(held.worstTravel).toBeLessThan(0.01);
    // The pelvis gives for the downhill leg, within its limit.
    expect(held.deepestDrop).toBeGreaterThan(0);
    expect(held.deepestDrop).toBeLessThanOrEqual(0.3);
    expect((held.steepestPitch * 180) / Math.PI).toBeGreaterThan(10);
    expect((held.steepestPitch * 180) / Math.PI).toBeLessThan(20);
  });

  it('takes a 20 cm step: the feet on each level, the pelvis giving', () => {
    const ground: FootGround = (_x, _y, z) => (z < 3 ? 0 : 0.2);
    // The capsule rises over the step's edge, as the walker does.
    const floorAt = (z: number): number => 0.2 * Math.min(1, Math.max(0, (z - 2.85) / 0.3));
    const held = walk({ speed: 1.4, clipSpeed: 1.4, duty: 0.6, on: true, ground, floorAt });
    expect(held.worstHeight).toBeLessThan(0.02);
    expect(held.worstTravel).toBeLessThan(0.01);
    expect(held.deepestDrop).toBeGreaterThan(0.02);
    expect(held.deepestDrop).toBeLessThanOrEqual(0.3);
  });

  it('bends a straight leg at the knee one way only, however a held foot pulls it', () => {
    // A walk's leg: straight for much of a stride, its knee reading a few degrees either
    // side of straight (a capture's knee reads backward now and then). The foot is held on
    // ground 12 cm up while the body drifts back and forth over it: the leg must bend, and
    // the line from the hip to the held foot crosses the pose's knee again and again.
    const { character, root, legs } = rig();
    const plant = createFootPlant({
      root,
      hips: 'Hips',
      legs: [{ thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' }],
      ground: () => 0.12,
      maxDrop: 0,
    });
    plant.on = true;
    const dt = 1 / 60;
    const contacts = new Float32Array([1, 0]);
    const hip = new Vector3();
    const knee = new Vector3();
    const ankle = new Vector3();
    const last = legs[0].shin.quaternion.clone();
    let sharpest = 0;
    let leastForward = Infinity;
    let deepest = 0;
    for (let f = 0; f < 240; f++) {
      const t = f * dt;
      // the pose: the knee 4 degrees either side of straight, the foot under the hip
      const bend = ((4 * Math.PI) / 180) * Math.sin(t * 9);
      plant.restore();
      legs[0].thigh.quaternion.setFromAxisAngle(X, -bend / 2);
      legs[0].shin.quaternion.setFromAxisAngle(X, bend);
      legs[0].foot.quaternion.setFromAxisAngle(X, -bend / 2);
      // the body over the held foot: 8 cm either way
      character.position.z = 0.08 * Math.sin(t * 5);
      plant.update({ dt, contacts, speed: 1 });
      character.updateMatrixWorld(true);
      if (f > 30) {
        sharpest = Math.max(sharpest, last.angleTo(legs[0].shin.quaternion));
        legs[0].thigh.getWorldPosition(hip);
        legs[0].shin.getWorldPosition(knee);
        legs[0].foot.getWorldPosition(ankle);
        // how far the knee stands ahead of the line from the hip to the ankle
        const along = (knee.y - hip.y) / (ankle.y - hip.y);
        leastForward = Math.min(leastForward, knee.z - (hip.z + (ankle.z - hip.z) * along));
        deepest = Math.max(deepest, plant.measures.lift[0]);
      }
      last.copy(legs[0].shin.quaternion);
    }
    expect(deepest).toBeGreaterThan(0.1);
    // The knee ahead of the leg's line at every frame, by centimetres: never flipped behind it.
    expect(leastForward).toBeGreaterThan(0.05);
    // No joint of the leg turns sharply from one frame to the next.
    expect((sharpest * 180) / Math.PI).toBeLessThan(8);
  });

  it('leaves a leg alone that nothing pulls, and turns a backward knee forward by as much', () => {
    const { root, legs } = rig();
    const plant = createFootPlant({
      root,
      hips: 'Hips',
      legs: [{ thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' }],
    });
    plant.on = true;
    const ankle = new Vector3();
    const posed = new Vector3();
    // forward by 6 degrees: untouched
    legs[0].thigh.quaternion.setFromAxisAngle(X, -0.05);
    legs[0].shin.quaternion.setFromAxisAngle(X, 0.1);
    const before = legs[0].shin.quaternion.clone();
    plant.update({ dt: 1 / 60, contacts: null, speed: 0 });
    expect(legs[0].shin.quaternion.equals(before)).toBe(true);
    // backward by 6 degrees: the same foot, the knee forward
    plant.restore();
    legs[0].thigh.quaternion.setFromAxisAngle(X, 0.05);
    legs[0].shin.quaternion.setFromAxisAngle(X, -0.1);
    root.updateMatrixWorld(true);
    legs[0].foot.getWorldPosition(posed);
    plant.update({ dt: 1 / 60, contacts: null, speed: 0 });
    root.updateMatrixWorld(true);
    legs[0].foot.getWorldPosition(ankle);
    expect(ankle.distanceTo(posed)).toBeLessThan(0.002);
    // (the shin's own turn about X: positive bends the knee forward)
    expect(legs[0].shin.quaternion.x).toBeGreaterThan(0.03);
  });

  it('holds a foot that lands again while its last hold eases out where it is drawn', () => {
    const { character, root, legs } = rig();
    const plant = createFootPlant({
      root,
      hips: 'Hips',
      legs: [{ thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' }],
    });
    plant.on = true;
    const dt = 1 / 60;
    const contacts = new Float32Array([1, 0]);
    const ankle = new Vector3();
    const was = new Vector3();
    let furthest = 0;
    for (let f = 0; f < 40; f++) {
      plant.restore();
      poseLeg(legs[0], ANKLE, 0.1);
      // the foot lands and comes to rest; the body moves on over it; the contact drops for
      // two frames, then is back
      character.position.z = Math.min(Math.max(0, f - 3), 12) * 0.006;
      contacts[0] = f === 17 || f === 18 ? 0 : 1;
      plant.update({ dt, contacts, speed: 1 });
      character.updateMatrixWorld(true);
      legs[0].foot.getWorldPosition(ankle);
      if (f > 0) furthest = Math.max(furthest, ankle.distanceTo(was));
      was.copy(ankle);
    }
    // 7 cm of hold was on the foot when the contact dropped: nothing of it is thrown away
    // in one frame (a frame of easing out moves it about a centimetre).
    expect(plant.measures.pull[0]).toBeGreaterThan(0.03);
    expect(furthest).toBeLessThan(0.015);
  });

  it('holds the ball of the foot: the ankle travels on over it as the heel lifts', () => {
    const { character, root, legs } = rig();
    const plant = createFootPlant({
      root,
      hips: 'Hips',
      legs: [{ thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' }],
    });
    plant.on = true;
    const dt = 1 / 60;
    const contacts = new Float32Array([1, 0]);
    const ball = new Vector3();
    const landed = new Vector3();
    let worstPull = 0;
    let worstBall = 0;
    for (let f = 0; f < 40; f++) {
      // the end of a walking step: the heel lifts to 45 degrees over a planted ball, so the
      // ankle rises 8 cm and travels 6 cm on
      const lift = (Math.min(1, f / 30) * Math.PI) / 4;
      const by = -0.04 * Math.cos(lift) - 0.12 * Math.sin(lift);
      const bz = -0.04 * Math.sin(lift) + 0.12 * Math.cos(lift);
      const y = ANKLE - 0.04 - by;
      const z = 0.12 - bz;
      plant.restore();
      poseLeg(legs[0], y, z);
      const [thigh, knee] = [legs[0].thigh, legs[0].shin].map(
        (b) => 2 * Math.atan2(b.quaternion.x, b.quaternion.w),
      );
      legs[0].foot.quaternion.setFromAxisAngle(X, -(thigh + knee) + lift);
      plant.update({ dt, contacts, speed: 1 });
      character.updateMatrixWorld(true);
      legs[0].toe.getWorldPosition(ball);
      if (f === 0) landed.copy(ball);
      worstPull = Math.max(worstPull, plant.measures.pull[0]);
      worstBall = Math.max(worstBall, Math.hypot(ball.x - landed.x, ball.z - landed.z));
    }
    // The ball stays where it landed and nothing pulls the ankle back to where IT landed.
    expect(worstBall).toBeLessThan(0.005);
    expect(worstPull).toBeLessThan(0.005);
    expect(plant.measures.pelvisDrop).toBe(0);
  });

  it('lets go at once when the gate shuts, and takes its writing off the bones', () => {
    const { root, legs } = rig();
    const plant = createFootPlant({
      root,
      hips: 'Hips',
      legs: [{ thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot' }],
      ground: () => 0.1,
    });
    plant.on = true;
    poseLeg(legs[0], ANKLE, 0.1);
    const posed = legs[0].thigh.quaternion.clone();
    for (let i = 0; i < 30; i++) {
      plant.restore();
      plant.update({ dt: 1 / 60, contacts: null, speed: 0 });
    }
    expect(legs[0].thigh.quaternion.equals(posed)).toBe(false);
    plant.restore();
    expect(legs[0].thigh.quaternion.equals(posed)).toBe(true);
    plant.gate = 0;
    plant.update({ dt: 1 / 60, contacts: null, speed: 0 });
    expect(legs[0].thigh.quaternion.equals(posed)).toBe(true);
    expect(plant.measures.lift[0]).toBe(0);
  });
});
