import { Bone, Group, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  createSeatedPose,
  SEATED,
  type SeatedOverlay,
  type SeatedPose,
  type SeatedSpot,
  type SeatedSpots,
} from './seated';

const DEG = Math.PI / 180;
const X = new Vector3(1, 0, 0);
const Z = new Vector3(0, 0, 1);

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

/**
 * A level table as a keep-out map: from 5 cm ahead of the seat spot to 1.2 m ahead, a metre
 * to each side.
 *
 * @param height The table's top, metres.
 * @returns The shape, in a frame that stands at the world's origin.
 */
const table = (height: number): NonNullable<SeatedSpots['keepOut']> => ({
  frame: { position: new Vector3(), quaternion: new Quaternion() },
  map: {
    x0: -1,
    z0: 0.05,
    step: 0.05,
    columns: 41,
    rows: 24,
    heights: new Float32Array(41 * 24).fill(height),
  },
  // (the limit on what is laid over the pose is off unless a shape asks for it)
  laid: true,
});

/**
 * A move's turn of the trunk, laid over the pose: the first joint of the spine folded
 * forward and leaned to the side, the head turned.
 *
 * @param body The body.
 * @param body.bone A bone by name.
 * @param fold Degrees folded forward.
 * @param side Degrees leaned to the side.
 * @param look Degrees the head is turned about its own up.
 * @returns The overlay.
 */
const move = (
  body: { bone: (name: string) => Bone },
  fold: number,
  side = 0,
  look = 0,
): SeatedOverlay => ({
  acting: -1,
  trunk() {
    body
      .bone('Spine1')
      .quaternion.multiply(new Quaternion().setFromAxisAngle(Z, side * DEG))
      .multiply(new Quaternion().setFromAxisAngle(X, fold * DEG));
    body
      .bone('Head')
      .quaternion.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), look * DEG));
  },
  limbs() {},
});

/**
 * A rider sat and one frame written.
 *
 * @param spots The spots.
 * @param laid What is laid over the pose: the fold, the lean to the side and the head's turn, degrees; or nothing.
 * @returns The body and its pose.
 */
function sat(
  spots: SeatedSpots,
  laid: [number, number?, number?] | null = null,
): ReturnType<typeof rig> & { seated: SeatedPose } {
  const body = rig();
  const seated = createSeatedPose({ root: body.root });
  if (seated === null) throw new Error('no pose');
  const over = laid === null ? null : move(body, laid[0], laid[1] ?? 0, laid[2] ?? 0);
  // (a few frames: the pose's own followers settle)
  for (let i = 0; i < 4; i += 1) {
    seated.restore();
    seated.apply(spots, 1 / 60, over);
  }
  body.root.updateMatrixWorld(true);
  return { ...body, seated };
}

const worldOf = (bone: Object3D): Vector3 => bone.getWorldPosition(new Vector3());
const turnOf = (bone: Object3D): Quaternion => bone.getWorldQuaternion(new Quaternion());
/**
 * How far the line from the hips to the chest leans to the side and forward.
 *
 * @param body The body.
 * @param body.bone A bone by name.
 * @returns The two leans, degrees.
 */
const leanOf = (body: { bone: (name: string) => Bone }): { side: number; fold: number } => {
  const line = worldOf(body.bone('Chest')).sub(worldOf(body.bone('Hips')));
  return {
    side: Math.asin(line.x / line.length()) / DEG,
    fold: Math.atan2(line.z, line.y) / DEG,
  };
};
const numbersOf = (body: { root: Group }): number[] => {
  const out: number[] = [];
  body.root.traverse((o) => {
    out.push(o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w, ...o.position);
  });
  return out;
};

