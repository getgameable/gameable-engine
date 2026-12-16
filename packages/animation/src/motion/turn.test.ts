import { Bone, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  buildMotionTable,
  parseMotionSet,
  type MotionRigNames,
  type MotionTable,
  type MotionTakeSource,
} from './motionData';
import { createMotionLayer } from './motionLayer';

/**
 * A turn right round asked of a standing body by a game that spins its own facing there in
 * a third of a second (a third-person controller: the facing turned toward the way asked at
 * ten radians a second). The set has a performer's own turn-around, which takes a second
 * and a half and is made by stepping. The body must be turned by that take, and by nothing
 * else on top of it.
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
/** The walk's speed and stride, and how the turn-around goes: seconds, and its lean into the turn. */
const TOP = 1.3;
const STRIDE = 1.3;
const TURN_S = 1.6;
const LEAN = 10 * DEG;
/** The fastest the turn-around take itself turns the body, radians a second. */
const TAKE_FASTEST = (2 * Math.PI) / TURN_S;

/**
 * A pelvis on two legs, standing, under a holder the test moves as a host moves the drawn
 * character.
 *
 * @returns The holder, the rig root and its bones by name.
 */
function rig(): { holder: Object3D; root: Object3D; bones: Map<string, Bone> } {
  const holder = new Object3D();
  const root = new Object3D();
  holder.add(root);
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
  return { holder, root, bones };
}

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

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

/**
 * A take that stands a second, moves off into a walk, walks three seconds, slows and stands
 * two. With `around`: it moves off by turning right round that way (+1 by the left, -1 by
 * the right) over `TURN_S`, stepping as it turns and leaning into the turn.
 *
 * @param name The take's name.
 * @param around The way round it turns as it moves off, or 0 for straight ahead.
 * @returns The take, as a file states it.
 */
function take(name: string, around: -1 | 0 | 1): MotionTakeSource {
  const start = around === 0 ? 1 : TURN_S;
  const frames = Math.round((1 + start + 3 + 1 + 2) * FPS);
  const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const root: number[] = [];
  const q = new Quaternion();
  const roll = new Quaternion();
  let x = 0;
  let z = 0;
  let phase = 0;
  let yaw = 0;
  for (let f = 0; f < frames; f++) {
    const t = f / FPS;
    const u = Math.min(1, Math.max(0, (t - 1) / start));
    const speed = TOP * Math.min(u * u * (3 - 2 * u), Math.max(0, 1 + start + 3 + 1 - t));
    // (the turn: none while it stands, fastest half way through, made by the time it walks)
    const turning = around !== 0 && u > 0 && u < 1;
    if (turning) yaw += (around * Math.PI * (1 - Math.cos(2 * Math.PI * u))) / start / FPS;
    x += (Math.sin(yaw) * speed) / FPS;
    z += (Math.cos(yaw) * speed) / FPS;
    // (it steps as it turns, however little it travels yet)
    const stepping = Math.max(speed, turning ? 0.8 : 0);
    phase = (phase + stepping / FPS / STRIDE) % 1;
    root.push(x, HIPS_Y, z);
    q.setFromAxisAngle(Y, yaw);
    roll.setFromAxisAngle(Z, turning ? -around * LEAN * Math.sin(Math.PI * u) : 0);
    q.multiply(roll);
    bones.Hips.push(q.x, q.y, q.z, q.w);
    for (const [k, side] of (['Left', 'Right'] as const).entries()) {
      const p = (phase + k * 0.5) % 1;
      const amount = Math.min(1, stepping / TOP);
      const duty = 0.6;
      const reach = ((duty * STRIDE) / 2) * Math.min(1, speed / TOP);
      const angles =
        p < duty
          ? legAngles(ANKLE, reach - (2 * reach * p) / duty)
          : legAngles(
              ANKLE + 0.12 * amount * Math.sin((Math.PI * (p - duty)) / (1 - duty)),
              -reach + (2 * reach * (p - duty)) / (1 - duty),
            );
      for (const [i, joint] of [`${side}Leg`, `${side}Shin`, `${side}Foot`].entries()) {
        q.setFromAxisAngle(X, angles[i]);
        bones[joint].push(q.x, q.y, q.z, q.w);
      }
    }
  }
  return { name, module: 'walk', fps: FPS, frames, bones, root };
}

/**
 * The set: a walk ahead, and a performer's turn-around into a walk each way round.
 *
 * @returns The table, read on the test's rig.
 */
function tableOf(): MotionTable {
  const data = parseMotionSet({
    format: 'soma-motion',
    version: 1,
    name: 'turns',
    takes: [take('ahead', 0), take('around_left', 1), take('around_right', -1)],
  });
  return buildMotionTable(data, rig().root, NAMES);
}

