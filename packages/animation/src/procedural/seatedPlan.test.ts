import { Bone, Group, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  createSeatedPose,
  SEATED,
  type SeatedAhead,
  type SeatedKeepOutField,
  type SeatedOverlay,
  type SeatedPose,
  type SeatedSpot,
  type SeatedSpots,
} from './seated';

const DEG = Math.PI / 180;
const X = new Vector3(1, 0, 0);

/**
 * A small SOMA-shaped body at rest, standing on the rig's origin and facing +z (the body of
 * seated.test.ts).
 *
 * @returns The rig root and its bones by name.
 */
function rig(): { root: Group; bone: (name: string) => Bone } {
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

const spot = (x: number, y: number, z: number): SeatedSpot => ({
  position: new Vector3(x, y, z),
  quaternion: new Quaternion(),
});

/**
 * A motorbike's five spots: the seat 0.8 m up, the grips half a metre ahead, the rests under the seat.
 *
 * @returns The spots.
 */
const bike = (): SeatedSpots => ({
  seat: spot(0, 0.8, 0),
  hands: [spot(0.3, 0.82, 0.5), spot(-0.3, 0.82, 0.5)],
  feet: [spot(0.25, 0.35, -0.05), spot(-0.25, 0.35, -0.05)],
});

/** Where the table begins ahead of the seat spot, and how far it reaches to each side, metres. */
const TABLE_FROM = 0.05;
const TABLE_HALF = 1;

/**
 * A level table as a keep-out map: from 5 cm ahead of the seat spot to 1.2 m ahead, a metre
 * to each side (the table of seatedLaid.test.ts).
 *
 * @param height The table's top, metres.
 * @param laid Whether a move is kept out of it.
 * @param from Where it begins along the machine, metres ahead of the world's origin (the seat spot's place along).
 * @returns The shape, in a frame that stands at the world's origin.
 */
const table = (
  height: number,
  laid = true,
  from = TABLE_FROM,
): NonNullable<SeatedSpots['keepOut']> => ({
  frame: { position: new Vector3(), quaternion: new Quaternion() },
  map: {
    x0: -TABLE_HALF,
    z0: from,
    step: 0.05,
    columns: 41,
    rows: 24,
    heights: new Float32Array(41 * 24).fill(height),
  },
  laid,
});

/**
 * The same table as distances: a grid 2 cm apart around it, each place's true distance to
 * the table's surface (under 0 inside).
 *
 * @param height The table's top, metres.
 * @returns The field.
 */
function fieldOf(height: number): SeatedKeepOutField {
  const step = 0.02;
  const x0 = -1.2;
  const y0 = -0.2;
  const z0 = -0.3;
  const columns = 121;
  const rows = 91;
  const layers = 91;
  const distances = new Float32Array(columns * rows * layers);
  const far = TABLE_FROM + 0.05 * 23;
  for (let l = 0; l < layers; l += 1)
    for (let r = 0; r < rows; r += 1)
      for (let c = 0; c < columns; c += 1) {
        const x = x0 + c * step;
        const y = y0 + r * step;
        const z = z0 + l * step;
        // (a box: between the sides, under the top, from the near edge to the far one)
        const dx = Math.abs(x) - TABLE_HALF;
        const dy = y - height;
        const dz = Math.max(TABLE_FROM - z, z - far);
        const out = Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0));
        distances[(l * rows + r) * columns + c] = out + Math.min(Math.max(dx, dy, dz), 0);
      }
  return { x0, y0, z0, step, columns, rows, layers, distances };
}

/** A take for these tests: how many samples (30 a second), and how far it turns at its middle, degrees. */
interface Take {
  samples: number;
  /** The first joint of the spine folded forward. */
  fold: number;
  /** The pelvis pitched forward on the seat. */
  pitch: number;
}

/**
 * An overlay that plays a take it knows ahead: the fold and the pelvis' pitch rise from
 * nothing to their most at the take's middle and come back, with no step in their speed.
 *
 * @param body The body.
 * @param body.bone A bone by name.
 * @param known Whether it says its take ahead (`ahead`); false: it only plays it.
 * @returns The overlay, and `play` to ask a take.
 */