describe("a move's trunk and a keep-out shape", () => {
  const spots = bike();
  // The table stands 10 cm under the trunk of the pose alone.
  const probe = sat({ ...spots, keepOut: table(0.2) });
  const under = 0.2 + probe.seated.gapOf('trunk') - 0.1;
  const shaped: SeatedSpots = { ...spots, keepOut: table(under) };

  it('says nothing was given up where nothing is laid, and where there is no shape', () => {
    const alone = sat(shaped);
    expect(alone.seated.laidRaised).toBe(0);
    expect(alone.seated.laidKept).toBe(1);
    expect(alone.seated.gapOf('trunk')).toBeCloseTo(0.1, 2);
    const free = sat(spots, [40]);
    expect(free.seated.laidRaised).toBe(0);
    expect(Number.isNaN(free.seated.gapOf('trunk'))).toBe(true);
  });

  it('leaves a move that stays clear of the shape as it is, to the last bit', () => {
    // (folded 5 degrees with 10 cm to spare, and a shape far below: the same numbers as with no shape)
    const free = sat(spots, [5, 20, 30]);
    const far = sat({ ...spots, keepOut: table(0.2) }, [5, 20, 30]);
    expect(numbersOf(far)).toEqual(numbersOf(free));
    expect(far.seated.laidRaised).toBe(0);
    // (what a holding hand's reach takes back is the same with a shape and without)
    expect(far.seated.laidKept).toBe(free.seated.laidKept);
  });

  it('keeps a fold that would go into the shape out of it by raising the back', () => {
    const free = sat(spots, [60]);
    const held = sat(shaped, [60]);
    // without the limit the same fold is far inside the same table
    const through = sat({ ...spots, keepOut: table(0.2) }, [60]);
    expect(through.seated.gapOf('trunk') - (under - 0.2)).toBeLessThan(-0.05);
    expect(held.seated.gapOf('trunk')).toBeGreaterThan(SEATED.keepClear - 1e-3);
    expect(held.seated.gapOf('head')).toBeGreaterThan(0);
    expect(held.seated.laidRaised).toBeGreaterThan(5 * DEG);
    expect(held.seated.laidRaised).toBeLessThan(SEATED.laidRaise);
    expect(held.seated.laidKept).toBe(1);
    expect(leanOf(held).fold).toBeLessThan(leanOf(free).fold - 5);
  });

  it('keeps the lean to the side and the head as the move turned it while the back is raised', () => {
    const free = sat(spots, [60, 35, 40]);
    const held = sat(shaped, [60, 35, 40]);
    expect(held.seated.laidRaised).toBeGreaterThan(5 * DEG);
    expect(held.seated.gapOf('trunk')).toBeGreaterThan(SEATED.keepClear - 1e-3);
    // the side lean is all there (the fold was given up, not the move)
    expect(Math.abs(leanOf(held).side)).toBeGreaterThan(Math.abs(leanOf(free).side) - 3);
    // the head looks where the move turned it
    expect(turnOf(held.bone('Head')).angleTo(turnOf(free.bone('Head'))) / DEG).toBeLessThan(0.01);
  });

  it('comes to rest against the shape softly: no step as the fold grows, and never inside', () => {
    let was = Number.NaN;
    let most = 0;
    let least = Infinity;
    for (let fold = 0; fold <= 70; fold += 1) {
      const held = sat(shaped, [fold]);
      const gap = held.seated.gapOf('trunk');
      const lean = leanOf(held).fold;
      if (!Number.isNaN(was)) most = Math.max(most, Math.abs(lean - was));
      was = lean;
      least = Math.min(least, gap);
      expect(gap).toBeGreaterThan(SEATED.keepClear - 1e-3);
    }
    // (a degree of the move's fold never moves the back by more than about a degree)
    expect(most).toBeLessThan(1.3);
    expect(least).toBeLessThan(SEATED.keepClear + 0.01);
  });

  it('asks no more of a move than of the pose alone where the pose already lies in the shape', () => {
    // a table 3 cm INTO the trunk of the pose alone, which this plain pose does not avoid by itself
    const deep: SeatedSpots = { ...spots, keepOut: table(under + 0.13) };
    const alone = sat(deep);
    const held = sat(deep, [30]);
    expect(held.seated.gapOf('trunk')).toBeGreaterThan(alone.seated.gapOf('trunk') - 2e-3);
  });

  it('lays a move on as it is unless the shape asks for the limit (laid left out): the same bone for bone as laid: false', () => {
    const whole = table(under);
    const plain: NonNullable<SeatedSpots['keepOut']> = { frame: whole.frame, map: whole.map };
    const leftOut = sat({ ...spots, keepOut: plain }, [60, 35, 40]);
    const saidOff = sat({ ...spots, keepOut: { ...plain, laid: false } }, [60, 35, 40]);
    expect(leftOut.seated.gapOf('trunk')).toBeLessThan(-0.05);
    expect(leftOut.seated.laidRaised).toBe(0);
    const a: number[] = [];
    const b: number[] = [];
    leftOut.root.traverse((o) => a.push(...o.quaternion.toArray(), ...o.position.toArray()));
    saidOff.root.traverse((o) => b.push(...o.quaternion.toArray(), ...o.position.toArray()));
    expect(a).toEqual(b);
  });

  it('lays a move on as it is where the shape says so (laid: false): into the shape, as before', () => {
    const through = sat({ ...spots, keepOut: { ...table(under), laid: false } }, [60, 35, 40]);
    const free = sat(spots, [60, 35, 40]);
    expect(through.seated.gapOf('trunk')).toBeLessThan(-0.05);
    expect(through.seated.laidRaised).toBe(0);
    expect(through.seated.laidLimb).toBe(0);
    // (the trunk and the head are the move's own, bit for bit)
    for (const name of ['Spine1', 'Spine2', 'Chest', 'Neck1', 'Head'])
      expect(through.bone(name).quaternion.toArray()).toEqual(free.bone(name).quaternion.toArray());
  });

  it('takes the turn itself back where raising the back is not enough', () => {
    // a wall of a table: nothing the back can do keeps a trunk leaned 80 degrees to the side out of it
    const wall: SeatedSpots = { ...spots, keepOut: table(under + 0.05) };
    const held = sat(wall, [0, 80]);
    expect(held.seated.gapOf('trunk')).toBeGreaterThan(-2e-3);
    if (held.seated.laidKept < 1) expect(held.seated.laidRaised).toBeGreaterThan(0);
  });
});