const wrap = (a: number): number => {
  let x = a % (2 * Math.PI);
  if (x > Math.PI) x -= 2 * Math.PI;
  if (x < -Math.PI) x += 2 * Math.PI;
  return x;
};

/** What a turn-around came to. */
interface Turned {
  /** The takes played, in order (a name once per stay), and the seconds on each until the body faced the way asked. */
  takes: string[];
  seconds: Map<string, number>;
  /** Jumps from the moment asked on. */
  jumps: number;
  /** The fastest the drawn body's root turned, and the fastest the take playing itself turned it, radians a second. */
  rootFastest: number;
  /** How far the root turned the other way round than the game's facing went, at most, radians. */
  wrongWay: number;
  /** Seconds from the moment asked until the body faced within 15 degrees of the way asked, and stayed. */
  faced: number;
  /** How far past the way asked the body turned, at most; how far from it the body was at the end. Radians. */
  past: number;
  left: number;
  /** How far the body turned while neither foot was off the floor, radians. */
  turnedPlanted: number;
  /** Whether each foot left the floor while the body turned. */
  stepped: [boolean, boolean];
  /** The furthest the pelvis leaned off upright, radians. */
  lean: number;
  /** The frames of the turn-around take, in the order played. */
  frames: number[];
}

/**
 * Stand a body facing `facing` (or walk it ahead two seconds first), then ask it to go
 * `angle` round by `side` as a third-person controller does: a velocity eased to walking
 * speed at 10 m/s2, the game's own facing turned toward it at 10 radians a second. The
 * walker is carried by the take.
 *
 * @param table The set.
 * @param side The way round the game's facing turns: +1 by the left, -1 by the right.
 * @param seconds How long from the moment asked.
 * @param facing The facing the body starts with, radians.
 * @param angle How far round it is asked, radians (right round by default).
 * @param walking Whether it is already walking ahead when asked.
 * @returns What the turn came to.
 */
function turnAround(
  table: MotionTable,
  side: 1 | -1,
  seconds = 5,
  facing = 0,
  angle = Math.PI,
  walking = false,
): Turned {
  const { holder, root, bones } = rig();
  const layer = createMotionLayer({
    root,
    table,
    onOffset: (x, z, turn) => {
      holder.position.set(game.x + x, 0, game.z + z);
      holder.rotation.y = game.facing + turn;
    },
  });
  layer.on = true;
  const dt = 1 / 60;
  const game = { x: 0, z: 0, facing, vx: 0, vz: 0 };
  const rest = new Map([...bones].map(([name, b]) => [name, b.quaternion.clone()]));
  const want = wrap(facing + side * angle);
  const out: Turned = {
    takes: [],
    seconds: new Map(),
    jumps: 0,
    rootFastest: 0,
    wrongWay: 0,
    faced: Infinity,
    past: 0,
    left: Infinity,
    turnedPlanted: 0,
    stepped: [false, false],
    lean: 0,
    frames: [],
  };
  const frame = { dt, x: 0, z: 0, yaw: facing, vx: 0, vz: 0 };
  const up = new Vector3();
  const at = new Vector3();
  let turned = 0;
  let lastYaw = facing;
  let jumpsAt = 0;
  let outside = 0;
  /** The ankles' height as the body stands. */
  const floor = [0, 0];
  const STAND = walking ? 180 : 60;
  const steps = STAND + Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) {
    const asked = i >= STAND;
    // ---- the game: its velocity eased to the way asked, its facing turned toward it
    // (walking: asked ahead from its first second, so it is under way when it is turned)
    if (asked || (walking && i >= 60)) {
      const way = asked ? want : facing;
      const tx = Math.sin(way) * TOP;
      const tz = Math.cos(way) * TOP;
      const change = Math.hypot(tx - game.vx, tz - game.vz);
      const blend = change > 0 ? Math.min(1, (10 * dt) / change) : 1;
      game.vx += (tx - game.vx) * blend;
      game.vz += (tz - game.vz) * blend;
      // (a half turn: round by the side asked)
      let delta = wrap(Math.atan2(game.vx, game.vz) - game.facing);
      if (Math.abs(Math.abs(delta) - Math.PI) < 1e-6) delta = side * Math.PI;
      game.facing = wrap(game.facing + Math.max(-10 * dt, Math.min(10 * dt, delta)));
    }
    // ---- the character
    layer.restore();
    for (const [name, b] of bones) b.quaternion.copy(rest.get(name) as Quaternion);
    frame.x = game.x;
    frame.z = game.z;
    frame.yaw = game.facing;
    frame.vx = game.vx;
    frame.vz = game.vz;
    layer.update(frame);
    // (the take carries the walker)
    game.x += layer.velocity[0] * dt;
    game.z += layer.velocity[1] * dt;
    if (i === STAND - 1) jumpsAt = layer.debug.jumps;
    if (!asked) {
      lastYaw = layer.debug.root[2];
      holder.updateMatrixWorld(true);
      for (const [k, foot] of (['LeftFoot', 'RightFoot'] as const).entries())
        floor[k] = (bones.get(foot) as Bone).getWorldPosition(at).y;
      continue;
    }
    const t = (i - STAND + 1) * dt;
    const yaw = layer.debug.root[2];
    const step = wrap(yaw - lastYaw);
    lastYaw = yaw;
    turned += step;
    out.rootFastest = Math.max(out.rootFastest, Math.abs(step) / dt);
    out.wrongWay = Math.max(out.wrongWay, -turned * side);
    out.past = Math.max(out.past, turned * side - angle);
    const off = Math.abs(wrap(want - yaw));
    if (off > 15 * DEG) outside = t;
    out.left = off;
    const name = layer.debug.take;
    if (name !== '' && out.takes[out.takes.length - 1] !== name) out.takes.push(name);
    if (name !== '' && off > 15 * DEG) out.seconds.set(name, (out.seconds.get(name) ?? 0) + dt);
    if (name === (side === 1 ? 'around_left' : 'around_right')) out.frames.push(layer.debug.frame);
    // ---- the body as drawn: the feet over the floor, the pelvis against upright
    holder.updateMatrixWorld(true);
    let down = 0;
    for (const [k, side2] of (['Left', 'Right'] as const).entries()) {
      (bones.get(`${side2}Foot`) as Bone).getWorldPosition(at);
      if (at.y > floor[k] + 0.03) {
        if (off > 15 * DEG) out.stepped[k] = true;
      } else down += 1;
    }
    if (down === 2 && off > 15 * DEG) out.turnedPlanted += Math.abs(step);
    up.set(0, 1, 0).applyQuaternion((bones.get('Hips') as Bone).quaternion);
    out.lean = Math.max(out.lean, Math.acos(Math.min(1, up.y)));
  }
  out.jumps = layer.debug.jumps - jumpsAt;
  out.faced = outside + dt;
  return out;
}