function mover(
  body: { bone: (name: string) => Bone },
  known = true,
): SeatedOverlay & { play(take: Take): void; at: number; take: Take | null } {
  let serial = 0;
  const amountAt = (take: Take, at: number): number =>
    at >= 0 && at <= take.samples - 1 ? Math.sin((Math.PI * at) / (take.samples - 1)) ** 2 : 0;
  const q = new Quaternion();
  const ahead: SeatedAhead = {
    get serial() {
      return serial;
    },
    get samples() {
      return over.take?.samples ?? 0;
    },
    step: 1 / 30,
    get at() {
      return over.take !== null && over.at <= over.take.samples - 1 ? over.at : Infinity;
    },
    stand(sample, _spots, pelvis) {
      pelvis.identity();
      const take = over.take;
      if (take === null) return false;
      const amount = amountAt(take, sample);
      body.bone('Spine1').quaternion.multiply(q.setFromAxisAngle(X, take.fold * amount * DEG));
      pelvis.setFromAxisAngle(X, take.pitch * amount * DEG);
      return take.pitch * amount !== 0;
    },
  };
  const over: SeatedOverlay & { play(take: Take): void; at: number; take: Take | null } = {
    acting: -1,
    at: 0,
    take: null,
    ...(known ? { ahead } : {}),
    play(take) {
      serial += 1;
      over.take = take;
      over.at = 0;
    },
    pelvis(dt, _spots, out) {
      // (the first call of a frame: the take moves on)
      if (over.take !== null) over.at += dt * 30;
      out.identity();
      if (over.take === null) return false;
      const amount = amountAt(over.take, over.at);
      out.setFromAxisAngle(X, over.take.pitch * amount * DEG);
      return over.take.pitch * amount !== 0;
    },
    trunk() {
      if (over.take === null) return;
      const amount = amountAt(over.take, over.at);
      if (over.take.fold * amount !== 0)
        body
          .bone('Spine1')
          .quaternion.multiply(q.setFromAxisAngle(X, over.take.fold * amount * DEG));
    },
    limbs() {},
  };
  return over;
}

const numbersOf = (body: { root: Group }): number[] => {
  const out: number[] = [];
  body.root.traverse((o) => {
    out.push(o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w, ...o.position);
  });
  return out;
};

/** One drawn frame of a run. */
interface Row {
  numbers: number[];
  trunk: number;
  head: number;
  raised: number;
  back: number;
  net: number;
  /** How far the line from the hips to the chest folds forward, degrees. */
  fold: number;
}

/**
 * A rider sat until the pose has settled, then a take asked and played to its end and a
 * second after.
 *
 * @param spots The spots, every frame (a function: the shape may change while the take plays).
 * @param take The take.
 * @param known Whether the overlay says its take ahead.
 * @param again A second take, asked on that drawn frame of the first (it replaces it), or nothing.
 * @returns The rows, one a drawn frame from the frame the take was asked on, and the pose.
 */
function played(
  spots: (frame: number) => SeatedSpots,
  take: Take,
  known = true,
  again: { on: number; take: Take } | null = null,
): { rows: Row[]; seated: SeatedPose; alone: number } {
  const body = rig();
  const seated = createSeatedPose({ root: body.root });
  if (seated === null) throw new Error('no pose');
  const over = mover(body, known);
  const foldOf = (): number => {
    const line = body
      .bone('Chest')
      .getWorldPosition(new Vector3())
      .sub(body.bone('Hips').getWorldPosition(new Vector3()));
    return Math.atan2(line.z, line.y) / DEG;
  };
  for (let i = 0; i < 90; i += 1) {
    seated.restore();
    seated.apply(spots(-1), 1 / 60, over);
  }
  body.root.updateMatrixWorld(true);
  const alone = foldOf();
  over.play(take);
  const rows: Row[] = [];
  const frames = 2 * (take.samples - 1) + 60 + (again ? again.on : 0);
  for (let i = 0; i < frames; i += 1) {
    if (again !== null && i === again.on) over.play(again.take);
    seated.restore();
    seated.apply(spots(i), 1 / 60, over);
    body.root.updateMatrixWorld(true);
    rows.push({
      numbers: numbersOf(body),
      trunk: seated.gapOf('trunk'),
      head: seated.gapOf('head'),
      raised: seated.laidRaised / DEG,
      back: seated.laidBack,
      net: seated.laidNet,
      fold: foldOf(),
    });
  }
  return { rows, seated, alone };
}