describe('a limb a move has driven, and a keep-out shape', () => {
  it('is measured where the move put it, not where the pose had left it', () => {
    const spots = bike();
    // a low table under the arms: the pose alone is clear of it
    const low: SeatedSpots = { ...spots, keepOut: table(0.55) };
    const alone = sat(low);
    expect(alone.seated.gapOf('left-arm')).toBeGreaterThan(0.03);
    /**
     * The rider with a move that bends the left elbow only: the elbow stays where it is and
     * the forearm hangs down from it.
     *
     * @param degrees How far the forearm is swung from straight down, about the seat's left.
     * @returns The body and its pose.
     */
    const bent = (degrees: number): ReturnType<typeof rig> & { seated: SeatedPose } => {
      const body = rig();
      const seated = createSeatedPose({ root: body.root });
      if (seated === null) throw new Error('no pose');
      const swing: SeatedOverlay = {
        acting: 0,
        trunk() {},
        limbs() {
          const fore = body.bone('LeftForeArm');
          const above = fore.parent?.getWorldQuaternion(new Quaternion()) ?? new Quaternion();
          // (hung straight down from the elbow, as at rest, then swung by the degrees asked)
          const world = new Quaternion().setFromAxisAngle(X, degrees * DEG);
          fore.quaternion.copy(above.invert().multiply(world));
        },
      };
      for (let i = 0; i < 4; i += 1) {
        seated.restore();
        seated.apply(low, 1 / 60, swing);
      }
      body.root.updateMatrixWorld(true);
      return { ...body, seated };
    };
    // (whichever way takes the wrist down toward the table)
    const down = bent(0);
    // the elbow has not moved; the wrist has gone down by 4 cm and more
    expect(
      worldOf(down.bone('LeftForeArm')).distanceTo(worldOf(alone.bone('LeftForeArm'))),
    ).toBeLessThan(1e-6);
    expect(worldOf(alone.bone('LeftHand')).y - worldOf(down.bone('LeftHand')).y).toBeGreaterThan(
      0.04,
    );
    // the arm's gap went down with the forearm; the whole body's gap is no more than the arm's;
    // the other arm, which the move left alone, measures as it did
    expect(alone.seated.gapOf('left-arm') - down.seated.gapOf('left-arm')).toBeGreaterThan(0.015);
    expect(down.seated.keepGap).toBeLessThanOrEqual(down.seated.gapOf('left-arm') + 1e-9);
    expect(down.seated.gapOf('right-arm')).toBeCloseTo(alone.seated.gapOf('right-arm'), 6);
  });
});

