/**
 * How a motion table stands a walk on the floor when it is told to
 * (`MotionTableOptions.stand`): by the middle of the joints of the feet marked down (today,
 * the default), on her lowest sole point of those feet (`'sole'`), or on her lowest sole
 * point, the toe's end too, of every foot that bears (`'bearing'`: from the frame a point
 * of its sole is down to the frame its toes leave, whatever its mark says; where the two
 * feet disagree about the floor, from the one to the other while both bear).
 *
 * The walk here is made, not performed: one take, written on the performer's own build,
 * with what the performed walk has at each landing: the foot glides in with its toes up and
 * its heel's tip already under the level the leaving foot stands on, for three frames
 * before the ankle is still enough to be marked down. It is played on three builds: the
 * performer's own, a foot with a lower ball, and a skeleton that stands on a raised heel.
 * Every number here is of this made walk; the performed walk is counted in simulation.
 * A second made walk, at the end, rolls over its toes as the performer does, on a rig with
 * toes: the heel lifts about the ball, then the foot rolls on over the toe's end.
 */
import { Bone, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { GAIT_RUN } from './gait';
import {
  buildMotionTable,
  parseMotionSet,
  type MotionData,
  type MotionRigNames,
  type MotionTable,
  type MotionTableOptions,
  type MotionTakeSource,
} from './motionData';
import { createMotionLayer } from './motionLayer';

const FPS = 30;
const JOINTS = ['Hips', 'LeftLeg', 'LeftShin', 'LeftFoot', 'RightLeg', 'RightShin', 'RightFoot'];
const NAMES: MotionRigNames = {
  hips: 'Hips',
  legs: [
    { thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' },
    { thigh: 'RightLeg', shin: 'RightShin', foot: 'RightFoot', toe: 'RightToeBase' },
  ],
};
const X = new Vector3(1, 0, 0);
/** The heel's tip: this share of the ankle-to-ball distance behind the ankle, on the floor at rest. */
const HEEL_BACK = 0.35;

/** A build: its legs and how its feet stand at rest, metres and radians. */
interface Build {
  thigh: number;
  shin: number;
  /** The ankle and the ball joint over the floor at rest. */
  ankle: number;
  ball: number;
  /** The ball joint ahead of the ankle. */
  foot: number;
  /** How far the foot joint is turned heel up at rest (a skeleton that stands on a raised heel). */
  raised: number;
  /** A rig with toes: the toe's end ahead of the ball joint, and its height over the floor at rest. */
  toes?: number;
  end?: number;
}

/** The performer's own build: the take is written on it. */
const PERFORMER: Build = {
  thigh: 0.4,
  shin: 0.376,
  ankle: 0.087,
  ball: 0.034,
  foot: 0.13,
  raised: 0,
};
/** The three builds the walk is played on. */
const BUILDS: readonly (readonly [string, Build])[] = [
  ['the performer’s own build', PERFORMER],
  ['a lower ball of the foot', { ...PERFORMER, ankle: 0.088, ball: 0.028, foot: 0.12 }],
  [
    'a skeleton on a raised heel',
    {
      thigh: 0.402,
      shin: 0.38,
      ankle: 0.149,
      ball: 0.049,
      foot: 0.14,
      raised: (29 * Math.PI) / 180,
    },
  ],
];

/**
 * A pelvis on two legs, standing at rest on its floor.
 *
 * @param build The build.
 * @returns The rig root.
 */
function rig(build: Build = PERFORMER): Object3D {
  const root = new Object3D();
  const make = (name: string, parent: Object3D, x: number, y: number, z: number): Bone => {
    const b = new Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const hips = make('Hips', root, 0, build.thigh + build.shin + build.ankle, 0);
  for (const [side, x] of [
    ['Left', 0.1],
    ['Right', -0.1],
  ] as const) {
    const thigh = make(`${side}Leg`, hips, x, 0, 0);
    const shin = make(`${side}Shin`, thigh, 0, -build.thigh, 0);
    const foot = make(`${side}Foot`, shin, 0, -build.shin, 0);
    // (a raised heel: the joint is turned at rest, and the ball is where it stands all the same)
    foot.quaternion.setFromAxisAngle(X, build.raised);
    const toe = new Vector3(0, build.ball - build.ankle, build.foot).applyQuaternion(
      foot.quaternion.clone().invert(),
    );
    const base = make(`${side}ToeBase`, foot, toe.x, toe.y, toe.z);
    // (a rig with toes: the toe's end, a joint after the toe joint)
    if (build.toes !== undefined) {
      const end = new Vector3(
        0,
        (build.end ?? build.ball) - build.ball,
        build.toes,
      ).applyQuaternion(foot.quaternion.clone().invert());
      make(`${side}ToeEnd`, base, end.x, end.y, end.z);
    }
  }
  root.updateMatrixWorld(true);
  return root;
}

/**
 * A leg's three turns (thigh, shin, foot, about X) on the performer's build that put its
 * ankle at `(y, z)` under its hip, the knee forward, the sole pitched heel up by `pitch`.
 *
 * @param y The ankle's height over the floor.
 * @param z The ankle ahead of (+) or behind the hips.
 * @param pitch How far the heel is up, radians (under 0: the toes up).
 * @param hipsY The hips' height.
 * @returns The three angles.
 */
function legAngles(y: number, z: number, pitch: number, hipsY: number): [number, number, number] {
  const { thigh: T, shin: S } = PERFORMER;
  const ty = y - hipsY;
  const d = Math.min(Math.hypot(ty, z), (T + S) * 0.9999);
  const line = Math.atan2(-z, -ty);
  const atHip = Math.acos((T * T + d * d - S * S) / (2 * T * d));
  const knee = Math.PI - Math.acos((T * T + S * S - d * d) / (2 * T * S));
  const thigh = line - atHip;
  return [thigh, knee, -(thigh + knee) + pitch];
}

// 0 to 1, eased.
const ease = (u: number): number => {
  const c = Math.min(1, Math.max(0, u));
  return c * c * (3 - 2 * c);
};

/** The made walk: frames a step, metres a second, and what its landing has. */
const STEP = 16;
const SPEED = 1;
/** The left foot's first mark; the right foot's are a step later. */
const FIRST = 3;
/** How far under the leaving foot's level the landing heel's tip goes, metres. */
const DIP = 0.01;
/** The toes up at the landing, and the heel up at the push-off, radians. */
const TOES_UP = (15 * Math.PI) / 180;
const HEEL_UP = (30 * Math.PI) / 180;
/** The hips over the floor at each change of feet, and how far they rise over each foot. */
const HIPS_LOW = 0.8;
const HIPS_RISE = 0.045;
/** How far short of its place the ankle is on the three frames it glides in (2, 1.6, 1.2 m/s). */
const GLIDE = [0.16, 0.16 - 2 / FPS, 0.16 - 2 / FPS - 1.6 / FPS];

/**
 * One foot of the made walk at a frame of its own stride, `j` frames after its mark comes
 * on (-3 to 28): the ankle's height, how far it is ahead of the place it is planted at, and
 * the sole's pitch.
 *
 * - -3 to -1: gliding in, toes up, the heel's tip already under the leaving foot's level
 *   (2, 7, 10 mm); faster than a metre a second, so not yet marked.
 * - 0 to 8: planted; rolled flat by 3; the read's own gap closing (the sole back at the
 *   take's floor by 8).
 * - 9 to 18: the heel lifts about the ball joint, which stays where it is.
 * - 19 to 28: in the air to the next landing.
 *
 * @param j Frames after the mark.
 * @returns The ankle and the pitch.
 */
function footAt(j: number): { y: number; z: number; pitch: number } {
  const { ankle: A, ball: B, foot: L } = PERFORMER;
  if (j <= 8) {
    const dip = j < 0 ? [0.002, 0.007, DIP][j + 3] : DIP * (1 - j / 8);
    const pitch = j < 3 ? (-TOES_UP * (3 - j)) / 6 : 0;
    // (the heel's tip `dip` under the take's floor, whatever the pitch)
    const y = -dip + A * Math.cos(pitch) - HEEL_BACK * L * Math.sin(pitch);
    return { y, z: j < 0 ? -GLIDE[j + 3] : 0, pitch };
  }
  const lifting = (at: number): { y: number; z: number; pitch: number } => {
    const pitch = HEEL_UP * ease((at - 8) / 10);
    return {
      y: B + (A - B) * Math.cos(pitch) + L * Math.sin(pitch),
      z: L + (A - B) * Math.sin(pitch) - L * Math.cos(pitch),
      pitch,
    };
  };
  if (j <= 18) return lifting(j);
  const from = lifting(18);
  const to = footAt(-3);
  const u = (j - 18) / 11;
  return {
    y: from.y + (to.y - from.y) * u + 0.05 * Math.sin(Math.PI * u),
    z: from.z + ((2 * STEP * SPEED) / FPS + to.z - from.z) * u,
    pitch: from.pitch + (to.pitch - from.pitch) * u,
  };
}

/**
 * Where a foot of the made walk is in its stride at a frame.
 *
 * @param f The frame.
 * @param k The foot (0: left).
 * @returns `j` of {@link footAt}, and the frame its mark comes on.
 */
function strideAt(f: number, k: number): { j: number; mark: number } {
  const base = FIRST + k * STEP;
  const j = ((((f - base + 3) % (2 * STEP)) + 2 * STEP) % (2 * STEP)) - 3;
  return { j, mark: f - j };
}

/**
 * The hips' height of the made walk at a frame: lowest at each change of feet.
 *
 * @param f The frame.
 * @returns Metres over the take's floor.
 */
function hipsAt(f: number): number {
  return HIPS_LOW + HIPS_RISE * Math.sin((Math.PI * (f - FIRST)) / STEP) ** 2;
}

/**
 * The made walk, as a file states it: five seconds, the contacts stated from the frame the
 * heel bears to the frame the foot leaves.
 *
 * @returns The take.
 */
function walk(): MotionTakeSource {
  const frames = 5 * FPS;
  const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const root: number[] = [];
  const contacts = { left: [] as number[], right: [] as number[] };
  const q = new Quaternion();
  for (let f = 0; f < frames; f++) {
    const hipsZ = (f * SPEED) / FPS;
    root.push(0, hipsAt(f), hipsZ);
    bones.Hips.push(0, 0, 0, 1);
    for (const [k, side] of (['Left', 'Right'] as const).entries()) {
      const { j, mark } = strideAt(f, k);
      const at = footAt(j);
      // (planted where the hips pass over it at the middle of its stance)
      const planted = ((mark + STEP / 2) * SPEED) / FPS;
      const angles = legAngles(at.y, planted + at.z - hipsZ, at.pitch, hipsAt(f));
      for (const [i, joint] of [`${side}Leg`, `${side}Shin`, `${side}Foot`].entries()) {
        q.setFromAxisAngle(X, angles[i]);
        bones[joint].push(q.x, q.y, q.z, q.w);
      }
      contacts[k === 0 ? 'left' : 'right'].push(j <= 18 ? 1 : 0);
    }
  }
  return { name: 'made-walk', fps: FPS, frames, bones, root, contacts };
}

/**
 * A set of one take.
 *
 * @param take The take.
 * @returns The packed set.
 */
function setOf(take: MotionTakeSource): MotionData {
  return parseMotionSet({ format: 'soma-motion', version: 1, name: 'stand', takes: [take] });
}

/**
 * Where the soles are, frame by frame, when a table is posed on a rig: an own reading, by
 * the rig's bones, of the two sole points the stand is by.
 *
 * @param build The build.
 * @param table The table.
 * @returns Per frame and foot, the heel's tip and the ball's sole point over the rig's
 *   floor, metres (`frames x 2` each); the toe's end over its height at rest (a rig without
 *   one: Infinity); and how far the foot is turned heel up of its own stand, degrees.
 */
function soles(
  build: Build,
  table: MotionTable,
): { heel: Float64Array; ball: Float64Array; end: Float64Array; up: Float64Array } {
  const root = rig(build);
  const data = table.data;
  const J = data.joints.length;
  const bones = data.joints.map((name) => root.getObjectByName(name) as Bone);
  const feet = NAMES.legs.map((leg) => {
    const foot = root.getObjectByName(leg.foot) as Bone;
    const toe = root.getObjectByName(leg.toe) as Bone;
    const ankle = foot.getWorldPosition(new Vector3());
    const ball = toe.getWorldPosition(new Vector3());
    const tip = foot.worldToLocal(
      new Vector3(
        ankle.x - HEEL_BACK * (ball.x - ankle.x),
        0,
        ankle.z - HEEL_BACK * (ball.z - ankle.z),
      ),
    );
    const last = toe.children.find((child) => child.name.endsWith('ToeEnd'));
    return {
      foot,
      toe,
      tip,
      rest: ball.y,
      last,
      lastRest: last?.getWorldPosition(new Vector3()).y ?? 0,
      back: foot.getWorldQuaternion(new Quaternion()).invert(),
    };
  });
  const heel = new Float64Array(data.frames * 2);
  const ball = new Float64Array(data.frames * 2);
  const end = new Float64Array(data.frames * 2).fill(Infinity);
  const up = new Float64Array(data.frames * 2);
  const v = new Vector3();
  const turn = new Quaternion();
  for (let f = 0; f < data.frames; f++) {
    for (let j = 0; j < J; j++) {
      const R = j === table.hipsJoint ? table.hipsRotation : data.rotations;
      const o = j === table.hipsJoint ? f * 4 : (f * J + j) * 4;
      bones[j].quaternion.set(R[o], R[o + 1], R[o + 2], R[o + 3]);
    }
    // (a table told to lay the feet on her own sole: as its layer lays them)
    if (table.feet !== undefined)
      for (let k = 0; k < 2; k++) {
        const t = table.feet.turns;
        const laid = new Quaternion(t[k * 8], t[k * 8 + 1], t[k * 8 + 2], t[k * 8 + 3]);
        bones[table.feet.joints[k * 2]].quaternion.multiply(laid);
        const toe = table.feet.joints[k * 2 + 1];
        if (toe >= 0)
          bones[toe].quaternion
            .premultiply(laid.invert())
            .multiply(new Quaternion(t[k * 8 + 4], t[k * 8 + 5], t[k * 8 + 6], t[k * 8 + 7]));
      }
    bones[table.hipsJoint].position.set(0, table.hipsPosition[f * 3 + 1], 0);
    root.updateMatrixWorld(true);
    for (const [k, at] of feet.entries()) {
      heel[f * 2 + k] = at.foot.localToWorld(v.copy(at.tip)).y;
      ball[f * 2 + k] = at.toe.getWorldPosition(v).y - at.rest;
      if (at.last !== undefined) end[f * 2 + k] = at.last.getWorldPosition(v).y - at.lastRest;
      // (how far the foot is turned heel up of its own stand: where its "ahead" points)
      v.set(0, 0, 1).applyQuaternion(at.foot.getWorldQuaternion(turn).multiply(at.back));
      up[f * 2 + k] = (-Math.asin(Math.max(-1, Math.min(1, v.y))) * 180) / Math.PI;
    }
  }
  return { heel, ball, end, up };
}

/** The marks of the made walk well inside it: each foot's, as `[foot, frame]`. */
const LANDINGS: (readonly [number, number])[] = [];
for (let k = 0; k < 2; k++)
  for (let mark = FIRST + k * STEP; mark < 5 * FPS - 2 * STEP; mark += 2 * STEP)
    if (mark >= 2 * STEP) LANDINGS.push([k, mark]);

/** The feet laid on her own stand's sole; the performer of the made walks stands flat with every joint unturned. */
const OWN: MotionTableOptions = {
  feet: 'own',
  feetFlat: [{ foot: [0, 0, 0, 1] }, { foot: [0, 0, 0, 1] }],
};

/**
 * The made walk read on a build with a word, counted.
 *
 * @param build The build.
 * @param stand The word; absent: none is stated.
 * @param own Whether the feet are laid on her own stand's sole (`feet: 'own'`).
 * @returns The table, and at each landing (three frames before the mark to three after)
 *   the lowest the heel's tip goes against the floor, metres (under it: negative); on each
 *   leaving foot's last marked frame how far its lowest sole point is over the floor; the
 *   hips' largest change of height between two frames, and of that change.
 */
function counted(
  build: Build,
  stand?: MotionTableOptions['stand'],
  own = false,
): { table: MotionTable; heel: number[]; hang: number[]; move: number; jolt: number } {
  const table = buildMotionTable(
    setOf(walk()),
    rig(build),
    NAMES,
    undefined,
    stand === undefined && !own
      ? undefined
      : { ...(stand === undefined ? {} : { stand }), ...(own ? OWN : {}) },
  );
  const at = soles(build, table);
  const heel = LANDINGS.map(([k, mark]) => {
    let low = Infinity;
    for (let f = mark - 3; f <= mark + 3; f++) low = Math.min(low, at.heel[f * 2 + k]);
    return low;
  });
  const hang = LANDINGS.map(([k, mark]) => {
    // (the other foot's last marked frame is the second of this one's mark)
    const f = mark + 1;
    return Math.min(at.heel[f * 2 + 1 - k], at.ball[f * 2 + 1 - k]);
  });
  let move = 0;
  let jolt = 0;
  const y = (f: number): number => table.hipsPosition[f * 3 + 1];
  for (let f = 2 * STEP; f < 5 * FPS - 2 * STEP; f++) {
    move = Math.max(move, Math.abs(y(f + 1) - y(f)));
    jolt = Math.max(jolt, Math.abs(y(f + 1) - 2 * y(f) + y(f - 1)));
  }
  return { table, heel, hang, move, jolt };
}

describe('the made walk', () => {
  it('is marked down three frames after its heel bears, and until the frame before it leaves', () => {
    for (const [, build] of BUILDS) {
      const { table } = counted(build);
      for (const [k, mark] of LANDINGS) {
        for (let f = mark - 3; f < mark; f++)
          expect(table.contacts[f * 2 + k], `frame ${String(f)}`).toBe(0);
        for (let f = mark; f <= mark + 17; f++)
          expect(table.contacts[f * 2 + k], `frame ${String(f)}`).toBe(1);
        for (let f = mark + 18; f < mark + 2 * STEP; f++)
          expect(table.contacts[f * 2 + k], `frame ${String(f)}`).toBe(0);
      }
    }
  });
});

describe('a walk stood on the floor', () => {
  for (const [name, build] of BUILDS) {
    it(`with no word, the landing heel is under the floor at every landing (${name})`, () => {
      // Today's stand, by the middle of the joints of the feet marked down: the leaving
      // foot's heel is up, its middle with it, and the body is stood lower by that.
      const { heel } = counted(build);
      for (const low of heel) expect(low).toBeLessThan(-0.012);
    });

    it(`by her sole: the heel comes up, and not all the way (${name})`, () => {
      const off = counted(build);
      const sole = counted(build, 'sole');
      for (const [i, low] of sole.heel.entries()) {
        expect(low).toBeGreaterThan(off.heel[i] + 0.006);
        // (the heel bears before its mark: until then the body is stood on the leaving foot)
        expect(low).toBeLessThan(-0.005);
      }
    });

    it(`by every bearing foot: the floor goes from the leaving foot to the landing heel while both bear, and each keeps a share of what they disagree by (${name})`, () => {
      // (this made walk's two feet disagree: its landing heel goes 10 mm under the leaving
      // foot's level. The body is still on the leaving foot as the heel comes down and on
      // the landing foot as the other leaves: the heel is under the floor by less than the
      // 10 mm, and the leaving foot hangs by less than it does stood on the marks alone.
      // A skeleton on a raised heel is read with its feet laid on its own sole: as
      // performed its sole is tilted 29 degrees and no point of it says where the floor is)
      const own = build.raised > 0;
      const sole = counted(build, 'sole', own);
      const bearing = counted(build, 'bearing', own);
      for (const [i, low] of bearing.heel.entries()) {
        expect(low).toBeGreaterThan(-0.009);
        expect(low).toBeLessThan(-0.002);
        expect(bearing.hang[i]).toBeGreaterThan(0);
        expect(bearing.hang[i]).toBeLessThan(sole.hang[i] - 0.0005);
      }
    });

    it(`the hips: with every bearing foot, no faster between two frames and no rougher than today (${name})`, () => {
      const own = build.raised > 0;
      const off = counted(build, undefined, own);
      const bearing = counted(build, 'bearing', own);
      expect(bearing.move).toBeLessThanOrEqual(off.move);
      expect(bearing.jolt).toBeLessThanOrEqual(off.jolt);
      // (by her sole on the marks alone the level steps down as each late mark comes on:
      // on a raised heel as performed that is a little faster and rougher than today)
      const plain = counted(build);
      const sole = counted(build, 'sole');
      expect(sole.move).toBeLessThan(plain.move + 0.002);
      expect(sole.jolt).toBeLessThan(plain.jolt + 0.001);
    });
  }

  for (const [name, build] of BUILDS.slice(0, 2)) {
    it(`the hips change height by no more between two frames than the take's own largest change (${name})`, () => {
      // (by her sole on the marks: not on the raised heel, whose sole is pitched by the
      // take's foot, and whose heel's tip travels further up and down than the performer's
      // sole does)
      let own = 0;
      for (let f = 2 * STEP; f < 5 * FPS - 2 * STEP; f++)
        own = Math.max(own, Math.abs(hipsAt(f + 1) - hipsAt(f)));
      expect(counted(build, 'sole').move).toBeLessThanOrEqual(own);
    });
  }

  for (const [name, build] of BUILDS) {
    it(`by every bearing foot the hips never change height between two frames by more than the take's own largest change (${name})`, () => {
      // (the stand's own bound, on every build, the raised heel as performed too: what the
      // floor's changes would add over the take's own fastest is held back, and left on a
      // foot for a frame or two)
      let own = 0;
      for (let f = 0; f < 5 * FPS - 1; f++)
        own = Math.max(own, Math.abs(hipsAt(f + 1) - hipsAt(f)));
      expect(counted(build, 'bearing').move).toBeLessThanOrEqual(own + 1e-6);
    });
  }

  it('by every bearing foot a body that stands still is still followed when its floor drifts', () => {
    // The hips stay where they are for three seconds while both feet come up 20 mm under
    // them over two (a read's floor drifting under a standing body): the take's own hips
    // do not move at all, and the stand still keeps her soles on the floor (its bound is
    // never under 2 mm a frame).
    const { ankle: A } = PERFORMER;
    const frames = 3 * FPS;
    const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
    const root: number[] = [];
    const ones: number[] = [];
    const q = new Quaternion();
    const standY = PERFORMER.thigh + PERFORMER.shin + A - 0.03;
    for (let f = 0; f < frames; f++) {
      root.push(0, standY, 0);
      bones.Hips.push(0, 0, 0, 1);
      ones.push(1);
      const angles = legAngles(A + 0.02 * ease((f - 15) / 60), 0, 0, standY);
      for (const side of ['Left', 'Right'] as const)
        for (const [i, joint] of [`${side}Leg`, `${side}Shin`, `${side}Foot`].entries()) {
          q.setFromAxisAngle(X, angles[i]);
          bones[joint].push(q.x, q.y, q.z, q.w);
        }
    }
    const drift: MotionTakeSource = {
      name: 'drift',
      fps: FPS,
      frames,
      bones,
      root,
      contacts: { left: ones, right: [...ones] },
    };
    const table = buildMotionTable(setOf(drift), rig(), NAMES, undefined, { stand: 'bearing' });
    const at = soles(PERFORMER, table);
    for (let f = 0; f < frames; f++)
      expect(Math.abs(at.heel[f * 2]), `frame ${String(f)}`).toBeLessThan(0.0015);
    expect(table.hipsPosition[(frames - 1) * 3 + 1] - table.hipsPosition[1]).toBeLessThan(-0.019);
  });
});

describe('what the stand does not touch', () => {
  // Every array of a table but the hips' place.
  const rest = (table: MotionTable): unknown[] => [
    table.hipsRotation,
    table.rootStep,
    table.rootSpeed,
    table.travel,
    table.contacts,
    table.down,
    table.footYaw,
    table.features,
    table.mean,
    table.scale,
    table.standing,
    table.ahead,
    table.matchable,
    table.gaits.now,
    table.toStand,
  ];

  it('a table with no word, and with the word off, is the same table to the last number', () => {
    const plain = buildMotionTable(setOf(walk()), rig(), NAMES);
    for (const options of [undefined, {}, { stand: 'middle' }] as const) {
      const table = buildMotionTable(setOf(walk()), rig(), NAMES, undefined, options);
      expect(table.hipsPosition).toEqual(plain.hipsPosition);
      expect(rest(table)).toEqual(rest(plain));
    }
  });

  it('the marks, the features, the gaits and the hips over the ground are the same with the word on', () => {
    const plain = buildMotionTable(setOf(walk()), rig(), NAMES);
    for (const stand of ['sole', 'bearing'] as const) {
      const table = buildMotionTable(setOf(walk()), rig(), NAMES, undefined, { stand });
      expect(rest(table)).toEqual(rest(plain));
      let differs = 0;
      for (let f = 0; f < plain.data.frames; f++) {
        expect(table.hipsPosition[f * 3]).toBe(plain.hipsPosition[f * 3]);
        expect(table.hipsPosition[f * 3 + 2]).toBe(plain.hipsPosition[f * 3 + 2]);
        differs = Math.max(
          differs,
          Math.abs(table.hipsPosition[f * 3 + 1] - plain.hipsPosition[f * 3 + 1]),
        );
      }
      // (and the word did something: the hips' height is another)
      expect(differs).toBeGreaterThan(0.005);
    }
  });

  it('played, no joint of the move differs with the word on from with it off: only the hips’ height', () => {
    const data = setOf(walk());
    const body = (stand?: MotionTableOptions['stand']) => {
      const walker = new Object3D();
      const holder = new Object3D();
      const root = rig();
      walker.add(holder);
      holder.add(root);
      const table = buildMotionTable(
        data,
        rig(),
        NAMES,
        undefined,
        stand === undefined ? undefined : { stand },
      );
      const motion = createMotionLayer({
        root,
        table,
        onOffset: (x, z, turn) => {
          holder.position.set(x, 0, z);
          holder.rotation.y = turn;
        },
      });
      motion.on = true;
      const state = { x: 0, z: 0 };
      motion.play(data.takes[0].first);
      return {
        bones: JOINTS.map((name) => root.getObjectByName(name) as Bone),
        holder,
        state,
        step(dt: number): void {
          motion.restore();
          motion.update({ dt, x: state.x, z: state.z, yaw: 0, vx: 0, vz: SPEED });
          walker.position.set(state.x, 0, state.z);
          walker.updateMatrixWorld(true);
          state.x += motion.velocity[0] * dt;
          state.z += motion.velocity[1] * dt;
        },
      };
    };
    for (const stand of ['sole', 'bearing'] as const) {
      const plain = body();
      const on = body(stand);
      let higher = 0;
      for (let i = 0; i < 4 * 60; i++) {
        plain.step(1 / 60);
        on.step(1 / 60);
        for (const [j, bone] of on.bones.entries()) {
          const as = plain.bones[j];
          expect(bone.quaternion.toArray(), `${JOINTS[j]}, update ${String(i)}`).toEqual(
            as.quaternion.toArray(),
          );
          if (j > 0) expect(bone.position.toArray()).toEqual(as.position.toArray());
        }
        expect(on.bones[0].position.x).toBe(plain.bones[0].position.x);
        expect(on.bones[0].position.z).toBe(plain.bones[0].position.z);
        expect(on.holder.position.toArray()).toEqual(plain.holder.position.toArray());
        expect(on.state.z).toBe(plain.state.z);
        higher = Math.max(higher, on.bones[0].position.y - plain.bones[0].position.y);
      }
      expect(higher).toBeGreaterThan(0.005);
      expect(on.state.z).toBeGreaterThan(3);
    }
  });
});

describe('a flight is not pulled to the floor', () => {
  it('a run’s flight is the same with the word on as off, to the millimetre', () => {
    // A run at 3.6 m/s on the performer's build: each foot down for a third of a stride,
    // pitched 30 degrees heel up on the ball of it; both feet in the air between steps.
    const { ankle: A, ball: B, foot: L } = PERFORMER;
    const frames = 4 * FPS;
    const pitch = Math.PI / 6;
    const duty = 0.35;
    const stride = 2.4;
    const speed = 3.6;
    const up = (A - B) * Math.cos(pitch) + L * Math.sin(pitch);
    const back = L * Math.cos(pitch) - (A - B) * Math.sin(pitch);
    const reach = (duty * stride) / 2;
    const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
    const root: number[] = [];
    const q = new Quaternion();
    for (let f = 0; f < frames; f++) {
      const phase = ((f / FPS) * speed) / stride;
      const hipsY = 0.75 - 0.02 * (1 + Math.cos(2 * Math.PI * 2 * (phase - duty / 2)));
      root.push(0, hipsY, (f / FPS) * speed);
      bones.Hips.push(0, 0, 0, 1);
      for (const [k, side] of (['Left', 'Right'] as const).entries()) {
        const at = (phase + k * 0.5) % 1;
        const angles =
          at < duty
            ? legAngles(B + up, reach - (2 * reach * at) / duty + L - back, pitch, hipsY)
            : legAngles(
                B + up + 0.15 * Math.sin((Math.PI * (at - duty)) / (1 - duty)),
                -reach + (2 * reach * (at - duty)) / (1 - duty) + L - back,
                pitch,
                hipsY,
              );
        for (const [i, joint] of [`${side}Leg`, `${side}Shin`, `${side}Foot`].entries()) {
          q.setFromAxisAngle(X, angles[i]);
          bones[joint].push(q.x, q.y, q.z, q.w);
        }
      }
    }
    const run: MotionTakeSource = { name: 'run', fps: FPS, frames, bones, root };
    const off = buildMotionTable(setOf(run), rig(), NAMES);
    for (const stand of ['sole', 'bearing'] as const) {
      const on = buildMotionTable(setOf(run), rig(), NAMES, undefined, { stand });
      let flights = 0;
      for (let f = FPS; f < frames - FPS; f++) {
        expect(off.gaits.now[f]).toBe(GAIT_RUN);
        if (off.contacts[f * 2] === 1 || off.contacts[f * 2 + 1] === 1) continue;
        flights += 1;
        expect(
          Math.abs(on.hipsPosition[f * 3 + 1] - off.hipsPosition[f * 3 + 1]),
          `frame ${String(f)}`,
        ).toBeLessThan(0.001);
      }
      expect(flights).toBeGreaterThan(10);
    }
  });

  it('a jump from a stand keeps its height with every bearing foot counted', () => {
    // The body stands, goes up 30 cm with both feet off the floor for half a second, and
    // stands again; the feet hang toes down in the air. Neither foot is marked in the air,
    // and neither is under the floor there: the stand is carried straight across.
    const { ankle: A } = PERFORMER;
    const frames = 3 * FPS;
    const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
    const root: number[] = [];
    const ones: number[] = [];
    const q = new Quaternion();
    const standY = PERFORMER.thigh + PERFORMER.shin + A - 0.03;
    const height = (f: number): number => {
      const u = (f - 1.2 * FPS) / (0.5 * FPS);
      return u > 0 && u < 1 ? 0.3 * 4 * u * (1 - u) : 0;
    };
    for (let f = 0; f < frames; f++) {
      const h = height(f);
      root.push(0, standY + h, 0);
      bones.Hips.push(0, 0, 0, 1);
      ones.push(h > 0 ? 0 : 1);
      for (const side of ['Left', 'Right'] as const) {
        const angles = legAngles(A + h, 0, h > 0 ? 0.5 : 0, standY + h);
        for (const [i, joint] of [`${side}Leg`, `${side}Shin`, `${side}Foot`].entries()) {
          q.setFromAxisAngle(X, angles[i]);
          bones[joint].push(q.x, q.y, q.z, q.w);
        }
      }
    }
    const jump: MotionTakeSource = {
      name: 'jump',
      fps: FPS,
      frames,
      bones,
      root,
      contacts: { left: ones, right: [...ones] },
    };
    const stood = Math.round(0.5 * FPS);
    const top = Math.round(1.45 * FPS);
    for (const stand of ['middle', 'sole', 'bearing'] as const) {
      const table = buildMotionTable(setOf(jump), rig(), NAMES, undefined, { stand });
      const rose = table.hipsPosition[top * 3 + 1] - table.hipsPosition[stood * 3 + 1];
      expect(rose, stand).toBeGreaterThan(0.295);
      expect(rose, stand).toBeLessThan(0.305);
    }
  });
});

describe("a take’s feet laid on her own stand’s sole (`feet: 'own'`)", () => {
  /** The performer of the made walk stands flat with every joint unturned. */
  const FLAT = [{ foot: [0, 0, 0, 1] }, { foot: [0, 0, 0, 1] }];
  const RAISED = BUILDS[2][1];

  /**
   * A second of the performer standing still on both feet, flat, as a file states it.
   *
   * @returns The take.
   */
  function standing(): MotionTakeSource {
    const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
    const root: number[] = [];
    const down: number[] = [];
    const height = PERFORMER.thigh + PERFORMER.shin + PERFORMER.ankle;
    for (let f = 0; f < FPS; f++) {
      root.push(0, height, 0);
      down.push(1);
      for (const joint of JOINTS) bones[joint].push(0, 0, 0, 1);
    }
    return {
      name: 'made-stand',
      fps: FPS,
      frames: FPS,
      bones,
      root,
      contacts: { left: down, right: [...down] },
    };
  }

  /**
   * How far her sole is pitched, frame by frame, as a table has it: the sine of the angle of
   * the line from her heel's tip to the ball's sole point against the floor (over 0: heel up).
   *
   * @param build The build.
   * @param table The table.
   * @returns `frames x 2`.
   */
  function pitched(build: Build, table: MotionTable): Float64Array {
    const at = soles(build, table);
    const length = build.foot * (1 + HEEL_BACK);
    return at.heel.map((heel, i) => (heel - at.ball[i]) / length);
  }

  it('left out or `performed`: the table is the one it always was, and carries no turns', () => {
    for (const [, build] of BUILDS) {
      const plain = buildMotionTable(setOf(walk()), rig(build), NAMES);
      const said = buildMotionTable(setOf(walk()), rig(build), NAMES, undefined, {
        feet: 'performed',
      });
      expect(plain.feet).toBe(undefined);
      expect(said.feet).toBe(undefined);
      expect(said.hipsPosition).toEqual(plain.hipsPosition);
      expect(said.contacts).toEqual(plain.contacts);
    }
  });

  it('on the performer’s own build the turns are none, and the table’s hips stay where they were', () => {
    const plain = buildMotionTable(setOf(walk()), rig(), NAMES);
    const own = buildMotionTable(setOf(walk()), rig(), NAMES, undefined, {
      feet: 'own',
      feetFlat: FLAT,
    });
    expect(own.feet).toBeDefined();
    for (let k = 0; k < 4; k++) expect(own.feet?.turns[k * 4 + 3] ?? 0).toBeGreaterThan(0.999999);
    for (let i = 0; i < plain.hipsPosition.length; i++)
      expect(Math.abs(own.hipsPosition[i] - plain.hipsPosition[i])).toBeLessThan(1e-5);
  });

  it('a skeleton on a raised heel: as performed her sole is tilted toes up on every frame; laid on her own it rolls as the performer’s does', () => {
    const his = pitched(PERFORMER, buildMotionTable(setOf(walk()), rig(), NAMES));
    const performed = pitched(RAISED, buildMotionTable(setOf(walk()), rig(RAISED), NAMES));
    const table = buildMotionTable(setOf(walk()), rig(RAISED), NAMES, undefined, {
      feet: 'own',
      feetFlat: FLAT,
    });
    const own = pitched(RAISED, table);
    let tilted = 0;
    let apart = 0;
    for (let i = 2 * STEP * 2; i < his.length - 2 * STEP * 2; i++) {
      tilted = Math.max(tilted, his[i] - performed[i]);
      apart = Math.max(apart, Math.abs(own[i] - his[i]));
    }
    // (as performed: about the 29 degrees her foot joint rests turned by)
    expect(tilted).toBeGreaterThan(0.4);
    // (laid on her own sole: the performer's pitch within a degree, landing to push-off)
    expect(apart).toBeLessThan(0.02);
    // (and flat where his is flat: the heel's tip and the ball's point level at mid-stance)
    const at = soles(RAISED, table);
    for (const [k, mark] of LANDINGS)
      for (let f = mark + 4; f <= mark + 8; f++)
        expect(Math.abs(at.heel[f * 2 + k] - at.ball[f * 2 + k])).toBeLessThan(0.002);
    // (nothing of the marks changes, nor the travel: the ankle is where it was; the heights
    // a pose is matched by do, with the floor under her ball)
    const plain = buildMotionTable(setOf(walk()), rig(RAISED), NAMES);
    expect(table.contacts).toEqual(plain.contacts);
    expect(table.rootStep).toEqual(plain.rootStep);
    expect(table.hipsRotation).toEqual(plain.hipsRotation);
  });

  it('the performer’s flat foot is measured where the set stands still on both feet; a set that never stands leaves the word doing nothing', () => {
    const both = parseMotionSet({
      format: 'soma-motion',
      version: 1,
      name: 'stand',
      takes: [walk(), standing()],
    });
    const measured = buildMotionTable(both, rig(RAISED), NAMES, undefined, { feet: 'own' });
    const stated = buildMotionTable(both, rig(RAISED), NAMES, undefined, {
      feet: 'own',
      feetFlat: FLAT,
    });
    expect(measured.feet).toBeDefined();
    for (let i = 0; i < 16; i++)
      expect(Math.abs((measured.feet?.turns[i] ?? 9) - (stated.feet?.turns[i] ?? 0))).toBeLessThan(
        1e-5,
      );
    // (her foot joint rests turned 29 degrees: that is the turn)
    const half = Math.acos(Math.min(1, measured.feet?.turns[3] ?? 0));
    expect((2 * half * 180) / Math.PI).toBeGreaterThan(28.9);
    expect((2 * half * 180) / Math.PI).toBeLessThan(29.1);
    // (a set that walks: his foot at the middle of each stance on one foot alone, which in
    // the made walk is a frame after the heel begins to lift: within a degree of flat)
    const walks = setOf({ ...walk(), module: 'walk' });
    const walking = buildMotionTable(walks, rig(RAISED), NAMES, undefined, { feet: 'own' });
    const walked = (2 * Math.acos(Math.min(1, walking.feet?.turns[3] ?? 0)) * 180) / Math.PI;
    expect(walked).toBeGreaterThan(28);
    expect(walked).toBeLessThan(29.1);
    const never = buildMotionTable(setOf(walk()), rig(RAISED), NAMES, undefined, { feet: 'own' });
    expect(never.feet).toBe(undefined);
    expect(never.hipsPosition).toEqual(
      buildMotionTable(setOf(walk()), rig(RAISED), NAMES).hipsPosition,
    );
  });

  it('her stand as the caller gives it: a foot handed turned ten degrees is laid by ten degrees', () => {
    const tenth = (10 * Math.PI) / 180;
    const given = [0, 1].map(() => ({ foot: [Math.sin(tenth / 2), 0, 0, Math.cos(tenth / 2)] }));
    const table = buildMotionTable(setOf(walk()), rig(), NAMES, undefined, {
      feet: 'own',
      feetFlat: FLAT,
      feetRest: given,
    });
    for (let k = 0; k < 2; k++) {
      const half = Math.acos(Math.min(1, table.feet?.turns[k * 8 + 3] ?? 0));
      expect((2 * half * 180) / Math.PI).toBeGreaterThan(9.99);
      expect((2 * half * 180) / Math.PI).toBeLessThan(10.01);
    }
  });

  it('played: the layer lays the turn on the foot joints and on nothing else', () => {
    const data = setOf(walk());
    const body = (own: boolean) => {
      const root = rig(RAISED);
      // (the same table both times, once without its turns: the same frames are played)
      const whole = buildMotionTable(data, rig(RAISED), NAMES, undefined, {
        feet: 'own',
        feetFlat: FLAT,
      });
      const table = own ? whole : ({ ...whole, feet: undefined } as MotionTable);
      const motion = createMotionLayer({ root, table });
      motion.on = true;
      motion.play(data.takes[0].first);
      return {
        table,
        bones: JOINTS.map((name) => root.getObjectByName(name) as Bone),
        step(dt: number): void {
          motion.restore();
          motion.update({ dt, x: 0, z: 0, yaw: 0, vx: 0, vz: SPEED });
        },
      };
    };
    const plain = body(false);
    const on = body(true);
    const turns = on.table.feet?.turns ?? new Float32Array(16);
    const laid = new Quaternion();
    let turned = 0;
    for (let i = 0; i < 4 * 60; i++) {
      plain.step(1 / 60);
      on.step(1 / 60);
      for (const [j, bone] of on.bones.entries()) {
        const k = JOINTS[j] === 'LeftFoot' ? 0 : JOINTS[j] === 'RightFoot' ? 1 : -1;
        laid.copy(plain.bones[j].quaternion);
        if (k >= 0)
          laid.multiply(
            new Quaternion(turns[k * 8], turns[k * 8 + 1], turns[k * 8 + 2], turns[k * 8 + 3]),
          );
        const off = Math.max(
          Math.abs(bone.quaternion.x - laid.x),
          Math.abs(bone.quaternion.y - laid.y),
          Math.abs(bone.quaternion.z - laid.z),
          Math.abs(bone.quaternion.w - laid.w),
        );
        // (once the move has the body: before that every joint is eased in from her own
        // rest over a time set by the joint with furthest to go, and her rest foot is near
        // the foot as laid and far from the foot as performed)
        if (i >= 180) expect(off, `${JOINTS[j]}, update ${String(i)}`).toBeLessThan(1e-4);
        if (k >= 0) turned = Math.max(turned, bone.quaternion.angleTo(plain.bones[j].quaternion));
      }
    }
    expect(turned).toBeGreaterThan(0.5);
  });
});

describe("a walk that rolls over its toes, stood by every bearing foot (`stand: 'bearing'`)", () => {
  /** A rig with toes: the toe's end 65 mm ahead of the ball joint, 15 mm over the floor at rest. */
  const TOES = 0.065;
  const END = 0.015;
  const TOED: Build = { ...PERFORMER, toes: TOES, end: END };
  const TOED_RAISED: Build = { ...BUILDS[2][1], toes: 0.07, end: 0.016 };
  const ROLL_JOINTS = [...JOINTS, 'LeftToeBase', 'RightToeBase'];
  /** The heel up when the toes leave, and how far the toe joint bends before the foot rolls onto the toe's end, radians. */
  const ROLL_UP = (60 * Math.PI) / 180;
  const BEND = (15 * Math.PI) / 180;
  /** The frames of its stride a foot is stated down (to the heel's lift), and the last its toes are down. */
  const STATED = 10;
  const OFF = 20;

  /**
   * One foot of the rolled walk at a frame of its own stride (-3 to 28), as `footAt`, but
   * its push-off is the performer's: the heel lifts about the ball while the toe joint
   * bends (to 15 degrees), then the foot rolls on over the toe's END, which stays where it
   * is until the toes leave at 60 degrees heel up (frame 20); the ball is then 46 mm up.
   *
   * @param j Frames after the heel is down.
   * @param dip How far under the leaving foot's level the landing heel's tip goes, metres.
   * @param clear How high the swung foot is carried, metres.
   * @returns The ankle, the foot's pitch and the toe joint's bend.
   */
  function rolledAt(
    j: number,
    dip: number,
    clear: number,
  ): { y: number; z: number; pitch: number; bend: number } {
    const { ankle: A, ball: B, foot: L } = PERFORMER;
    if (j <= 8) {
      const under = j < 0 ? [0.2, 0.7, 1][j + 3] * dip : dip * (1 - j / 8);
      const pitch = j < 3 ? (-TOES_UP * (3 - j)) / 6 : 0;
      const y = -under + A * Math.cos(pitch) - HEEL_BACK * L * Math.sin(pitch);
      return { y, z: j < 0 ? -GLIDE[j + 3] : 0, pitch, bend: 0 };
    }
    const rolling = (at: number): { y: number; z: number; pitch: number; bend: number } => {
      const pitch = ROLL_UP * ease((at - 8) / (OFF - 8));
      const bend = Math.min(pitch, BEND);
      const toe = pitch - bend;
      // (the ball joint about the toe's end, then the ankle about the ball joint)
      const by = END + (B - END) * Math.cos(toe) + TOES * Math.sin(toe);
      const bz = L + TOES + (B - END) * Math.sin(toe) - TOES * Math.cos(toe);
      return {
        y: by + (A - B) * Math.cos(pitch) + L * Math.sin(pitch),
        z: bz + (A - B) * Math.sin(pitch) - L * Math.cos(pitch),
        pitch,
        bend,
      };
    };
    if (j <= OFF) return rolling(j);
    const from = rolling(OFF);
    const to = rolledAt(-3, dip, clear);
    const u = (j - OFF) / (29 - OFF);
    return {
      y: from.y + (to.y - from.y) * u + clear * Math.sin(Math.PI * u),
      z: from.z + ((2 * STEP * SPEED) / FPS + to.z - from.z) * u,
      pitch: from.pitch + (to.pitch - from.pitch) * u,
      bend: from.bend * (1 - u),
    };
  }

  /**
   * The rolled walk as a file states it: a foot is stated down from the frame after its
   * heel is down to the frame its heel lifts, as a set's marks are; the toes leave ten
   * frames later.
   *
   * @param dip How far the two feet disagree about the floor at a landing, metres.
   * @param clear How high the swung foot is carried, metres.
   * @returns The take.
   */
  function rolledWalk(dip = 0, clear = 0.05, stated = STATED): MotionTakeSource {
    const frames = 5 * FPS;
    const bones: Record<string, number[]> = Object.fromEntries(ROLL_JOINTS.map((j) => [j, []]));
    const root: number[] = [];
    const contacts = { left: [] as number[], right: [] as number[] };
    const q = new Quaternion();
    for (let f = 0; f < frames; f++) {
      const hipsZ = (f * SPEED) / FPS;
      root.push(0, hipsAt(f), hipsZ);
      bones.Hips.push(0, 0, 0, 1);
      for (const [k, side] of (['Left', 'Right'] as const).entries()) {
        const { j, mark } = strideAt(f, k);
        const at = rolledAt(j, dip, clear);
        const planted = ((mark + STEP / 2) * SPEED) / FPS;
        const angles = [...legAngles(at.y, planted + at.z - hipsZ, at.pitch, hipsAt(f)), -at.bend];
        for (const [i, part] of ['Leg', 'Shin', 'Foot', 'ToeBase'].entries()) {
          q.setFromAxisAngle(X, angles[i]);
          bones[`${side}${part}`].push(q.x, q.y, q.z, q.w);
        }
        contacts[k === 0 ? 'left' : 'right'].push(j >= 1 && j <= stated ? 1 : 0);
      }
    }
    return { name: 'rolled-walk', fps: FPS, frames, bones, root, contacts };
  }

  /**
   * The rolled walk read on a build, counted through each step well inside it.
   *
   * @param build The build.
   * @param options The table's words.
   * @param dip How far the two feet disagree at a landing.
   * @param clear How high the swung foot is carried.
   * @returns Per step: the furthest the toe's end is from the floor between the heel's lift
   *   and the toes' leaving (over it: positive), the heel up when the toe's end is first a
   *   centimetre off the floor (degrees), the furthest the landing heel is from the floor
   *   in its first four frames down; and the hips' largest change between two frames.
   */
  function rolled(
    build: Build,
    options: MotionTableOptions | undefined,
    dip = 0,
    clear = 0.05,
    stated = STATED,
  ): { table: MotionTable; toes: number[]; leaves: number[]; heel: number[]; move: number } {
    const table = buildMotionTable(
      setOf(rolledWalk(dip, clear, stated)),
      rig(build),
      NAMES,
      undefined,
      options,
    );
    const at = soles(build, table);
    const toes: number[] = [];
    const leaves: number[] = [];
    const heel: number[] = [];
    for (const [k, mark] of LANDINGS) {
      let far = 0;
      for (let f = mark + 9; f <= mark + OFF; f++)
        if (Math.abs(at.end[f * 2 + k]) > Math.abs(far)) far = at.end[f * 2 + k];
      toes.push(far);
      let f = mark + 9;
      while (f < mark + 28 && at.end[f * 2 + k] < 0.01) f++;
      leaves.push(at.up[f * 2 + k]);
      let off = 0;
      for (let g = mark; g <= mark + 3; g++)
        if (Math.abs(at.heel[g * 2 + k]) > Math.abs(off)) off = at.heel[g * 2 + k];
      heel.push(off);
    }
    let move = 0;
    const y = (f: number): number => table.hipsPosition[f * 3 + 1];
    for (let f = 2 * STEP; f < 5 * FPS - 2 * STEP; f++)
      move = Math.max(move, Math.abs(y(f + 1) - y(f)));
    return { table, toes, leaves, heel, move };
  }

  it('a foot stated down through its roll is stood on its toe’s end; by the marks and two sole points alone it is stood on a ball that is in the air', () => {
    // (as the levelled set states its feet: down until the toes leave. By the ball and the
    // heel's tip alone, `'sole'`, the lowest point of such a foot is its ball, 40 mm up by
    // then: the body is pulled down after it and the toes and the landing heel are put a
    // centimetre under the floor)
    const two = rolled(TOED, { stand: 'sole' }, 0, 0.05, OFF);
    const three = rolled(TOED, { stand: 'bearing' }, 0, 0.05, OFF);
    for (const [i, far] of three.toes.entries()) {
      expect(two.toes[i]).toBeLessThan(-0.008);
      expect(two.heel[i]).toBeLessThan(-0.008);
      expect(Math.abs(far)).toBeLessThan(0.002);
      expect(Math.abs(three.heel[i])).toBeLessThan(0.002);
    }
  });

  it('where the two feet agree about the floor both stand on it, from the heel’s landing to the toes’ leaving, whatever the marks say', () => {
    // (stated down to the heel's lift, as the shipped set's marks are, or through the roll)
    let own = 0;
    for (let f = 2 * STEP; f < 5 * FPS - 2 * STEP; f++)
      own = Math.max(own, Math.abs(hipsAt(f + 1) - hipsAt(f)));
    for (const stated of [STATED, OFF]) {
      const c = rolled(TOED, { stand: 'bearing' }, 0, 0.05, stated);
      for (const [i, far] of c.toes.entries()) {
        expect(Math.abs(far), `toes, stated to ${String(stated)}`).toBeLessThan(0.002);
        expect(Math.abs(c.heel[i]), `heel, stated to ${String(stated)}`).toBeLessThan(0.002);
        // (the toes leave as the take has them leave: at 60 degrees heel up on its frame
        // 20; the first frame they are a centimetre up is the next, at 52)
        expect(c.leaves[i]).toBeGreaterThan(50);
      }
      expect(c.move).toBeLessThanOrEqual(own);
    }
  });

  it('red before this rule: where the two feet disagree, the rear toes are lifted by less than half of it and the front heel is under by the rest', () => {
    // (the landing heel 10 mm under the level the rear toes stand on: the floor goes from
    // the rear toes to the front heel eased over the frames both bear. Stood on the lowest
    // counted point instead, the rear toes hang by 6 mm and more from the frame the heel is
    // marked)
    const sole = rolled(TOED, { stand: 'sole' }, DIP);
    const c = rolled(TOED, { stand: 'bearing' }, DIP);
    for (const [i, far] of c.toes.entries()) {
      expect(sole.toes[i]).toBeGreaterThan(0.006);
      expect(far).toBeGreaterThan(0);
      expect(far).toBeLessThan(0.005);
      expect(c.heel[i]).toBeLessThan(0);
      expect(c.heel[i]).toBeGreaterThan(-0.007);
      expect(far - c.heel[i]).toBeLessThan(DIP + 0.001);
    }
  });

  it('toes swung low past the floor are not down: the stand is the same as with the foot carried high', () => {
    const high = rolled(TOED, { stand: 'bearing' });
    const low = rolled(TOED, { stand: 'bearing' }, 0, 0.02);
    // (carried 20 mm high the toe's end is within a centimetre of the floor for two frames
    // after it leaves, travelling at 4 m/s)
    for (const [i, up] of low.leaves.entries()) expect(up).toBeLessThan(high.leaves[i] - 10);
    let differs = 0;
    for (let f = 0; f < high.table.data.frames; f++)
      differs = Math.max(
        differs,
        Math.abs(low.table.hipsPosition[f * 3 + 1] - high.table.hipsPosition[f * 3 + 1]),
      );
    expect(differs).toBeLessThan(0.001);
  });

  it('with the feet laid on her own sole the toe’s end is read as the layer lays the toe joint: a skeleton on a raised heel rolls onto its toes as the performer does', () => {
    const his = rolled(TOED, { stand: 'bearing' });
    const hers = rolled(TOED_RAISED, { stand: 'bearing', ...OWN });
    const performed = rolled(TOED_RAISED, { stand: 'bearing' });
    for (const [i, far] of hers.toes.entries()) {
      // (as performed her sole is tilted 29 degrees toes up: the toes never come down)
      expect(performed.toes[i]).toBeGreaterThan(0.1);
      // (laid on her own: her foot is longer than his, so through the frames both feet
      // bear her rear toes are over the floor her front foot stands on, by 17 mm at most;
      // never under it, and the heel lands on it)
      expect(far).toBeGreaterThan(-0.002);
      expect(far).toBeLessThan(0.02);
      expect(Math.abs(hers.heel[i])).toBeLessThan(0.002);
      expect(Math.abs(hers.leaves[i] - his.leaves[i])).toBeLessThan(5);
    }
  });

  it('a jump whose toes point down as they leave keeps its height', () => {
    // (the jump of "a flight is not pulled to the floor", on a rig with toes, the feet
    // pointed 21 degrees down in the air: in the first frame off the floor, the body 75 mm
    // up, the toe's end is still 9 mm from it, and in the last frame before it lands)
    const { ankle: A } = PERFORMER;
    const frames = 3 * FPS;
    const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
    const root: number[] = [];
    const ones: number[] = [];
    const q = new Quaternion();
    const standY = PERFORMER.thigh + PERFORMER.shin + A - 0.03;
    const height = (f: number): number => {
      const u = (f - 1.2 * FPS) / (0.5 * FPS);
      return u > 0 && u < 1 ? 0.3 * 4 * u * (1 - u) : 0;
    };
    for (let f = 0; f < frames; f++) {
      const h = height(f);
      root.push(0, standY + h, 0);
      bones.Hips.push(0, 0, 0, 1);
      ones.push(h > 0 ? 0 : 1);
      for (const side of ['Left', 'Right'] as const) {
        const angles = legAngles(A + h, 0, h > 0 ? 0.37 : 0, standY + h);
        for (const [i, joint] of [`${side}Leg`, `${side}Shin`, `${side}Foot`].entries()) {
          q.setFromAxisAngle(X, angles[i]);
          bones[joint].push(q.x, q.y, q.z, q.w);
        }
      }
    }
    const jump: MotionTakeSource = {
      name: 'jump',
      fps: FPS,
      frames,
      bones,
      root,
      contacts: { left: ones, right: [...ones] },
    };
    const table = buildMotionTable(setOf(jump), rig(TOED), NAMES, undefined, { stand: 'bearing' });
    const y = (f: number): number => table.hipsPosition[f * 3 + 1];
    const stood = Math.round(0.5 * FPS);
    for (let f = stood; f < frames - stood; f++)
      expect(y(f) - y(stood), `frame ${String(f)}`).toBeGreaterThan(height(f) - 0.002);
    expect(y(Math.round(1.45 * FPS)) - y(stood)).toBeLessThan(0.305);
  });
});
