import { Bone, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { GAIT_STAND, MOTION_SERVES } from './gait';
import {
  buildMotionTable,
  parseMotionSet,
  type MotionRigNames,
  type MotionTable,
  type MotionTakeSource,
} from './motionData';
import { createMotionLayer, type MotionLayerOptions } from './motionLayer';

/**
 * Turns on the spot a set marks (`kind: 'turn'`, `turns: [{ from, to, pace }]`): how the
 * marks are read, and how a standing body whose game turns its facing is turned by them.
 */

const THIGH = 0.42;
const SHIN = 0.42;
const ANKLE = 0.06;
const HIPS_Y = 0.8;
const FPS = 30;
const JOINTS = ['Hips', 'LeftLeg', 'LeftShin', 'LeftFoot', 'RightLeg', 'RightShin', 'RightFoot'];
const NAMES: MotionRigNames = {
  hips: 'Hips',
  legs: [
    { thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' },
    { thigh: 'RightLeg', shin: 'RightShin', foot: 'RightFoot', toe: 'RightToeBase' },
  ],
};
const DEG = Math.PI / 180;

/**
 * A pelvis on two legs, standing.
 *
 * @returns The rig root and its bones by name.
 */
function rig(): { root: Object3D; bones: Map<string, Bone> } {
  const root = new Object3D();
  const bones = new Map<string, Bone>();
  const make = (name: string, parent: Object3D, x: number, y: number, z: number): Bone => {
    const b = new Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    bones.set(name, b);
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
    make(`${side}ToeBase`, foot, 0, -0.04, 0.12);
  }
  return { root, bones };
}

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);

/**
 * A leg's three turns (thigh, shin, foot, about X) that put its ankle at `(y, z)` under its
 * hip, the knee forward and the sole flat.
 *
 * @param y The ankle's height over the floor.
 * @param z The ankle ahead of (+) or behind the hips.
 * @returns The three angles.
 */
function legAngles(y: number, z: number): [number, number, number] {
  const ty = y - HIPS_Y;
  const d = Math.min(Math.hypot(ty, z), (THIGH + SHIN) * 0.9999);
  const line = Math.atan2(-z, -ty);
  const atHip = Math.acos((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d));
  const knee = Math.PI - Math.acos((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN));
  const thigh = line - atHip;
  return [thigh, knee, -(thigh + knee)];
}

/** One turn of a turning take: the angle (left positive), the seconds it takes, how fast the hips travel in it. */
interface Turn {
  angle: number;
  seconds: number;
  travel: number;
}

/**
 * A take of turns on the spot: it stands a second, then for each turn turns the body round
 * by stepping (one foot off the floor at a time, the hips travelling a little) and stands a
 * second and a half. With `pace`, the file marks each turn from its last standing frame to
 * its first standing frame after, at that pace; with `'note'`, it lists them with no pace
 * (an older file's list); with `null`, it says nothing.
 *
 * @param name The take's name.
 * @param turns Its turns, in order.
 * @param pace How the file marks them.
 * @returns The take, as a file states it.
 */
function turnTake(
  name: string,
  turns: readonly Turn[],
  pace: 'easy' | 'quick' | 'note' | null,
): MotionTakeSource {
  const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const root: number[] = [];
  const marks: { from: number; to: number; turnDeg: number; pace?: string }[] = [];
  const q = new Quaternion();
  let x = 0;
  let z = 0;
  let yaw = 0;
  let frame = 0;
  const push = (phase: number, lift: number): void => {
    root.push(x, HIPS_Y, z);
    q.setFromAxisAngle(Y, yaw);
    bones.Hips.push(q.x, q.y, q.z, q.w);
    for (const [k, side] of (['Left', 'Right'] as const).entries()) {
      const p = (phase + k * 0.5) % 1;
      // (each foot off the floor for half of the turn's cycle, in turn)
      const up = p < 0.5 ? lift * Math.sin(Math.PI * (p / 0.5)) : 0;
      const angles = legAngles(ANKLE + up, 0);
      for (const [i, joint] of [`${side}Leg`, `${side}Shin`, `${side}Foot`].entries()) {
        q.setFromAxisAngle(X, angles[i]);
        bones[joint].push(q.x, q.y, q.z, q.w);
      }
    }
    frame += 1;
  };
  for (let f = 0; f < FPS; f++) push(0, 0);
  for (const turn of turns) {
    const n = Math.round(turn.seconds * FPS);
    const from = frame - 1;
    for (let f = 0; f < n; f++) {
      const u = (f + 1) / n;
      // (fastest half way through; two steps to a turn)
      const rate = (turn.angle * (1 - Math.cos(2 * Math.PI * u))) / turn.seconds;
      yaw += rate / FPS;
      const going = turn.travel * Math.sin(Math.PI * u);
      x += (Math.sin(yaw) * going) / FPS;
      z += (Math.cos(yaw) * going) / FPS;
      push(u, 0.1);
    }
    marks.push({
      from,
      to: frame,
      turnDeg: turn.angle / DEG,
      ...(pace === 'note' || pace === null ? {} : { pace }),
    });
    for (let f = 0; f < 1.5 * FPS; f++) push(0, 0);
  }
  return {
    name,
    module: 'idle',
    fps: FPS,
    frames: frame,
    bones,
    root,
    ...(pace === null ? {} : { kind: 'turn', turns: marks }),
  };
}

/**
 * A take that stands a second, walks three and stands two.
 *
 * @param name The take's name.
 * @returns The take, as a file states it.
 */
function walkTake(name: string): MotionTakeSource {
  const frames = 7 * FPS;
  const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const root: number[] = [];
  const q = new Quaternion();
  let z = 0;
  let phase = 0;
  for (let f = 0; f < frames; f++) {
    const t = f / FPS;
    const speed = 1.3 * Math.min(1, Math.max(0, t - 1), Math.max(0, 5 - t));
    z += speed / FPS;
    phase = (phase + speed / FPS / 1.3) % 1;
    root.push(0, HIPS_Y, z);
    bones.Hips.push(0, 0, 0, 1);
    for (const [k, side] of (['Left', 'Right'] as const).entries()) {
      const p = (phase + k * 0.5) % 1;
      const amount = Math.min(1, speed / 1.3);
      const reach = 0.39 * amount;
      const angles =
        p < 0.6
          ? legAngles(ANKLE, reach - (2 * reach * p) / 0.6)
          : legAngles(
              ANKLE + 0.12 * amount * Math.sin((Math.PI * (p - 0.6)) / 0.4),
              -reach + (2 * reach * (p - 0.6)) / 0.4,
            );
      for (const [i, joint] of [`${side}Leg`, `${side}Shin`, `${side}Foot`].entries()) {
        q.setFromAxisAngle(X, angles[i]);
        bones[joint].push(q.x, q.y, q.z, q.w);
      }
    }
  }
  return { name, module: 'walk', fps: FPS, frames, bones, root };
}

/** Unhurried turns: a quarter each way and a half turn by the right, the hips nearly still. */
const EASY: readonly Turn[] = [
  { angle: 90 * DEG, seconds: 1.2, travel: 0.1 },
  { angle: -90 * DEG, seconds: 1.2, travel: 0.1 },
  { angle: -180 * DEG, seconds: 2.6, travel: 0.1 },
];
/** Quick pivots: a half turn each way in 0.6 s, the hips travelling as fast as a walk. */
const QUICK: readonly Turn[] = [
  { angle: 170 * DEG, seconds: 0.6, travel: 1.2 },
  { angle: -170 * DEG, seconds: 0.6, travel: 1.2 },
];

/**
 * A table of the takes given, read on the test's rig.
 *
 * @param takes The takes.
 * @returns The table.
 */
function tableOf(...takes: MotionTakeSource[]): MotionTable {
  const data = parseMotionSet({ format: 'soma-motion', version: 1, name: 'turns', takes });
  return buildMotionTable(data, rig().root, NAMES);
}

const wrap = (a: number): number => {
  let x = a % (2 * Math.PI);
  if (x > Math.PI) x -= 2 * Math.PI;
  if (x < -Math.PI) x += 2 * Math.PI;
  return x;
};

/** What a turn on the spot came to. */
interface Turned {
  /** The marked turns played (indices into the table's list), in order; -1 for frames of a take outside any. */
  turns: number[];
  /** The frames played inside marked turns, in order, each against its turn's first frame. */
  frames: number[];
  /** Jumps from the moment asked on. */
  jumps: number;
  /** How far the takes turned the body themselves, and how far anything else did, radians (the way asked positive). */
  byTake: number;
  byPull: number;
  /** How far the body was turned before a take had it, radians. */
  before: number;
  /** How far from the facing asked the body was at the end, and the furthest it went past it, radians. */
  left: number;
  past: number;
  /** Seconds until it faced within 5 degrees of the facing asked, and stayed. */
  seconds: number;
  /** The takes that had the body. */
  takes: string[];
}

/**
 * Stand a body, then turn its game's facing by an angle: at once, or at `rate` radians a
 * second.
 *
 * @param table The set.
 * @param angle The angle, radians (left positive).
 * @param rate Radians a second, or 0 for at once.
 * @param options The layer's options.
 * @param seconds How long from the moment asked.
 * @returns What the turn came to.
 */
function turnOnTheSpot(
  table: MotionTable,
  angle: number,
  rate = 0,
  options: Partial<MotionLayerOptions> = {},
  seconds = 6,
): Turned {
  const { root, bones } = rig();
  const layer = createMotionLayer({ root, table, ...options });
  layer.on = true;
  const dt = 1 / 60;
  const frame = { dt, x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
  const rest = new Map([...bones].map(([name, b]) => [name, b.quaternion.clone()]));
  const out: Turned = {
    turns: [],
    frames: [],
    jumps: 0,
    byTake: 0,
    byPull: 0,
    before: 0,
    left: 0,
    past: 0,
    seconds: 0,
    takes: [],
  };
  const side = Math.sign(angle) || 1;
  const STAND = 30;
  let yawWas = 0;
  let turned = 0;
  let jumpsAt = 0;
  let had = false;
  for (let i = 0; i < STAND + seconds * 60; i++) {
    const t = (i - STAND + 1) * dt;
    if (i >= STAND) frame.yaw = rate > 0 ? side * Math.min(Math.abs(angle), rate * t) : angle;
    layer.restore();
    for (const [name, b] of bones) b.quaternion.copy(rest.get(name) as Quaternion);
    layer.update(frame);
    frame.x += layer.velocity[0] * dt;
    frame.z += layer.velocity[1] * dt;
    if (i === STAND - 1) jumpsAt = layer.debug.jumps;
    const yaw = layer.debug.root[2];
    const step = wrap(yaw - yawWas);
    yawWas = yaw;
    if (i < STAND) continue;
    turned += step;
    const at = layer.engaged ? layer.debug.at : -1;
    if (at >= 0) had = true;
    const take = at >= 0 ? layer.carried[2] * dt : 0;
    out.byTake += take * side;
    out.byPull += (step - take) * side;
    if (!had) out.before += Math.abs(step);
    out.past = Math.max(out.past, turned * side - Math.abs(angle));
    if (at >= 0) {
      const name = layer.debug.take;
      if (out.takes[out.takes.length - 1] !== name) out.takes.push(name);
      const k = table.turnAt[at];
      if (out.turns[out.turns.length - 1] !== k) out.turns.push(k);
      if (k >= 0) out.frames.push(at - table.turns[k].from);
    }
    out.left = Math.abs(wrap(angle - yaw));
    if (out.left > 5 * DEG) out.seconds = t;
  }
  out.jumps = layer.debug.jumps - jumpsAt;
  return out;
}

describe('the turns on the spot a set marks', () => {
  const easy = turnTake('easy', EASY, 'easy');
  const quick = turnTake('quick', QUICK, 'quick');
  const walk = walkTake('walk');

  it('are read: how far each turns the body, its pace, and the frames it runs over', () => {
    const table = tableOf(easy, quick, walk);
    // (as the table reads the root on this rig: within a few degrees of what was performed)
    const stated = [90, -90, -180, 170, -170];
    expect(table.turns).toHaveLength(stated.length);
    for (const [k, turn] of table.turns.entries())
      expect(Math.abs(turn.turn / DEG - stated[k])).toBeLessThan(10);
    expect(table.turns.map((t) => t.quick)).toEqual([false, false, false, true, true]);
    for (const [k, turn] of table.turns.entries()) {
      expect(table.turnAt[turn.from]).toBe(k);
      expect(table.turnAt[turn.to - 1]).toBe(k);
      expect(table.turnAt[turn.to]).toBe(-1);
      // (what the take still turns: all of it at the first frame, none of it at the end)
      expect(table.turnLeft[turn.from]).toBeCloseTo(turn.turn, 4);
      expect(Math.abs(table.turnLeft[turn.to - 1])).toBeLessThan(5 * DEG);
    }
  });

  it('are turns on the spot and nothing else: never where a search lands, never the start of a walk', () => {
    const table = tableOf(easy, quick, walk);
    const leaving =
      MOTION_SERVES.enterWalk | MOTION_SERVES.enterRun | MOTION_SERVES.walk | MOTION_SERVES.run;
    for (const turn of table.turns) {
      for (let f = turn.from + 1; f < turn.to; f++) expect(table.matchable[f]).toBe(0);
      // (the stand it begins in is a place to stand, and no move-off: every frame up to
      // the turn either stands so, or is the turn's and not searched)
      for (let f = turn.from - 20; f <= turn.from; f++) {
        if (table.matchable[f] === 0) continue;
        expect(table.gaits.now[f]).toBe(GAIT_STAND);
        expect(table.gaits.serves[f] & leaving).toBe(0);
        expect(table.gaits.serves[f] & MOTION_SERVES.stand).not.toBe(0);
      }
      expect(table.matchable[turn.from - 20]).toBe(1);
    }
    // (the walk's own stand is still the start of a walk)
    expect(table.gaits.entries[1]).toBeGreaterThan(0);
    // The same takes with no marks: the quick pivot's hips travel as fast as a walk, and
    // its frames are ones a search may land on (what made a standing body hop on the spot).
    const unmarked = tableOf(turnTake('easy', EASY, null), turnTake('quick', QUICK, null), walk);
    const pivot = unmarked.data.takes[1].first + FPS + 9;
    expect(unmarked.matchable[pivot]).toBe(1);
    expect(unmarked.gaits.now[pivot]).not.toBe(GAIT_STAND);
  });

  it('are not read from a list that states no pace: the take is read as before', () => {
    const noted = tableOf(turnTake('easy', EASY, 'note'), turnTake('quick', QUICK, 'note'), walk);
    const plain = tableOf(turnTake('easy', EASY, null), turnTake('quick', QUICK, null), walk);
    expect(noted.turns).toHaveLength(0);
    expect(Array.from(noted.matchable)).toEqual(Array.from(plain.matchable));
    expect(Array.from(noted.gaits.serves)).toEqual(Array.from(plain.gaits.serves));
    expect(Array.from(noted.features)).toEqual(Array.from(plain.features));
  });

  it('ignores a mark that is not whole', () => {
    const broken = turnTake('easy', EASY, 'easy');
    (broken as { turns?: unknown }).turns = [
      { from: 5, to: 4, pace: 'easy' },
      { from: -1, to: 20, pace: 'easy' },
      { from: 10, to: 1e9, pace: 'easy' },
      { from: 'a', to: 40, pace: 'easy' },
      { from: 10, to: 40, pace: 'brisk' },
      null,
      { from: 29, to: 66, pace: 'easy' },
    ];
    const table = tableOf(broken, walk);
    expect(table.turns).toHaveLength(1);
    expect(table.turns[0].from - table.data.takes[0].first).toBe(29);
  });
});

describe('a standing body whose game turns its facing, on a set that marks its turns', () => {
  const table = tableOf(
    turnTake('easy', EASY, 'easy'),
    turnTake('quick', QUICK, 'quick'),
    walkTake('walk'),
  );

  it.each([
    ['a quarter to the left', 90],
    ['a quarter to the right', -90],
    ['a half turn', 180],
    ['a half turn the other way', -180],
    ['an angle between the takes', 120],
    ['a small turn', -50],
  ] as const)('is turned by one marked turn, whole, and by nothing else (%s)', (_words, deg) => {
    const turn = turnOnTheSpot(table, deg * DEG);
    // (one marked turn, from its first frame to its last, every frame in order)
    expect(turn.turns.filter((k) => k >= 0)).toHaveLength(1);
    expect(turn.frames[0]).toBe(0);
    for (let k = 1; k < turn.frames.length; k++)
      expect(turn.frames[k] - turn.frames[k - 1]).toBeGreaterThanOrEqual(0);
    for (let k = 1; k < turn.frames.length; k++)
      expect(turn.frames[k] - turn.frames[k - 1]).toBeLessThanOrEqual(1);
    const marked = table.turns[turn.turns.find((k) => k >= 0) ?? 0];
    expect(turn.frames[turn.frames.length - 1]).toBe(marked.to - marked.from - 1);
    // (the take makes the turn; what else turns the body is next to nothing)
    // (a half turn is made either way round)
    expect(Math.abs(turn.byTake)).toBeGreaterThan(Math.abs(deg) * DEG - 4 * DEG);
    expect(Math.abs(turn.byPull)).toBeLessThan(4 * DEG);
    expect(turn.before).toBeLessThan(1 * DEG);
    // (it arrives, and does not pass the way asked)
    expect(turn.left).toBeLessThan(2 * DEG);
    expect(turn.past).toBeLessThan(3 * DEG);
  });

  it('takes the quick turn by default and the easy one when asked, where both cover the angle', () => {
    const quickly = turnOnTheSpot(table, -180 * DEG);
    expect(quickly.takes[0]).toBe('quick');
    expect(quickly.seconds).toBeLessThan(1.2);
    const easily = turnOnTheSpot(table, -180 * DEG, 0, { turn: 'easy' });
    expect(easily.takes[0]).toBe('easy');
    expect(easily.seconds).toBeGreaterThan(2);
    // (the option can be set on the layer afterwards too)
    const { root } = rig();
    const layer = createMotionLayer({ root, table });
    expect(layer.turn).toBe('quick');
    layer.turn = 'easy';
    expect(layer.turn).toBe('easy');
  });

  it('takes the other pace where the pace asked has no turn that covers the angle', () => {
    // (the easy takes have a quarter to the left and no more: a half turn asked easy, by the
    // left, is the quick one's, or the easy half turn by the right)
    const turn = turnOnTheSpot(table, 180 * DEG, 0, { turn: 'easy' });
    expect(turn.turns.filter((k) => k >= 0)).toHaveLength(1);
    expect(turn.left).toBeLessThan(2 * DEG);
    // (a quarter asked quick: the quick takes only make half turns: the easy quarter)
    const quarter = turnOnTheSpot(table, 90 * DEG);
    expect(quarter.takes[0]).toBe('easy');
  });

  it('waits for a facing still being turned and then makes one turn for the whole angle', () => {
    // (a third-person controller turns a standing hero's facing at 4.5 radians a second)
    for (const deg of [180, -180, 90]) {
      const turn = turnOnTheSpot(table, deg * DEG, 4.5);
      expect(turn.turns.filter((k) => k >= 0)).toHaveLength(1);
      // (not turned where it stands while the facing comes round)
      expect(turn.before).toBeLessThan(1 * DEG);
      expect(Math.abs(turn.byPull)).toBeLessThan(4 * DEG);
      expect(turn.left).toBeLessThan(2 * DEG);
    }
  });

  it('does not keep a body waiting for a facing that never comes to rest', () => {
    // (a facing turned for ten seconds at 40 degrees a second: turned after in steps)
    const turn = turnOnTheSpot(table, 179 * DEG, 40 * DEG, {}, 8);
    expect(turn.turns.filter((k) => k >= 0).length).toBeGreaterThan(1);
    expect(turn.left).toBeLessThan(36 * DEG);
  });

  it('leaves a set that marks no turns as it was', () => {
    const plain = tableOf(
      turnTake('easy', EASY, 'note'),
      turnTake('quick', QUICK, 'note'),
      walkTake('walk'),
    );
    const a = turnOnTheSpot(plain, 90 * DEG, 0, {});
    const b = turnOnTheSpot(plain, 90 * DEG, 0, { turn: 'easy' });
    // (no marked turn is played, and the option changes nothing)
    expect(a.turns.every((k) => k === -1)).toBe(true);
    expect(b).toEqual(a);
  });
});

describe('a frame the body has just played on from', () => {
  it('is not gone back to again and again: the take plays on', () => {
    // A set with a quick pivot it does not mark: the pivot's frames are read as walking,
    // so the only frame that serves a standing body asked to turn right round is the stand
    // just before it, which the body leaves at once.
    const table = tableOf(
      turnTake('easy', EASY, null),
      turnTake('quick', QUICK, null),
      walkTake('walk'),
    );
    const turn = turnOnTheSpot(table, 180 * DEG, 0, {}, 4);
    // (before: a jump every other frame for as long as the facing was asked)
    expect(turn.jumps).toBeLessThan(12);
  });
});