describe('a limb a move drives toward a keep-out shape', () => {
  const spots = bike();
  // The table stands 2 cm under the left arm of the pose alone.
  const probe = sat({ ...spots, keepOut: table(0.3) });
  const under = 0.3 + probe.seated.gapOf('left-arm') - 0.02;
  // (the driven limb's limit is off unless a shape asks for it: it is not ready for a real seat)
  const shaped: SeatedSpots = { ...spots, keepOut: { ...table(under), laidLimbs: true } };
  const far: SeatedSpots = { ...spots, keepOut: { ...table(0.1), laidLimbs: true } };

  it('is off unless the shape asks for it: a driven limb is left as the move wrote it, and its gap is said', () => {
    const free = hung({ ...spots, keepOut: table(0.1) }, 1);
    const plain = hung({ ...spots, keepOut: table(under) }, 1);
    expect(plain.seated.laidLimb).toBe(0);
    expect(worldOf(plain.bone('LeftHand')).distanceTo(worldOf(free.bone('LeftHand')))).toBe(0);
    expect(plain.seated.gapOf('left-arm')).toBeLessThan(SEATED.keepClear);
    expect(plain.seated.keepGap).toBeLessThanOrEqual(plain.seated.gapOf('left-arm') + 1e-9);
  });

  /**
   * The rider with a move that lets the left forearm down about the elbow, toward hanging
   * straight down from it.
   *
   * @param given The spots.
   * @param share How far toward hanging straight down: 0 as the pose has it, 1 straight down.
   * @param acting The limb the move says it drives.
   * @returns The body and its pose.
   */
  function hung(
    given: SeatedSpots,
    share: number,
    acting = 0,
  ): ReturnType<typeof rig> & { seated: SeatedPose } {
    const body = rig();
    const seated = createSeatedPose({ root: body.root });
    if (seated === null) throw new Error('no pose');
    const swing: SeatedOverlay = {
      acting,
      trunk() {},
      limbs() {
        const fore = body.bone('LeftForeArm');
        const above = fore.parent?.getWorldQuaternion(new Quaternion()) ?? new Quaternion();
        const world = above.clone().multiply(fore.quaternion).slerp(new Quaternion(), share);
        fore.quaternion.copy(above.invert().multiply(world));
      },
    };
    for (let i = 0; i < 4; i += 1) {
      seated.restore();
      seated.apply(given, 1 / 60, swing);
    }
    body.root.updateMatrixWorld(true);
    return { ...body, seated };
  }

  it('turns the limb clear of the shape', () => {
    const free = hung(far, 1);
    const held = hung(shaped, 1);
    // without the limit the same move is inside the same table
    expect(free.seated.gapOf('left-arm') - (under - 0.1)).toBeLessThan(-0.005);
    expect(free.seated.laidLimb).toBe(0);
    expect(held.seated.gapOf('left-arm')).toBeGreaterThan(SEATED.keepClear - 1e-3);
    expect(held.seated.laidLimb).toBeGreaterThan(1 * DEG);
    // (the elbow is swung and the whole arm lifted a little with it)
    expect(worldOf(held.bone('LeftHand')).y).toBeGreaterThan(worldOf(free.bone('LeftHand')).y);
    expect(worldOf(held.bone('LeftHand')).distanceTo(worldOf(free.bone('LeftHand')))).toBeLessThan(
      0.12,
    );
    // the other arm is as the pose solved it
    expect(worldOf(held.bone('RightForeArm')).distanceTo(worldOf(free.bone('RightForeArm')))).toBe(
      0,
    );
  });

  it('keeps the limb out all the way in, with no step as it goes', () => {
    let was: Vector3 | null = null;
    let most = 0;
    for (let k = 0; k <= 50; k += 1) {
      const held = hung(shaped, k / 50);
      expect(held.seated.gapOf('left-arm')).toBeGreaterThan(SEATED.keepClear - 1e-3);
      const elbow = worldOf(held.bone('LeftForeArm'));
      if (was !== null) most = Math.max(most, elbow.distanceTo(was));
      was = elbow;
    }
    // (the move itself does not move the elbow at all: each fiftieth of it moves the elbow under 2 cm)
    expect(most).toBeLessThan(0.02);
  });

  it('leaves a limb the move does not say it drives as the move wrote it', () => {
    const free = hung(far, 1, -1);
    const held = hung(shaped, 1, -1);
    expect(held.seated.laidLimb).toBe(0);
    expect(worldOf(held.bone('LeftHand')).distanceTo(worldOf(free.bone('LeftHand')))).toBe(0);
  });

  it('does not move a driven limb that the move left on its spot', () => {
    // (driven, but as the pose has it: the pose's own arm, 2 cm over the table)
    const still = hung(shaped, 0);
    const alone = sat(shaped);
    expect(still.seated.laidLimb).toBe(0);
    expect(
      worldOf(still.bone('LeftForeArm')).distanceTo(worldOf(alone.bone('LeftForeArm'))),
    ).toBeLessThan(1e-9);
    expect(
      worldOf(still.bone('LeftHand')).distanceTo(worldOf(alone.bone('LeftHand'))),
    ).toBeLessThan(1e-9);
  });
});