/**
 * The same turn-around take played alone (no search, nothing asked): how far it turns the
 * body while neither foot is off the floor, radians.
 *
 * @param table The set.
 * @param name The take.
 * @returns The turn made on two planted feet.
 */
function plantedTurnOf(table: MotionTable, name: string): number {
  const { root, bones } = rig();
  const data = table.data;
  const t = data.takes.find((k) => k.name === name);
  if (t === undefined) throw new Error(`no take ${name}`);
  const J = data.joints.length;
  const at = new Vector3();
  let planted = 0;
  const floor = [0, 0];
  for (let f = t.first; f < t.last; f++) {
    for (let j = 0; j < J; j++) {
      const b = bones.get(data.joints[j]);
      if (b === undefined) continue;
      const R = j === table.hipsJoint ? table.hipsRotation : data.rotations;
      const o = j === table.hipsJoint ? f * 4 : (f * J + j) * 4;
      b.quaternion.set(R[o], R[o + 1], R[o + 2], R[o + 3]);
    }
    root.updateMatrixWorld(true);
    let down = 0;
    for (const [k, side] of (['Left', 'Right'] as const).entries()) {
      (bones.get(`${side}Foot`) as Bone).getWorldPosition(at);
      // (the take stands at its first frame)
      if (f === t.first) floor[k] = at.y;
      if (at.y <= floor[k] + 0.03) down += 1;
    }
    if (down === 2) planted += Math.abs(table.rootStep[f * 3 + 2]);
  }
  return planted;
}