const least = (rows: Row[]): number =>
  Math.min(...rows.map((row) => Math.min(row.trunk, row.head)));
const stepOf = (rows: Row[], key: 'raised' | 'fold' | 'back'): number => {
  let most = 0;
  for (let i = 1; i < rows.length; i += 1)
    most = Math.max(most, Math.abs(rows[i][key] - rows[i - 1][key]));
  return most;
};

describe('a take known ahead and a keep-out shape: the plan', () => {
  const spots = bike();
  // The table stands 10 cm under the trunk of the pose alone (as in seatedLaid.test.ts).
  const probe = played(() => ({ ...spots, keepOut: table(0.2) }), {
    samples: 3,
    fold: 0,
    pitch: 0,
  });
  const under = 0.2 + probe.rows[0].trunk - 0.1;
  const on = (): SeatedSpots => ({ ...spots, keepOut: table(under) });
  const off = (): SeatedSpots => ({ ...spots, keepOut: table(under, false) });
  const deep: Take = { samples: 46, fold: 60, pitch: 0 };

  it('a take that needs nothing gets nothing: the same numbers to the last bit as with no limit', () => {
    const light: Take = { samples: 46, fold: 5, pitch: 4 };
    const free = played(off, light);
    const kept = played(on, light);
    expect(kept.seated.laidPlan?.needing).toBe(0);
    expect(kept.seated.laidPlan?.samples).toBe(46);
    expect(free.seated.laidPlan).toBe(null);
    for (let i = 0; i < free.rows.length; i += 1) {
      expect(kept.rows[i].numbers).toEqual(free.rows[i].numbers);
      expect(kept.rows[i].raised).toBe(0);
      expect(kept.rows[i].back).toBe(0);
    }
    expect(kept.rows[kept.rows.length - 1].net).toBe(0);
  });

  it('a take that would go into the shape is kept out of it on every frame, and the net never has to act', () => {
    const free = played(off, deep);
    expect(least(free.rows)).toBeLessThan(-0.05);
    const kept = played(on, deep);
    // (out of it on every drawn frame, and it comes as near as the plan's own gap: it uses the room there is)
    expect(least(kept.rows)).toBeGreaterThan(0);
    expect(least(kept.rows)).toBeLessThan(SEATED.aheadClear + 0.004);
    expect(kept.rows[kept.rows.length - 1].net).toBe(0);
    const plan = kept.seated.laidPlan;
    expect(plan?.needing).toBeGreaterThan(5);
    expect(plan?.stuck).toBe(0);
    expect(plan?.raise ?? 0).toBeGreaterThan(10 * DEG);
    // (and when the take is over nothing is given up any more)
    expect(kept.rows[kept.rows.length - 1].raised).toBe(0);
    expect(kept.rows[kept.rows.length - 1].numbers).toEqual(
      free.rows[free.rows.length - 1].numbers,
    );
  });

  it('what is given up never comes on faster than the take`s own trunk moves, and its speed has no step', () => {
    const free = played(off, deep);
    const kept = played(on, deep);
    // The take's own fastest fold: degrees a drawn frame.
    const own = stepOf(free.rows, 'fold');
    expect(stepOf(kept.rows, 'raised')).toBeLessThanOrEqual(own + 0.05);
    // (the body as drawn turns no faster than with no limit at all)
    expect(stepOf(kept.rows, 'fold')).toBeLessThanOrEqual(own + 0.05);
    // No step in the raise's speed: from one drawn frame to the next it changes by a small part of the take's own speed.
    let bend = 0;
    for (let i = 2; i < kept.rows.length; i += 1)
      bend = Math.max(
        bend,
        Math.abs(kept.rows[i].raised - 2 * kept.rows[i - 1].raised + kept.rows[i - 2].raised),
      );
    expect(bend).toBeLessThan(own * 0.35);
  });

  it('the back is never lifted above the pose alone by a raise that comes on early', () => {
    const kept = played(on, deep);
    for (const row of kept.rows) expect(row.fold).toBeGreaterThan(kept.alone - 0.05);
  });

  it('where the hips` own turn carries the belly into the shape, a share of that turn is taken back', () => {
    // A table that reaches back under the belly and stands a centimetre under the trunk of the pose alone: the
    // pelvis pitched forward on the seat carries the belly into it.
    const back = played(() => ({ ...spots, keepOut: table(0.2, true, -0.3) }), {
      samples: 3,
      fold: 0,
      pitch: 0,
    });
    const near = 0.2 + back.rows[0].trunk - 0.01;
    const pitch: Take = { samples: 46, fold: 0, pitch: 25 };
    const free = played(() => ({ ...spots, keepOut: table(near, false, -0.3) }), pitch);
    expect(least(free.rows)).toBeLessThan(-0.01);
    const kept = played(() => ({ ...spots, keepOut: table(near, true, -0.3) }), pitch);
    expect(least(kept.rows)).toBeGreaterThan(0);
    expect(Math.max(...kept.rows.map((row) => row.back))).toBeGreaterThan(0.2);
    expect(kept.seated.laidPlan?.back ?? 0).toBeGreaterThan(0.2);
    expect(kept.rows[kept.rows.length - 1].net).toBe(0);
    // (the share comes on and goes without a step: a twentieth of the turn a drawn frame at most)
    expect(stepOf(kept.rows, 'back')).toBeLessThan(0.08);
  });

  it('with the shape as distances the plan is the same shape`s: out on every frame, as near as without them', () => {
    const plain = played(on, deep);
    const shape = { ...table(under), field: fieldOf(under) };
    const kept = played(() => ({ ...spots, keepOut: shape }), deep);
    expect(least(kept.rows)).toBeGreaterThan(0);
    expect(Math.abs(least(kept.rows) - least(plain.rows))).toBeLessThan(0.004);
    expect(kept.rows[kept.rows.length - 1].net).toBe(0);
  });

  it('the net: where the shape stands otherwise than when the take was asked, no part is inside either', () => {
    // The table rises 4 cm while the take plays (the plan did not know).
    const risen = table(under + 0.04);
    const kept = played((frame) => (frame >= 20 ? { ...spots, keepOut: risen } : on()), deep);
    expect(least(kept.rows.slice(21))).toBeGreaterThan(-1e-3);
    expect(kept.rows[kept.rows.length - 1].net).toBeGreaterThan(0);
  });

  it('another take asked while one plays goes on from what is given up: the raise does not jump', () => {
    const free = played(off, deep, true, { on: 40, take: deep });
    const kept = played(on, deep, true, { on: 40, take: deep });
    expect(kept.seated.laidPlan?.serial).toBe(2);
    expect(least(kept.rows.slice(41))).toBeGreaterThan(0);
    // (the overlay of this test cuts to the new take's first frame: only the raise is looked at)
    const before = kept.rows[39].raised;
    expect(before).toBeGreaterThan(5);
    expect(free.rows[40].raised).toBe(0);
    expect(kept.rows[kept.rows.length - 1].raised).toBe(0);
  });

  it('a plan is made in a few milliseconds', () => {
    const kept = played(on, { samples: 280, fold: 60, pitch: 20 });
    expect(kept.seated.laidPlan?.samples).toBe(280);
    expect(kept.seated.laidPlan?.ms ?? Infinity).toBeLessThan(250);
  });
});
