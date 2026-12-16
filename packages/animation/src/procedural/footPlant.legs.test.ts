import { Bone, Object3D, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { createFootPlant } from './footPlant';

/** A leg's lengths and the ankle's height over the floor, metres. */
const THIGH = 0.42;
const SHIN = 0.42;
const ANKLE = 0.06;
const HIPS_Y = 0.8;
/** The updates the body stands before it moves on: the foot lands and comes to rest. */
const STOOD = 5;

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
function rig(): { character: Object3D; root: Object3D; legs: Leg[] } {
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
  return { character, root, legs };
}

const X = new Vector3(1, 0, 0);

/**
 * Pose a leg as a clip would: the ankle at the floor's ankle height, ahead of or behind the
 * hip joint, the leg `stretch` of its length from hip to ankle (1: quite straight), the
 * knee forward and the sole flat (turns about X only).
 *
 * @param leg The leg.
 * @param stretch The hip-to-ankle distance as a share of the thigh and shin together.
 * @param ahead True: the ankle ahead of the hips; false: behind them.
 */
function poseLeg(leg: Leg, stretch: number, ahead: boolean): void {
  const ty = ANKLE - HIPS_Y;
  const d = (THIGH + SHIN) * Math.min(1, stretch);
  const z = (ahead ? 1 : -1) * Math.sqrt(d * d - ty * ty);
  const line = Math.atan2(-z, -ty);
  // (a leg quite straight: no bend at the hip against its line and none at the knee)
  const bends = stretch < 1;
  const atHip = bends ? Math.acos((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d)) : 0;
  const inner = bends ? Math.acos((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN)) : 0;
  const knee = bends ? Math.PI - inner : 0;
  const thigh = line - atHip;
  leg.thigh.quaternion.setFromAxisAngle(X, thigh);
  leg.shin.quaternion.setFromAxisAngle(X, knee);
  leg.foot.quaternion.setFromAxisAngle(X, -(thigh + knee));
}

/** One update of a played hold, as the layer left it. */
interface Row {
  /** How far the pelvis is lowered, metres. */
  drop: number;
  /** 1 while the foot is held in place. */
  held: number;
  /** How far the hold has the foot from the pose's place, metres. */
  pull: number;
  /** The drawn ankle's height, metres. */
  y: number;
  /** The drawn ankle's place along the body's way, world metres. */
  z: number;
  /** The drawn hip-to-ankle distance as a share of the thigh and shin together. */
  stretch: number;
  /** How far the drawn knee is ahead of the line from the hip to the ankle, metres. */
  kneeAhead: number;
}

/**
 * The left foot posed, landed and held, while the body goes on by `on` metres in the one
 * update after it has stood, and stands again.
 *
 * @param options What is played.
 * @param options.legs The layer's word; left out, the layer's own default stands.
 * @param options.stretch How straight the pose has the leg (1: quite straight).
 * @param options.ahead True: the foot ahead of the hips (a hold then pulls it toward the
 *   hip); false: behind them (a hold then pulls it away).
 * @param options.on How far the body goes on, metres.
 * @param options.updates How many updates are played.
 * @returns A row an update.
 */
function play(options: {
  legs?: 'bent' | 'performed';
  stretch: number;
  ahead: boolean;
  on: number;
  updates: number;
}): Row[] {
  const { character, root, legs } = rig();
  const plant = createFootPlant({
    root,
    hips: 'Hips',
    legs: [{ thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' }],
  });
  if (options.legs !== undefined) plant.legs = options.legs;
  plant.on = true;
  const contacts = new Float32Array([1, 0]);
  const hip = new Vector3();
  const knee = new Vector3();
  const ankle = new Vector3();
  const rows: Row[] = [];
  for (let f = 0; f < options.updates; f++) {
    plant.restore();
    poseLeg(legs[0], options.stretch, options.ahead);
    character.position.z = f > STOOD ? options.on : 0;
    plant.update({ dt: 1 / 60, contacts, speed: 1 });
    character.updateMatrixWorld(true);
    legs[0].thigh.getWorldPosition(hip);
    legs[0].shin.getWorldPosition(knee);
    legs[0].foot.getWorldPosition(ankle);
    const share = (hip.y - knee.y) / (hip.y - ankle.y);
    rows.push({
      drop: plant.measures.pelvisDrop,
      held: plant.measures.held[0],
      pull: plant.measures.pull[0],
      y: ankle.y,
      z: ankle.z,
      stretch: hip.distanceTo(ankle) / (THIGH + SHIN),
      kneeAhead: knee.z - (hip.z + (ankle.z - hip.z) * share),
    });
  }
  return rows;
}

/**
 * The largest of a number read from each row.
 *
 * @param rows The rows.
 * @param read What is read from a row.
 * @returns The largest read, 0 at least.
 */
const most = (rows: Row[], read: (row: Row) => number): number =>
  rows.reduce((worst, row) => Math.max(worst, read(row)), 0);

/**
 * Whether every number of every row is a number, the knee is never behind the leg's line
 * and the leg is never longer than its bones.
 *
 * @param rows The rows.
 * @returns True when all of it holds.
 */
const sound = (rows: Row[]): boolean =>
  rows.every(
    (row) =>
      Object.values(row).every((value) => Number.isFinite(value)) &&
      row.kneeAhead > -1e-6 &&
      row.stretch < 1 + 1e-9,
  );

describe('createFootPlant: how straight a leg the layer solves may be (`legs`)', () => {
  it("is 'bent' unless stated, and stated so is the same to the last number", () => {
    const { root } = rig();
    const plant = createFootPlant({
      root,
      hips: 'Hips',
      legs: [{ thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' }],
    });
    expect(plant.legs).toBe('bent');
    const front = { stretch: 0.999, ahead: true, on: 0.001, updates: STOOD + 8 };
    expect(play({ legs: 'bent', ...front })).toEqual(play(front));
  });

  it("'bent' (today): a front leg posed at 0.999 is bent to 0.995, the pelvis lowered", () => {
    const rows = play({ stretch: 0.999, ahead: true, on: 0.001, updates: STOOD + 8 });
    const last = rows[rows.length - 1];
    expect(rows[STOOD].drop).toBe(0);
    expect(last.held).toBe(1);
    expect(last.pull).toBeGreaterThan(0.0009);
    expect(last.drop).toBeGreaterThan(0.003);
    expect(last.stretch).toBeLessThan(0.9951);
    expect(sound(rows)).toBe(true);
  });

  it("'performed': the same leg stays as straight as posed; the pelvis is not lowered", () => {
    const today = play({ stretch: 0.999, ahead: true, on: 0.001, updates: STOOD + 8 });
    const rows = play({
      legs: 'performed',
      stretch: 0.999,
      ahead: true,
      on: 0.001,
      updates: STOOD + 8,
    });
    const last = rows[rows.length - 1];
    expect(most(rows, (row) => row.drop)).toBe(0);
    // the foot is held where it landed, a millimetre nearer the hip than the pose has it:
    // the leg a hair more bent than the pose's 0.999, not bent to 0.995
    expect(last.held).toBe(1);
    expect(last.pull).toBeGreaterThan(0.0009);
    expect(Math.abs(last.z - rows[STOOD].z)).toBeLessThan(0.0001);
    expect(last.stretch).toBeGreaterThan(0.998);
    expect(most(rows, (row) => row.stretch)).toBeLessThan(0.999 + 1e-6);
    // the ankle's height is the pose's, as it is today
    for (let f = 0; f < rows.length; f++)
      expect(Math.abs(rows[f].y - today[f].y)).toBeLessThan(1e-4);
    expect(sound(rows)).toBe(true);
  });

  it("'performed': a rear leg pulled away from the hip is never straighter than posed", () => {
    const today = play({ stretch: 0.999, ahead: false, on: 0.001, updates: STOOD + 8 });
    expect(today[today.length - 1].drop).toBeGreaterThan(0.004);
    const rows = play({
      legs: 'performed',
      stretch: 0.999,
      ahead: false,
      on: 0.001,
      updates: STOOD + 8,
    });
    // the pelvis gives the hold the half millimetre its millimetre of pull asks, not the
    // four the bending took
    expect(most(rows, (row) => row.drop)).toBeLessThan(0.001);
    expect(most(rows, (row) => row.stretch)).toBeLessThan(0.999 + 1e-6);
    expect(rows[rows.length - 1].held).toBe(1);
    expect(sound(rows)).toBe(true);
  });

  it("'performed': a leg posed quite straight is never longer than its bones", () => {
    // pulled toward the hip: the knee bends forward by what the millimetre takes
    const front = play({
      legs: 'performed',
      stretch: 1,
      ahead: true,
      on: 0.001,
      updates: STOOD + 8,
    });
    expect(most(front, (row) => row.drop)).toBe(0);
    expect(front[front.length - 1].stretch).toBeGreaterThan(0.999);
    expect(front[front.length - 1].kneeAhead).toBeGreaterThan(0.001);
    expect(sound(front)).toBe(true);
    // pulled away from the hip: the leg stays as long as its bones and no longer
    const rear = play({
      legs: 'performed',
      stretch: 1,
      ahead: false,
      on: 0.001,
      updates: STOOD + 8,
    });
    expect(most(rear, (row) => row.drop)).toBeLessThan(0.001);
    expect(sound(rear)).toBe(true);
  });

  it("'performed': a leg the pose has more bent than 0.995 is bounded as always", () => {
    // the pose at 0.95, the body 0.1 m on: the hold pulls the leg to its bound either way
    const bent = { stretch: 0.95, ahead: false, on: 0.1, updates: STOOD + 8 };
    const today = play(bent);
    expect(most(today, (row) => row.stretch)).toBeGreaterThan(0.9949);
    expect(play({ legs: 'performed', ...bent })).toEqual(today);
  });
});