describe('a holding arm, a keep-out shape, and a move that brings the trunk down onto the arm', () => {
  /**
   * A fold laid on the trunk that comes on and goes again (no limit on what is laid), frame by frame.
   *
   * @param height The table's top, metres.
   * @param most The fold at its deepest, degrees.
   * @returns The largest turn of an arm joint in one frame (degrees), the arms' smallest gap to the table on the pose alone and over the move (metres), and the bones' numbers a second after the move.
   */
  const folded = (
    height: number,
    most: number,
  ): { turn: number; alone: number; deepest: number; after: number[] } => {
    const body = rig();
    const seated = createSeatedPose({ root: body.root });
    if (seated === null) throw new Error('no pose');
    const spots: SeatedSpots = { ...bike(), keepOut: { ...table(height), laid: false } };
    let fold = 0;
    const over: SeatedOverlay = {
      acting: -1,
      trunk() {
        if (fold > 0)
          body.bone('Spine1').quaternion.multiply(new Quaternion().setFromAxisAngle(X, fold * DEG));
      },
      limbs() {},
    };
    const joints = ['LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand'];
    const frame = (): void => {
      seated.restore();
      seated.apply(spots, 1 / 60, over);
    };
    for (let i = 0; i < 8; i += 1) frame();
    // (not a number: the arm is nowhere over the table)
    const gap = (): number => {
      const one = seated.gapOf('left-arm');
      const other = seated.gapOf('right-arm');
      return Math.min(Number.isNaN(one) ? Infinity : one, Number.isNaN(other) ? Infinity : other);
    };
    const alone = gap();
    const was = joints.map((name) => body.bone(name).quaternion.clone());
    let turn = 0;
    let deepest = Infinity;
    // down in half a second and up again, eased; then a second of the pose alone
    for (let i = 1; i <= 120; i += 1) {
      fold = i <= 60 ? most * Math.sin((Math.PI * i) / 60) ** 2 : 0;
      frame();
      const now = gap();
      if (now < deepest) deepest = now;
      for (const [k, name] of joints.entries()) {
        turn = Math.max(turn, body.bone(name).quaternion.angleTo(was[k]) / DEG);
        was[k].copy(body.bone(name).quaternion);
      }
    }
    return { turn, alone, deepest, after: numbersOf(body) };
  };

  it('raises the elbow outward and lets it down again with no step, also where the full swivel does not clear the arm (it was all or nothing: the arm jumped when the full swivel stopped or began to clear it)', () => {
    // A table 6 cm over the grips, the trunk folded 60 degrees onto the arms in a quarter of a
    // second and up again. With the full swivel the arm was not clear at the deepest: the
    // swivel was dropped altogether (the arm 17.7 cm inside) and came back on in one frame
    // (an arm joint turned 97 degrees in it).
    const move = folded(0.88, 60);
    expect(move.alone).toBeGreaterThan(0.0099);
    // no arm joint turns faster than a few times the trunk's own 3.1 degrees a frame ...
    expect(move.turn).toBeLessThan(12);
    // ... and the swivel that leaves the arm least deep keeps it out here
    expect(move.deepest).toBeGreaterThan(0);
    // a second after the move the pose is the pose alone, to the last bit
    const still = (() => {
      const body = rig();
      const seated = createSeatedPose({ root: body.root });
      if (seated === null) throw new Error('no pose');
      const spots: SeatedSpots = { ...bike(), keepOut: { ...table(0.88), laid: false } };
      for (let i = 0; i < 128; i += 1) {
        seated.restore();
        seated.apply(spots, 1 / 60);
      }
      return numbersOf(body);
    })();
    expect(move.after).toEqual(still);
  });

  it('where the full swivel clears the arm all the way the arm is raised as before: clear by the gap asked, no faster', () => {
    // (lower tables: the least swivel that clears the arm, taken as it is on every frame)
    for (const [height, turn] of [
      [0.87, 7.2],
      [0.86, 8.2],
      [0.84, 9.0],
    ]) {
      const move = folded(height, 60);
      expect(move.deepest, String(height)).toBeGreaterThan(0.0099);
      expect(move.deepest, String(height)).toBeLessThan(0.0106);
      expect(move.turn, String(height)).toBeCloseTo(turn, 1);
    }
  });
});

