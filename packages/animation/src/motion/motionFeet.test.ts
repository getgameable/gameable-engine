/**
 * How a motion table reads the feet: the floor under a stance from the sole (not from the
 * middle of the foot), and a foot that is on the ground but travelling over it (a step out
 * to the side, a shuffle, a pivot) told from a planted one.
 */
import { Bone, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { createFootPlant } from '../procedural/footPlant';
import { GAIT_RUN, GAIT_WALK } from './gait';
import {
  buildMotionTable,
  parseMotionSet,
  type MotionRigNames,
  type MotionTable,
  type MotionTakeSource,
} from './motionData';
import { createMotionLayer } from './motionLayer';

const THIGH = 0.42;
const SHIN = 0.42;
/** The ankle and the ball of the foot over the floor as the rig stands at rest, metres. */
const ANKLE = 0.06;
const BALL = 0.02;
/** The ball ahead of the ankle, metres. */
const FOOT = 0.12;
/** A rig that stands at rest ON its floor: straight legs, the soles at 0. */
const HIPS_Y = THIGH + SHIN + ANKLE;
/** The hips' height in the takes: the knees a little bent. */
const TAKE_Y = HIPS_Y - 0.03;
const FPS = 30;
const JOINTS = ['Hips', 'LeftLeg', 'LeftShin', 'LeftFoot', 'RightLeg', 'RightShin', 'RightFoot'];
const NAMES: MotionRigNames = {
  hips: 'Hips',
  legs: [
    { thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' },
    { thigh: 'RightLeg', shin: 'RightShin', foot: 'RightFoot', toe: 'RightToeBase' },
  ],
};

/**
 * A pelvis on two legs, standing at rest on its floor.
 *
 * @returns The rig root.
 */
function rig(): Object3D {
  const root = new Object3D();
  const make = (name: string, parent: Object3D, x: number, y: number, z: number): Bone => {
    const b = new Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const hips = make('Hips', root, 0, HIPS_Y, 0);
  for (const [side, x] of [
    ['Left', 0.1],
    ['Right', -0.1],
  ] as const) {
    const thigh = make(`${side}Leg`, hips, x, 0, 0);
    const shin = make(`${side}Shin`, thigh, 0, -THIGH, 0);
    const foot = make(`${side}Foot`, shin, 0, -SHIN, 0);
    make(`${side}ToeBase`, foot, 0, BALL - ANKLE, FOOT);
  }
  return root;
}

const X = new Vector3(1, 0, 0);

/**
 * A leg's three turns (thigh, shin, foot, about X) that put its ankle at `(y, z)` under its
 * hip, the knee forward, the sole pitched heel up by `pitch`.
 *
 * @param y The ankle's height over the floor.
 * @param z The ankle ahead of (+) or behind the hips.
 * @param pitch How far the heel is up, radians (0: the sole flat).
 * @param hipsY The hips' height.
 * @returns The three angles.
 */
function legAngles(y: number, z: number, pitch = 0, hipsY = TAKE_Y): [number, number, number] {
  const ty = y - hipsY;
  const d = Math.min(Math.hypot(ty, z), (THIGH + SHIN) * 0.9999);
  const line = Math.atan2(-z, -ty);
  const atHip = Math.acos((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d));
  const knee = Math.PI - Math.acos((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN));
  const thigh = line - atHip;
  return [thigh, knee, -(thigh + knee) + pitch];
}

/** What one foot does at a moment of a take: its ankle's place and its sole's pitch. */
interface FootAt {
  y: number;
  z: number;
  pitch?: number;
}

/**
 * A take in which the body stands where it is and the feet do as told; the file states
 * both feet down throughout (they never leave the floor's height).
 *
 * @param name The take's name.
 * @param seconds How long.
 * @param feet What each foot does at a time.
 * @param said The reading's own word on each foot's speed over the ground at a time,
 *   metres a second, when the take states it (with where it moves: over 0.25 m/s).
 * @returns The take, as a file states it.
 */
function standing(
  name: string,
  seconds: number,
  feet: (t: number, side: 'Left' | 'Right') => FootAt,
  said?: (t: number, side: 'Left' | 'Right') => number,
): MotionTakeSource {
  const frames = Math.round(seconds * FPS);
  const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const root: number[] = [];
  const q = new Quaternion();
  const ones = Array.from({ length: frames }, () => 1);
  for (let f = 0; f < frames; f++) {
    root.push(0, TAKE_Y, 0);
    bones.Hips.push(0, 0, 0, 1);
    for (const side of ['Left', 'Right'] as const) {
      const at = feet(f / FPS, side);
      const angles = legAngles(at.y, at.z, at.pitch ?? 0);
      for (const [i, joint] of [`${side}Leg`, `${side}Shin`, `${side}Foot`].entries()) {
        q.setFromAxisAngle(X, angles[i]);
        bones[joint].push(q.x, q.y, q.z, q.w);
      }
    }
  }
  const source: MotionTakeSource = {
    name,
    fps: FPS,
    frames,
    bones,
    root,
    contacts: { left: ones, right: [...ones] },
  };
  if (said) {
    // The reading's own word: each foot's speed over the ground, and where it moves (over
    // a quarter of a metre a second, as the studio writes it).
    const speed = (side: 'Left' | 'Right'): number[] =>
      Array.from({ length: frames }, (_, f) => said(f / FPS, side));
    const left = speed('Left');
    const right = speed('Right');
    source.footSpeedMps = { left, right };
    source.pivot = {
      left: left.map((v) => (v > 0.25 ? 1 : 0)),
      right: right.map((v) => (v > 0.25 ? 1 : 0)),
    };
  }
  return source;
}

/**
 * A table of one take on the standing rig.
 *
 * @param source The take.
 * @returns The table.
 */
function tableOf(source: MotionTakeSource): MotionTable {
  return buildMotionTable(
    parseMotionSet({ format: 'soma-motion', version: 1, name: 'feet', takes: [source] }),
    rig(),
    NAMES,
  );
}

// 0 to 1 between two times, eased.
const between = (t: number, from: number, to: number): number => {
  const u = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return u * u * (3 - 2 * u);
};

/**
 * A take that moves ahead at a steady speed from its first frame to its last, each foot down
 * for `duty` of its stride (under a half: both feet in the air between steps, a run), the
 * foot that is down pitched heel up about the ball of it, which stands on the floor, the
 * hips sinking 4 cm onto each foot as it passes under them (a run's sink).
 *
 * @param name The take's name.
 * @param speed Metres a second.
 * @param duty The share of a stride each foot is down.
 * @param stride Metres a stride (two steps).
 * @param pitch How far the heel of the foot that is down is up, radians.
 * @param sink How far the hips sink onto each foot as it passes under them, metres (a run);
 *   under 0 they rise over it instead (a walk's vault).
 * @returns The take, as a file states it (no contacts stated: the table reads them).
 */
function striding(
  name: string,
  speed: number,
  duty: number,
  stride: number,
  pitch: number,
  sink = 0.04,
): MotionTakeSource {
  const frames = 4 * FPS;
  const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const root: number[] = [];
  const q = new Quaternion();
  // the ankle of a foot whose ball stands on the floor, the sole pitched heel up
  const up = (ANKLE - BALL) * Math.cos(pitch) + FOOT * Math.sin(pitch);
  const back = FOOT * Math.cos(pitch) - (ANKLE - BALL) * Math.sin(pitch);
  const reach = (duty * stride) / 2;
  for (let f = 0; f < frames; f++) {
    const phase = ((f / FPS) * speed) / stride;
    const hipsY = stridingHips(phase, duty, sink);
    root.push(0, hipsY, (f / FPS) * speed);
    bones.Hips.push(0, 0, 0, 1);
    for (const [k, side] of (['Left', 'Right'] as const).entries()) {
      const at = (phase + k * 0.5) % 1;
      const angles =
        at < duty
          ? legAngles(BALL + up, reach - (2 * reach * at) / duty + FOOT - back, pitch, hipsY)
          : legAngles(
              BALL + up + 0.15 * Math.sin((Math.PI * (at - duty)) / (1 - duty)),
              -reach + (2 * reach * (at - duty)) / (1 - duty) + FOOT - back,
              pitch,
              hipsY,
            );
      for (const [i, joint] of [`${side}Leg`, `${side}Shin`, `${side}Foot`].entries()) {
        q.setFromAxisAngle(X, angles[i]);
        bones[joint].push(q.x, q.y, q.z, q.w);
      }
    }
  }
  return { name, fps: FPS, frames, bones, root };
}

/**
 * The hips' height of a {@link striding} take at a phase of its stride: lowest (4 cm down)
 * as each foot passes under them, back up between steps.
 *
 * @param phase The stride's phase.
 * @param duty The share of a stride each foot is down.
 * @param sink How far they sink, metres (under 0: they rise).
 * @returns Metres over the floor.
 */
function stridingHips(phase: number, duty: number, sink = 0.04): number {
  return TAKE_Y - 0.06 - (sink / 2) * (1 + Math.cos(2 * Math.PI * 2 * (phase - duty / 2)));
}

describe('the floor under a stance', () => {
  it('in a run is where the ball of the foot stands: a foot pitched heel up does not sink the body', () => {
    // A run at 3.6 m/s, its foot down for a third of a stride and pitched 30 degrees heel
    // up on the ball of it, which the take has exactly on the floor.
    const table = tableOf(striding('run', 3.6, 0.35, 2.4, Math.PI / 6));
    let low = Infinity;
    let high = -Infinity;
    for (let f = FPS; f < table.data.frames - FPS; f++) {
      expect(table.gaits.now[f]).toBe(GAIT_RUN);
      const asTaken = stridingHips(((f / FPS) * 3.6) / 2.4, 0.35);
      low = Math.min(low, table.hipsPosition[f * 3 + 1] - asTaken);
      high = Math.max(high, table.hipsPosition[f * 3 + 1] - asTaken);
    }
    // The body is where the take has it, stride after stride: the ball on the floor. (Read
    // from the middle of the foot, the ankle's 5 cm rise put the floor 2.7 cm too high,
    // and the ball as far under it.)
    expect(low).toBeGreaterThan(-0.004);
    expect(high).toBeLessThan(0.004);
  });

  it('in a walk and a stand stays the middle of the planted feet, as the walk was accepted', () => {
    // The same heel up 30 degrees on the ball of the foot, in a stand: the hips go down by
    // half the middle's rise as they always did (the walk's own reading, its rise and fall).
    const table = tableOf(
      standing('heel-up', 3, (t, side) => {
        const pitch =
          side === 'Left' ? (Math.PI / 6) * between(t, 1, 1.4) * (1 - between(t, 1.8, 2.2)) : 0;
        const up = (ANKLE - BALL) * Math.cos(pitch) + FOOT * Math.sin(pitch);
        const back = FOOT * Math.cos(pitch) - (ANKLE - BALL) * Math.sin(pitch);
        return { y: BALL + up, z: FOOT - back, pitch };
      }),
    );
    const before = table.hipsPosition[Math.round(0.5 * FPS) * 3 + 1];
    const during = table.hipsPosition[Math.round(1.6 * FPS) * 3 + 1];
    expect(before).toBeCloseTo(TAKE_Y, 3);
    // (the left ankle is up 5.5 cm: the left foot's middle 2.7, the two feet's 1.4)
    expect(before - during).toBeGreaterThan(0.01);
    expect(before - during).toBeLessThan(0.018);
    for (let f = 0; f < table.data.frames; f++) expect(table.gaits.now[f]).not.toBe(GAIT_RUN);
  });
});

describe('a foot on the ground that is not planted', () => {
  // The frames of a foot's contact: its runs as `[first, last]`.
  const runs = (table: MotionTable, k: number): [number, number][] => {
    const out: [number, number][] = [];
    let start = -1;
    for (let f = 0; f <= table.data.frames; f++) {
      const down = f < table.data.frames && table.contacts[f * 2 + k] === 1;
      if (down && start < 0) start = f;
      if (!down && start >= 0) {
        out.push([start, f - 1]);
        start = -1;
      }
    }
    return out;
  };

  it('is let go while it steps out over the ground, and taken again where it comes to rest', () => {
    // The body stands; from 1 s the left foot goes 30 cm ahead in half a second, low over
    // the ground (the file says it is down throughout), and stands there.
    const table = tableOf(
      standing('step-out', 3, (t, side) => ({
        y: ANKLE,
        z: side === 'Left' ? 0.3 * between(t, 1, 1.5) : 0,
      })),
    );
    const left = runs(table, 0);
    expect(left.length).toBe(2);
    // planted until it moves off, not while it travels, planted again once it has stopped
    expect(left[0][0]).toBe(0);
    expect(left[0][1]).toBeGreaterThan(0.9 * FPS);
    expect(left[0][1]).toBeLessThan(1.15 * FPS);
    expect(left[1][0]).toBeGreaterThan(1.35 * FPS);
    expect(left[1][0]).toBeLessThan(1.6 * FPS);
    expect(left[1][1]).toBe(table.data.frames - 1);
    for (let f = Math.round(1.15 * FPS); f <= Math.round(1.35 * FPS); f++) {
      expect(table.contacts[f * 2]).toBe(0);
      expect(table.down[f * 2]).toBe(0);
    }
    // the other foot never moved: one contact, the whole take
    expect(runs(table, 1)).toEqual([[0, table.data.frames - 1]]);
    // and the gaits are read from the feet ON THE GROUND: a foot stepping low over it is
    // no flight, so nothing here is a run
    for (let f = 0; f < table.data.frames; f++) expect(table.gaits.now[f]).not.toBe(GAIT_RUN);
  });

  it('stays down while it only creeps, or shifts less than a third of a foot', () => {
    // 5 cm in half a second (10 cm/s): a shift of weight, not a step
    const creep = tableOf(
      standing('creep', 3, (t, side) => ({
        y: ANKLE,
        z: side === 'Left' ? 0.05 * between(t, 1, 1.5) : 0,
      })),
    );
    expect(runs(creep, 0)).toEqual([[0, creep.data.frames - 1]]);
    // 6 cm in a fifth of a second: quick, but short
    const twitch = tableOf(
      standing('twitch', 3, (t, side) => ({
        y: ANKLE,
        z: side === 'Left' ? 0.06 * between(t, 1, 1.2) : 0,
      })),
    );
    expect(runs(twitch, 0)).toEqual([[0, twitch.data.frames - 1]]);
  });

  it("takes the take's own word on where a foot moves, when the take says", () => {
    // The same step out, 30 cm in half a second from 1 s; the reading says the foot moved
    // from 1.1 s to 1.4 s (1 m/s): the foot is let go for exactly that stretch.
    const feet = (t: number, side: 'Left' | 'Right'): { y: number; z: number } => ({
      y: ANKLE,
      z: side === 'Left' ? 0.3 * between(t, 1, 1.5) : 0,
    });
    const table = tableOf(
      standing('said', 3, feet, (t, side) => (side === 'Left' && t >= 1.1 && t < 1.4 ? 1 : 0)),
    );
    expect(table.data.takes[0].statedPivot).toBe(true);
    expect(runs(table, 0)).toEqual([
      [0, Math.round(1.1 * FPS) - 1],
      [Math.round(1.4 * FPS), table.data.frames - 1],
    ]);
    // A foot the reading has moving, but slower than a step is (a landing still gliding
    // in, a planted foot slipping under the body): it stays down.
    const slow = tableOf(
      standing('slow', 3, feet, (t, side) => (side === 'Left' && t >= 1 && t < 1.5 ? 0.28 : 0)),
    );
    expect(runs(slow, 0)).toEqual([[0, slow.data.frames - 1]]);
    // A reading that is not whole (a track of the wrong length) is not used: the foot is
    // read off the rig's own joints, as for a take that says nothing.
    const broken = standing('broken', 3, feet, () => 0);
    broken.pivot = { left: [0, 0, 0], right: [0, 0, 0] };
    const read = tableOf(broken);
    expect(read.data.takes[0].statedPivot).toBe(false);
    expect(runs(read, 0).length).toBe(2);
  });
});

describe('a walk as its take has it', () => {
  it('is played as stored with the feet held: the hips where the plain play has them, nothing lifted', () => {
    // The rule, whatever the set: the feet's layer holds feet; it does not move the walk.
    // A walk at 1.2 m/s (a foot always down, the hips rising 3 cm over each standing leg),
    // played plainly through the layer twice, side by side: once with the feet's layer on
    // it, once without.
    const data = parseMotionSet({
      format: 'soma-motion',
      version: 1,
      name: 'feet',
      takes: [striding('walk', 1.2, 0.6, 1.2, 0, -0.03)],
    });
    const table = buildMotionTable(data, rig(), NAMES);
    const take = data.takes[0];
    for (let f = take.first + FPS; f < take.last - FPS; f++)
      expect(table.gaits.now[f]).toBe(GAIT_WALK);
    const body = (held: boolean) => {
      const walker = new Object3D();
      const holder = new Object3D();
      const root = rig();
      walker.add(holder);
      holder.add(root);
      const motion = createMotionLayer({
        root,
        table,
        onOffset: (x, z, turn) => {
          holder.position.set(x, 0, z);
          holder.rotation.y = turn;
        },
      });
      motion.on = true;
      const plant = held
        ? createFootPlant({ root, hips: NAMES.hips, legs: [...NAMES.legs] })
        : null;
      if (plant) plant.on = true;
      const hips = root.getObjectByName('Hips') as Bone;
      const state = { x: 0, z: 0, lift: 0, drop: 0 };
      motion.play(take.first);
      return {
        hips,
        plant,
        state,
        step(dt: number): void {
          plant?.restore();
          motion.restore();
          motion.update({ dt, x: state.x, z: state.z, yaw: 0, vx: 0, vz: 1.2 });
          walker.position.set(state.x, 0, state.z);
          walker.updateMatrixWorld(true);
          if (plant) {
            plant.update({
              dt,
              contacts: motion.engaged ? motion.contacts : null,
              speed: Math.hypot(motion.velocity[0], motion.velocity[1]),
              holdAtRest: true,
              maxPull: 0.22,
            });
            state.lift = Math.max(state.lift, plant.measures.lift[0], plant.measures.lift[1]);
            state.drop = Math.max(state.drop, plant.measures.pelvisDrop);
          }
          state.x += motion.velocity[0] * dt;
          state.z += motion.velocity[1] * dt;
        },
      };
    };
    const plain = body(false);
    const held = body(true);
    let apart = 0;
    let turned = 0;
    for (let i = 0; i < 3.5 * 60; i++) {
      plain.step(1 / 60);
      held.step(1 / 60);
      // (the take has no stand to move off from: its first second and a half is the body
      // eased into a walk already under way, and is not the walk)
      if (i === 90) {
        held.state.lift = 0;
        held.state.drop = 0;
      }
      if (i < 90) continue;
      apart = Math.max(apart, plain.hips.position.distanceTo(held.hips.position));
      turned = Math.max(turned, plain.hips.quaternion.angleTo(held.hips.quaternion));
    }
    // the feet were held (six steps or more were said) ...
    expect(held.plant?.measures.steps).toBeGreaterThanOrEqual(6);
    // ... and the walk is the take's: the hips not a tenth of a millimetre from the plain
    // play, no foot lifted, the pelvis not lowered
    expect(apart).toBeLessThan(1e-4);
    expect(turned).toBeLessThan(1e-6);
    expect(held.state.lift).toBe(0);
    expect(held.state.drop).toBeLessThan(1e-4);
    // (and the body went where the take goes)
    expect(held.state.z).toBeCloseTo(plain.state.z, 6);
    expect(held.state.z).toBeGreaterThan(3.5);
  });
});