describe('a turn right round asked by a game that spins its own facing', () => {
  const table = tableOf();

  it.each([
    ['by the right', -1, 'around_right'],
    ['by the left', 1, 'around_left'],
  ] as const)('is made by the take that turns that way round (%s)', (_words, side, name) => {
    for (const facing of [0, Math.PI, -Math.PI, 1]) {
      const turn = turnAround(table, side, 5, facing);
      // The performer's own turn-around, the way round the game's facing went. (When the
      // turn is asked nothing says which way round, and the other take's move-off may be
      // entered: it is left again within a tenth of a second, still standing, as soon as
      // the game's facing shows the way.)
      expect(turn.seconds.get(name) ?? 0).toBeGreaterThan(1);
      expect(turn.seconds.get(side === 1 ? 'around_right' : 'around_left') ?? 0).toBeLessThan(0.1);
      expect(turn.wrongWay).toBeLessThan(3 * DEG);
    }
  });

  it.each([
    ['by the right', -1],
    ['by the left', 1],
  ] as const)('is not made twice: the root turns as the take does (%s)', (_words, side) => {
    const turn = turnAround(table, side);
    // The game's facing is there in a third of a second (10 radians a second: 573 degrees a
    // second). The body is turned by the take alone: never faster than the take's own
    // fastest turn and the little the pull may add to it (before: 400 degrees a second and
    // more, the pull to the game's facing laid over the take's own turn).
    expect(turn.rootFastest).toBeLessThan(TAKE_FASTEST * 1.3);
    expect(turn.rootFastest).toBeGreaterThan(TAKE_FASTEST * 0.9);
  });

  it.each([
    ['by the right', -1, 'around_right'],
    ['by the left', 1, 'around_left'],
  ] as const)('is the take played through, in order, from its move-off (%s)', (_w, side, name) => {
    const turn = turnAround(table, side);
    const t = table.data.takes.find((k) => k.name === name);
    if (t === undefined) throw new Error('no such take');
    // (entered while it still stands, before its turn begins at one second)
    expect(turn.frames[0]).toBeLessThanOrEqual(FPS);
    // (every frame of its turn, none skipped and none played again, to the turn's end;
    // after it the walk goes its own way round its steady stretch)
    const made = (1 + TURN_S) * FPS;
    let k = 1;
    for (; k < turn.frames.length && turn.frames[k - 1] < made; k++) {
      expect(turn.frames[k]).toBeGreaterThanOrEqual(turn.frames[k - 1]);
      expect(turn.frames[k] - turn.frames[k - 1]).toBeLessThanOrEqual(1);
    }
    expect(turn.frames[k - 1]).toBeGreaterThanOrEqual(made);
    // (one move to the take, and at most one more when the game's facing shows the way round)
    expect(turn.jumps).toBeLessThanOrEqual(3);
  });

  it.each([
    ['by the right', -1, 'around_right'],
    ['by the left', 1, 'around_left'],
  ] as const)('is stepped, not spun on two planted feet (%s)', (_words, side, name) => {
    const turn = turnAround(table, side);
    expect(turn.stepped).toEqual([true, true]);
    // (no more of the turn is made on two planted feet than the take itself makes so, give
    // or take 10 degrees; before: the body was turned 40 degrees and more under its feet)
    expect(turn.turnedPlanted).toBeLessThan(plantedTurnOf(table, name) + 10 * DEG);
  });

  it.each([
    ['by the right', -1],
    ['by the left', 1],
  ] as const)('leans no further than the take itself does (%s)', (_words, side) => {
    const turn = turnAround(table, side);
    expect(turn.lean).toBeLessThan(LEAN + 2 * DEG);
  });

  it.each([
    ['by the right', -1],
    ['by the left', 1],
  ] as const)('arrives facing the way asked, and does not pass it (%s)', (_words, side) => {
    const turn = turnAround(table, side, 6);
    // (the take's own second and a half, a little for its move-off, and what is left closed)
    expect(turn.faced).toBeLessThan(1 + TURN_S + 0.5);
    // (the performer's time: the body is not there with the game's facing, 0.31 s)
    expect(turn.faced).toBeGreaterThan(1);
    expect(turn.past).toBeLessThan(5 * DEG);
    expect(turn.left).toBeLessThan(4 * DEG);
  });
});

describe('a turn asked of a set whose turning takes turn further than it', () => {
  const table = tableOf();

  it.each([
    ['by the right', -1],
    ['by the left', 1],
  ] as const)(
    'a quarter turn from standing is made by the turn-around, made for the angle, and not passed (%s)',
    (_words, side) => {
      // The set holds no quarter turn: the half turn's take serves, turned half as far (before:
      // played whole, the body turned right round, and was pulled back over two seconds).
      const turn = turnAround(table, side, 6, 0, Math.PI / 2);
      expect(turn.past).toBeLessThan(10 * DEG);
      expect(turn.left).toBeLessThan(5 * DEG);
      expect(turn.faced).toBeLessThan(1 + TURN_S + 0.5);
      expect(turn.wrongWay).toBeLessThan(3 * DEG);
    },
  );

  it.each([
    ['by the right', -1],
    ['by the left', 1],
  ] as const)(
    'a turn right round while walking comes round to the way asked and stops there (%s)',
    (_words, side) => {
      // (the turn-around is entered part way, where the performer had already stepped round;
      // its turn from there is made for what is left, not played whole and pulled back)
      const turn = turnAround(table, side, 6, 0, Math.PI, true);
      expect(turn.past).toBeLessThan(10 * DEG);
      expect(turn.left).toBeLessThan(5 * DEG);
      expect(turn.faced).toBeLessThan(1 + TURN_S + 0.5);
    },
  );
});