describe("a move's trunk and the hands that hold", () => {
  const spots = bike();
  const length = Math.hypot(0.02, 0.28) + Math.hypot(0.26, 0.02);
  /**
   * The share of its length the arm that reaches furthest uses.
   *
   * @param body The body.
   * @param body.bone A bone by name.
   * @returns The share: 1 is the arm out straight.
   */
  const reachOf = (body: { bone: (name: string) => Bone }): number =>
    Math.max(
      worldOf(body.bone('RightArm')).distanceTo(worldOf(body.bone('RightHand'))),
      worldOf(body.bone('LeftArm')).distanceTo(worldOf(body.bone('LeftHand'))),
    ) / length;

  it('lets a holding arm come to its full length softly: it slows into it and never passes it', () => {
    // the trunk leaned further and further to the left: the right hand's grip is left behind
    const reach: number[] = [];
    for (let side = 0; side <= 60; side += 1) reach.push(reachOf(sat(spots, [0, side])));
    let most = 0;
    let sharpest = 0;
    for (let k = 1; k < reach.length; k += 1) {
      expect(reach[k]).toBeLessThan(SEATED.reachHeld + 1e-4);
      most = Math.max(most, reach[k] - reach[k - 1]);
      if (k > 1)
        sharpest = Math.max(sharpest, Math.abs(reach[k] - 2 * reach[k - 1] + reach[k - 2]));
    }
    // it does come near its full length ...
    expect(reach[reach.length - 1]).toBeGreaterThan(SEATED.reachHeld - 0.01);
    // ... and no degree of lean changes the arm's speed by more than a third of its fastest step
    expect(sharpest).toBeLessThan(most / 3);
  });

  it('a move that takes the holding hand off its grip: what was taken back for that hand comes on eased, the trunk does not step on that frame', () => {
    // The trunk leaned 60 degrees to the left by a held pose: the right hand holds its grip, so
    // part of the lean is taken back. Then the next move takes the right arm (it no longer
    // holds). The lean that was taken back used to come on in that one frame (on the rider
    // the lowest spine joint stepped 9 degrees, the other arm's own solve 42 to 62, and its
    // twist joints flipped after it).
    const body = rig();
    const seated = createSeatedPose({ root: body.root });
    if (seated === null) throw new Error('no pose');
    const over = move(body, 0, 60) as SeatedOverlay & { acting: number };
    const frame = (): number => {
      seated.restore();
      seated.apply(spots, 1 / 60, over);
      body.root.updateMatrixWorld(true);
      return leanOf(body).side;
    };
    for (let i = 0; i < 8; i += 1) frame();
    const held = frame();
    // (the same lean with the right arm acting from the start: nothing is taken back for it)
    const free = (() => {
      const other = rig();
      const pose = createSeatedPose({ root: other.root });
      if (pose === null) throw new Error('no pose');
      const laid = { ...move(other, 0, 60), acting: 0 };
      for (let i = 0; i < 8; i += 1) {
        pose.restore();
        pose.apply(spots, 1 / 60, laid);
      }
      other.root.updateMatrixWorld(true);
      return leanOf(other).side;
    })();
    // (what the guard holds back here: several degrees of the lean)
    expect(Math.abs(free - held)).toBeGreaterThan(4);
    over.acting = 0;
    const first = frame();
    // the frame the move is asked on: the trunk stays where it was
    expect(Math.abs(first - held)).toBeLessThan(0.05);
    let last = first;
    let fastest = 0;
    const steps: number[] = [];
    for (let i = 0; i < 40; i += 1) {
      const now = frame();
      steps.push(Math.abs(now - last));
      fastest = Math.max(fastest, Math.abs(now - last));
      last = now;
    }
    // it comes on over `SEATED.heldEase`, from standing still and to a stop: no frame over
    // twice the even pace, the first and the last frames the slowest
    const even = Math.abs(free - held) / (SEATED.heldEase * 60);
    expect(fastest).toBeLessThan(2 * even);
    expect(steps[0]).toBeLessThan(0.5 * even);
    expect(steps[Math.round(SEATED.heldEase * 60) - 2]).toBeLessThan(0.5 * even);
    // ... and then all of the lean shows, as if the arm had acted from the start
    expect(last).toBeCloseTo(free, 9);
  });
});
