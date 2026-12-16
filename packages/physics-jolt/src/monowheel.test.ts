import { describe, expect, it } from 'vitest';

import { loadJolt } from './jolt.js';
import { convexHullFromPoints } from './mesh.js';
import { MONOWHEEL, type MonowheelSpec } from './monowheel.js';
import { MOTORCYCLE_WHEEL_STRIDE } from './vehicle.js';
import { BODY_STRIDE, createPhysicsWorld, type PhysicsWorld } from './world.js';

const LAYER_DEFAULT = 1 << 0;
const LAYER_STATIC = 1 << 1;
const RADIUS = 0.95;

/**
 * The points of a disc that stands on its edge, its flat sides to the left and right, with
 * its lowest part cut flat so its shape is clear of the ground the wheel rolls on.
 *
 * @param radius The disc's radius.
 * @param half Half its width.
 * @param clear How far its cut bottom is over where the tyre's would be.
 * @returns The points, three numbers each.
 */
function disc(radius: number, half: number, clear: number): Float32Array {
  const out: number[] = [];
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    const y = Math.max(-radius + clear, Math.cos(a) * radius);
    for (const x of [-half, half]) out.push(x, y, Math.sin(a) * radius);
  }
  return new Float32Array(out);
}

/**
 * A level floor and a monowheel on it: a disc 1.9 m across, its one wheel under its middle.
 *
 * @returns The world, the monowheel and somewhere to read its pose.
 */
async function wheelOnAFloor(): Promise<{
  world: PhysicsWorld;
  wheel: ReturnType<PhysicsWorld['createMonowheel']>;
  pose: Float32Array;
}> {
  const jolt = await loadJolt();
  const world = createPhysicsWorld(jolt, { gravity: [0, -9.81, 0] });
  world.addBody({
    id: 1,
    shape: 'box',
    dims: [400, 1, 400],
    position: [0, -1, 0],
    rotation: [0, 0, 0, 1],
    mass: 0,
    kind: 'static',
    layer: LAYER_STATIC,
    mask: 0xffff,
    friction: 0.8,
    restitution: 0,
  });
  const shape = convexHullFromPoints(jolt, disc(RADIUS, 0.18, 0.2), {
    centreOfMassOffset: [0, -0.2, 0],
  });
  world.addBody({
    id: 2,
    shape: 'convex',
    dims: [],
    position: [0, RADIUS, 0],
    rotation: [0, 0, 0, 1],
    mass: 300,
    kind: 'dynamic',
    layer: LAYER_DEFAULT,
    mask: 0xffff,
    friction: 0.4,
    restitution: 0,
    geometry: shape,
  });
  shape.Release();
  const spec: MonowheelSpec = {
    body: 2,
    wheel: { axle: [0, 0, 0], radius: RADIUS, width: 0.36, up: 0.02, down: 0.02, brake: 1800 },
    layer: LAYER_DEFAULT,
    mask: LAYER_STATIC | LAYER_DEFAULT,
  };
  const wheel = world.createMonowheel(spec);
  return { world, wheel, pose: new Float32Array(7) };
}

/**
 * How upright a pose is: its own up axis's part along the world's up.
 *
 * @param pose Seven numbers: the place, then the turn.
 * @returns 1 when it stands straight up.
 */
const upright = (pose: Float32Array): number => 1 - 2 * (pose[3] * pose[3] + pose[5] * pose[5]);

describe('a monowheel', () => {
  it('stands on its one wheel at rest, upright and level, at the height it was put at', async () => {
    const { world, wheel, pose } = await wheelOnAFloor();
    for (let i = 0; i < 300; i += 1) world.step(1 / 60);
    expect(world.readBodyPose(2, pose, 0)).toBe(true);
    expect(upright(pose)).toBeGreaterThan(0.9995);
    expect(pose[1]).toBeGreaterThan(RADIUS - 0.03);
    expect(pose[1]).toBeLessThan(RADIUS + 0.03);
    expect(Math.hypot(pose[0], pose[2])).toBeLessThan(0.05);
    const read = new Float32Array(2 * MOTORCYCLE_WHEEL_STRIDE);
    wheel.read(read);
    expect(read[3]).toBe(1);
    expect(Math.abs(wheel.speed)).toBeLessThan(0.05);
    wheel.dispose();
    world.dispose();
  }, 60_000);

  it('stays up when it is knocked from the side and from behind', async () => {
    const { world, wheel, pose } = await wheelOnAFloor();
    for (let i = 0; i < 60; i += 1) world.step(1 / 60);
    world.applyImpulse(2, [180, 0, 120]);
    let least = 1;
    for (let i = 0; i < 360; i += 1) {
      world.step(1 / 60);
      world.readBodyPose(2, pose, 0);
      least = Math.min(least, upright(pose));
    }
    // It may rock, but it never goes over and it comes back up.
    expect(least).toBeGreaterThan(0.8);
    expect(upright(pose)).toBeGreaterThan(0.995);
    wheel.dispose();
    world.dispose();
  }, 60_000);

  it('goes forward when asked, its frame level while the ring turns', async () => {
    const { world, wheel, pose } = await wheelOnAFloor();
    for (let i = 0; i < 60; i += 1) world.step(1 / 60);
    wheel.drive(1, 0, 0);
    let swing = 0;
    for (let i = 0; i < 240; i += 1) {
      world.step(1 / 60);
      swing = Math.max(swing, Math.abs(wheel.pitch));
    }
    world.readBodyPose(2, pose, 0);
    expect(pose[2]).toBeGreaterThan(4);
    expect(Math.abs(pose[0])).toBeLessThan(0.3);
    expect(wheel.speed).toBeGreaterThan(2.5);
    // The frame swings back a little under power and never goes round with the ring.
    expect(swing).toBeLessThan(0.45);
    expect(Math.abs(wheel.pitch)).toBeLessThan(0.2);
    const read = new Float32Array(MOTORCYCLE_WHEEL_STRIDE);
    wheel.read(read);
    expect(read[3]).toBe(1);
    wheel.dispose();
    world.dispose();
  }, 60_000);

  it('leans to steer: it turns the way it is asked, leaning into the turn, and stays up', async () => {
    const { world, wheel, pose } = await wheelOnAFloor();
    wheel.drive(1, 0, 0);
    for (let i = 0; i < 180; i += 1) world.step(1 / 60);
    wheel.drive(0.6, 1, 0);
    let lean = 0;
    let least = 1;
    for (let i = 0; i < 240; i += 1) {
      world.step(1 / 60);
      world.readBodyPose(2, pose, 0);
      lean = Math.max(lean, wheel.lean);
      least = Math.min(least, upright(pose));
    }
    // To the right is -x for a thing whose front is +z; leaning to the right is positive.
    expect(pose[0]).toBeLessThan(-1.5);
    expect(lean).toBeGreaterThan(0.12);
    expect(least).toBeGreaterThan(0.6);
    // Let go: it comes back upright and keeps going.
    wheel.drive(0.6, 0, 0);
    for (let i = 0; i < 180; i += 1) world.step(1 / 60);
    world.readBodyPose(2, pose, 0);
    expect(upright(pose)).toBeGreaterThan(0.99);
    expect(Math.abs(wheel.lean)).toBeLessThan(0.05);
    wheel.dispose();
    world.dispose();
  }, 60_000);

  it('brakes to a stop and backs up when asked', async () => {
    const { world, wheel, pose } = await wheelOnAFloor();
    wheel.drive(1, 0, 0);
    for (let i = 0; i < 180; i += 1) world.step(1 / 60);
    wheel.drive(0, 0, 1);
    for (let i = 0; i < 300; i += 1) world.step(1 / 60);
    expect(Math.abs(wheel.speed)).toBeLessThan(0.15);
    world.readBodyPose(2, pose, 0);
    const stopped = pose[2];
    wheel.drive(-1, 0, 0);
    for (let i = 0; i < 240; i += 1) world.step(1 / 60);
    world.readBodyPose(2, pose, 0);
    expect(pose[2]).toBeLessThan(stopped - 0.5);
    expect(upright(pose)).toBeGreaterThan(0.98);
    wheel.dispose();
    world.dispose();
  }, 60_000);

  it('is held at its top speed under throttle: on it, steady, its frame level', async () => {
    const jolt = await loadJolt();
    // A plain disc of the weight, wheel and pull of the monowheel the hold was found on.
    const mass = 250;
    const radius = 0.9475;
    for (const top of [12, 9, 6]) {
      const world = createPhysicsWorld(jolt, { gravity: [0, -9.81, 0] });
      world.addBody({
        id: 1,
        shape: 'box',
        dims: [400, 1, 400],
        position: [0, -1, 0],
        rotation: [0, 0, 0, 1],
        mass: 0,
        kind: 'static',
        layer: LAYER_STATIC,
        mask: 0xffff,
        friction: 0.8,
        restitution: 0,
      });
      const shape = convexHullFromPoints(jolt, disc(radius, 0.2, 0.24 * radius), {
        centreOfMassOffset: [0, -0.2, 0],
      });
      world.addBody({
        id: 2,
        shape: 'convex',
        dims: [],
        position: [0, radius, 0],
        rotation: [0, 0, 0, 1],
        mass,
        kind: 'dynamic',
        layer: LAYER_DEFAULT,
        mask: 0xffff,
        friction: 0.4,
        restitution: 0,
        geometry: shape,
      });
      shape.Release();
      const wheel = world.createMonowheel({
        body: 2,
        wheel: {
          axle: [0, 0, 0],
          radius,
          width: 0.4,
          up: 0.02,
          down: 0.02,
          brake: mass * 6 * radius,
        },
        layer: LAYER_DEFAULT,
        mask: LAYER_STATIC | LAYER_DEFAULT,
        torque: (mass * 4.5 * radius) / 12,
        topSpeed: top,
      });
      for (let i = 0; i < 90; i += 1) world.step(1 / 60);
      wheel.drive(1, 0, 0);
      let fastest = 0;
      let lowest = Infinity;
      let highest = -Infinity;
      let swung = 0;
      // Eighteen seconds of full throttle; the last five are the speed it keeps.
      for (let i = 0; i < 1080; i += 1) {
        world.step(1 / 60);
        fastest = Math.max(fastest, wheel.speed);
        if (i >= 780) {
          lowest = Math.min(lowest, wheel.speed);
          highest = Math.max(highest, wheel.speed);
          swung = Math.max(swung, Math.abs(wheel.pitch));
        }
      }
      const said = `at ${String(top)} m/s`;
      // On its top speed to two parts in a hundred (let go only at the speed, it swung three
      // and more each way for good), a little past it once on the way, its frame level there.
      expect(lowest, said).toBeGreaterThan(0.98 * top);
      expect(highest, said).toBeLessThan(1.02 * top);
      expect(fastest, said).toBeLessThan(1.1 * top);
      expect(swung, said).toBeLessThan((1.5 * Math.PI) / 180);
      wheel.dispose();
      world.dispose();
    }
  }, 120_000);

  it('turns as hard as its lean allows at any speed, at half the steer too, and stays up', async () => {
    const jolt = await loadJolt();
    const mass = 250;
    const radius = 0.9475;
    const dt = 1 / 60;
    // The speed, the steer, and whether it gets there on its own hold (else it is pushed there
    // with its top speed far off, as a game with a launch of its own does).
    const cases: [number, number, boolean][] = [
      [12, 1, true],
      [12, 0.5, true],
      [20, 1, true],
      [30, 1, false],
      [30, 0.5, false],
    ];
    for (const [top, steer, held] of cases) {
      const world = createPhysicsWorld(jolt, { gravity: [0, -9.81, 0] });
      world.addBody({
        id: 1,
        shape: 'box',
        dims: [600, 1, 600],
        position: [0, -1, 0],
        rotation: [0, 0, 0, 1],
        mass: 0,
        kind: 'static',
        layer: LAYER_STATIC,
        mask: 0xffff,
        friction: 0.8,
        restitution: 0,
      });
      const shape = convexHullFromPoints(jolt, disc(radius, 0.2, 0.24 * radius), {
        centreOfMassOffset: [0, -0.2, 0],
      });
      world.addBody({
        id: 2,
        shape: 'convex',
        dims: [],
        position: [-200, radius, -450],
        rotation: [0, 0, 0, 1],
        mass,
        kind: 'dynamic',
        layer: LAYER_DEFAULT,
        mask: 0xffff,
        friction: 0.4,
        restitution: 0,
        geometry: shape,
      });
      shape.Release();
      const wheel = world.createMonowheel({
        body: 2,
        wheel: {
          axle: [0, 0, 0],
          radius,
          width: 0.4,
          up: 0.02,
          down: 0.02,
          brake: mass * 6 * radius,
        },
        layer: LAYER_DEFAULT,
        mask: LAYER_STATIC | LAYER_DEFAULT,
        torque: (mass * 4.5 * radius) / 12,
        topSpeed: held ? top : 60,
      });
      const pose = new Float32Array(7);
      const read = new Float32Array(MOTORCYCLE_WHEEL_STRIDE);
      // What a game asks: the whole throttle, cut at its own top speed when the hold is not used.
      const throttle = (): number => (held || wheel.speed < top ? 1 : 0);
      for (let i = 0; i < 60; i += 1) world.step(dt);
      for (let i = 0; i < 60 * 30 && (wheel.speed < 0.98 * top || i < 180); i += 1) {
        if (!held && wheel.speed < top) world.applyImpulse(2, [0, 0, mass * 8 * dt]);
        wheel.drive(throttle(), 0, 0);
        world.step(dt);
      }
      for (let i = 0; i < 180; i += 1) {
        wheel.drive(throttle(), 0, 0);
        world.step(dt);
      }
      world.readBodyPose(2, pose, 0);
      const heading = (): number =>
        Math.atan2(
          2 * (pose[3] * pose[5] + pose[6] * pose[4]),
          1 - 2 * (pose[3] * pose[3] + pose[4] * pose[4]),
        );
      let was = [pose[0], pose[1], pose[2]];
      let wasV = [0, 0, 0];
      let wasH = heading();
      let turned = 0;
      let covered = 0;
      let slowest = Infinity;
      let fastest = -Infinity;
      let swung = 0;
      let least = 1;
      let hardest = 0;
      let off = 0;
      let quick: number | null = null;
      // Ten seconds of the turn; the last five are the turn it keeps.
      for (let i = 0; i < 600; i += 1) {
        wheel.drive(throttle(), steer, 0);
        world.step(dt);
        world.readBodyPose(2, pose, 0);
        const v = [(pose[0] - was[0]) / dt, (pose[1] - was[1]) / dt, (pose[2] - was[2]) / dt];
        const change = Math.hypot(v[0] - wasV[0], v[1] - wasV[1], v[2] - wasV[2]);
        if (i > 1) hardest = Math.max(hardest, change);
        const h = heading();
        const dh = Math.abs(Math.atan2(Math.sin(h - wasH), Math.cos(h - wasH)));
        // When it first turns at nine tenths of what its lean allows at this speed.
        const allowed = (9.81 * Math.tan(MONOWHEEL.lean)) / Math.max(1, wheel.speed);
        if (quick === null && dh / dt >= 0.9 * allowed) quick = i * dt;
        wheel.read(read);
        if (read[3] === 0) off += 1;
        least = Math.min(least, upright(pose));
        swung = Math.max(swung, Math.abs(wheel.pitch));
        if (i >= 300) {
          turned += dh;
          covered += Math.hypot(pose[0] - was[0], pose[2] - was[2]);
          slowest = Math.min(slowest, wheel.speed);
          fastest = Math.max(fastest, wheel.speed);
        }
        was = [pose[0], pose[1], pose[2]];
        wasV = v;
        wasH = h;
      }
      const said = `at ${String(top)} m/s, steer ${String(steer)}`;
      const sideways = (covered / 5) * (turned / 5);
      // What its lean allows, 10.5 m/s/s at 47 degrees, and no more than a tenth over; a
      // motorbike's tyres hold 9.6. Half the steer asks as much at these speeds.
      expect(sideways, said).toBeGreaterThan(10.2);
      expect(sideways, said).toBeLessThan(11.6);
      // It answers at once (a motorbike's steering takes a quarter of a second to come over).
      expect(quick, said).not.toBeNull();
      expect(quick ?? 9, said).toBeLessThan(0.25);
      // It stays up (never past 55 degrees over), its frame level within two and a half degrees.
      expect(least, said).toBeGreaterThan(Math.cos((55 * Math.PI) / 180));
      expect(swung, said).toBeLessThan((2.5 * Math.PI) / 180);
      // The lean comes on without a knock (the world calls a change of 0.55 m/s in one step a
      // knock) and with its tyre on the ground.
      expect(hardest, said).toBeLessThan(0.5);
      expect(off, said).toBeLessThan(2);
      // Its speed is kept through the turn: on its hold, within two parts in a hundred.
      if (held) {
        expect(slowest, said).toBeGreaterThan(0.98 * top);
        expect(fastest, said).toBeLessThan(1.02 * top);
      } else expect(slowest, said).toBeGreaterThan(0.95 * top);
      wheel.dispose();
      world.dispose();
    }
  }, 240_000);

  it('turns at its most turn where it is slow, and at half the steer by half the steer’s asking', async () => {
    const { world, wheel, pose } = await wheelOnAFloor();
    const dt = 1 / 60;
    wheel.topSpeed = 6;
    const heading = (): number => {
      world.readBodyPose(2, pose, 0);
      return Math.atan2(
        2 * (pose[3] * pose[5] + pose[6] * pose[4]),
        1 - 2 * (pose[3] * pose[3] + pose[4] * pose[4]),
      );
    };
    // The turn it keeps a second after the steer, read over the second after that.
    const rate = (steer: number): number => {
      wheel.drive(1, 0, 0);
      for (let i = 0; i < 480; i += 1) world.step(dt);
      wheel.drive(1, steer, 0);
      for (let i = 0; i < 60; i += 1) world.step(dt);
      const a = heading();
      for (let i = 0; i < 60; i += 1) world.step(dt);
      const b = heading();
      return Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
    };
    const whole = rate(1);
    const half = rate(0.5);
    // At 6 m/s its lean would allow 1.75 rad/s: its most turn, 1.5, is the limit, and half the
    // steer asks half of `steerTurn`, 1 rad/s.
    expect(whole).toBeGreaterThan(1.4);
    expect(whole).toBeLessThan(1.6);
    expect(half).toBeGreaterThan(0.9);
    expect(half).toBeLessThan(1.1);
    expect(upright(pose)).toBeGreaterThan(Math.cos((40 * Math.PI) / 180));
    wheel.drive(1, 0, 0);
    for (let i = 0; i < 180; i += 1) world.step(dt);
    world.readBodyPose(2, pose, 0);
    expect(upright(pose)).toBeGreaterThan(0.99);
    wheel.dispose();
    world.dispose();
  }, 120_000);

  it('falls over and slides to a stop on its side once nobody balances it, and comes back up held again', async () => {
    const { world, wheel, pose } = await wheelOnAFloor();
    const dt = 1 / 60;
    wheel.topSpeed = 12;
    wheel.drive(1, 0, 0);
    for (let i = 0; i < 600; i += 1) world.step(dt);
    // Into a hard turn first: held, it corners leaning as far as its lean allows.
    wheel.drive(1, 1, 0);
    for (let i = 0; i < 120; i += 1) world.step(dt);
    expect(Math.abs(wheel.lean)).toBeGreaterThan(MONOWHEEL.lean - 0.1);
    expect(Math.abs(wheel.lean)).toBeLessThan(MONOWHEEL.lean + 0.1);
    world.readBodyPose(2, pose, 0);
    expect(upright(pose)).toBeGreaterThan(Math.cos(MONOWHEEL.lean + 0.1));
    const fast = wheel.speed;
    expect(fast).toBeGreaterThan(8);
    const let0 = [pose[0], pose[2]];
    // Its rider thrown off: nothing holds it, the throttle let go.
    wheel.balanced = false;
    wheel.drive(0, 0, 0);
    let highest = 0;
    for (let i = 0; i < 480; i += 1) {
      world.step(dt);
      world.readBodyPose(2, pose, 0);
      highest = Math.max(highest, pose[1]);
    }
    // Lying on its side, having slid on from where it was let go, and at rest; never thrown up.
    expect(wheel.balanced).toBe(false);
    expect(upright(pose)).toBeLessThan(0.5);
    expect(Math.hypot(pose[0] - let0[0], pose[2] - let0[1])).toBeGreaterThan(2);
    expect(Math.abs(wheel.speed)).toBeLessThan(0.5);
    expect(highest).toBeLessThan(RADIUS + 0.3);
    // Held again, it is brought back upright from where it lies, without a throw.
    wheel.balanced = true;
    expect(wheel.balanced).toBe(true);
    highest = 0;
    for (let i = 0; i < 300; i += 1) {
      world.step(dt);
      world.readBodyPose(2, pose, 0);
      highest = Math.max(highest, pose[1]);
    }
    expect(upright(pose)).toBeGreaterThan(0.99);
    // (Brought to where it was last told to lean instead of from where it lies, it was thrown
    // two and a half metres up.)
    expect(highest).toBeLessThan(RADIUS + 0.8);
    wheel.dispose();
    world.dispose();
  }, 60_000);

  it('follows a turn asked of it from outside, level and leaning in, and is not left spinning by a knock', async () => {
    const dt = 1 / 60;
    const rows = new Float32Array(4 * BODY_STRIDE);
    // The body's own speeds now (its row: id, place, turn, then the two speeds).
    const speeds = (
      world: PhysicsWorld,
    ): { v: [number, number, number]; w: [number, number, number] } => {
      const n = Math.min(4, world.readBodies(rows));
      for (let i = 0; i < n; i += 1) {
        const o = i * BODY_STRIDE;
        if (rows[o] === 2)
          return {
            v: [rows[o + 8], rows[o + 9], rows[o + 10]],
            w: [rows[o + 11], rows[o + 12], rows[o + 13]],
          };
      }
      return { v: [0, 0, 0], w: [0, 0, 0] };
    };
    const headed = (pose: Float32Array): number =>
      Math.atan2(
        2 * (pose[3] * pose[5] + pose[6] * pose[4]),
        1 - 2 * (pose[3] * pose[3] + pose[4] * pose[4]),
      );
    // What a game's own turning does between steps: the spin about up written to what it asks,
    // and the travel brought round toward the way the thing heads.
    const ask = (world: PhysicsWorld, pose: Float32Array, spin: number): void => {
      world.readBodyPose(2, pose, 0);
      const { v, w } = speeds(world);
      const h = headed(pose);
      const lx = Math.cos(h);
      const lz = -Math.sin(h);
      const slip = (v[0] * lx + v[2] * lz) * (1 - Math.exp(-14 * dt));
      world.setVelocity(2, [v[0] - lx * slip, v[1], v[2] - lz * slip], [w[0], spin, w[2]]);
    };
    // Up to 16 m/s and into its own turn, steered to the right: a spin of -0.65 rad/s.
    const riding = async (): Promise<Awaited<ReturnType<typeof wheelOnAFloor>>> => {
      const made = await wheelOnAFloor();
      made.wheel.topSpeed = 16;
      made.wheel.drive(1, 0, 0);
      for (let i = 0; i < 900; i += 1) made.world.step(dt);
      made.wheel.drive(1, 1, 0);
      for (let i = 0; i < 180; i += 1) made.world.step(dt);
      return made;
    };
    const own = -(9.81 * Math.tan(MONOWHEEL.lean)) / 16;

    // Asked four times its own turn for three seconds.
    {
      const { world, wheel, pose } = await riding();
      expect(speeds(world).w[1]).toBeGreaterThan(own - 0.08);
      expect(speeds(world).w[1]).toBeLessThan(own + 0.08);
      const asked = 4 * own;
      const read = new Float32Array(MOTORCYCLE_WHEEL_STRIDE);
      let off = 0;
      let swung = 0;
      let least = 1;
      for (let i = 0; i < 180; i += 1) {
        ask(world, pose, asked);
        world.step(dt);
        world.readBodyPose(2, pose, 0);
        least = Math.min(least, upright(pose));
        wheel.read(read);
        if (read[3] === 0) off += 1;
        if (i >= 60) swung = Math.max(swung, Math.abs(wheel.pitch));
        // It follows within a tenth of a second, and goes on following.
        if (i >= 6)
          expect(Math.abs(speeds(world).w[1] - asked), `step ${String(i)}`).toBeLessThan(
            0.25 * Math.abs(asked),
          );
      }
      // (held to its own turn it undid the asking every step and turned at 0.34 rad/s)
      expect(Math.abs(speeds(world).w[1] - asked)).toBeLessThan(0.15 * Math.abs(asked));
      // Leaning into it as far as its lean goes, no further; up; its frame level; on its tyre.
      expect(Math.abs(wheel.lean)).toBeGreaterThan(MONOWHEEL.lean - 0.09);
      expect(Math.abs(wheel.lean)).toBeLessThan(MONOWHEEL.lean + 0.05);
      expect(least).toBeGreaterThan(Math.cos((55 * Math.PI) / 180));
      expect(swung).toBeLessThan((2 * Math.PI) / 180);
      expect(off).toBeLessThan(2);
      // Nobody asking any more, still steered: back on its own turn within half a second (the
      // turn its lean allows at the speed it has now: the hard turn cost it some).
      const itsOwn = (): number =>
        -Math.min(1.5, (9.81 * Math.tan(MONOWHEEL.lean)) / Math.max(1, wheel.speed));
      for (let i = 0; i < 30; i += 1) world.step(dt);
      expect(Math.abs(speeds(world).w[1] - itsOwn())).toBeLessThan(0.1);
      for (let i = 0; i < 60; i += 1) world.step(dt);
      expect(Math.abs(speeds(world).w[1] - itsOwn())).toBeLessThan(0.05);
      wheel.dispose();
      world.dispose();
    }

    // A spin written on it once (a placing, a blow): not an asked turn; set right at once.
    {
      const { world, wheel, pose } = await riding();
      ask(world, pose, own - 3);
      for (let i = 0; i < 12; i += 1) world.step(dt);
      expect(Math.abs(speeds(world).w[1] - own)).toBeLessThan(0.1);
      wheel.dispose();
      world.dispose();
    }

    // Another machine running into its outer rear quarter from behind, the way it is steered:
    // a real hit, inside the steps. It is knocked, and is back on its own turn a second later.
    {
      const { world, wheel, pose } = await riding();
      world.readBodyPose(2, pose, 0);
      const h = headed(pose);
      world.addBody({
        id: 3,
        shape: 'box',
        dims: [0.4, 0.5, 1],
        position: [
          pose[0] + Math.cos(h) * 0.55 - Math.sin(h) * 2.6,
          0.6,
          pose[2] - Math.sin(h) * 0.55 - Math.cos(h) * 2.6,
        ],
        rotation: [0, Math.sin(h / 2), 0, Math.cos(h / 2)],
        mass: 350,
        kind: 'dynamic',
        layer: LAYER_DEFAULT,
        mask: 0xffff,
        friction: 0.4,
        restitution: 0.1,
      });
      world.setVelocity(3, [Math.sin(h) * 24, 0, Math.cos(h) * 24], [0, 0, 0]);
      let most = 0;
      for (let i = 0; i < 60; i += 1) {
        world.step(dt);
        most = Math.max(most, Math.abs(speeds(world).w[1] - own));
      }
      expect(Math.abs(speeds(world).w[1] - own)).toBeLessThan(0.1);
      world.readBodyPose(2, pose, 0);
      expect(upright(pose)).toBeGreaterThan(Math.cos((55 * Math.PI) / 180));
      // (it was hit: its spin did move)
      expect(most).toBeGreaterThan(0.05);
      wheel.dispose();
      world.dispose();
    }
  }, 240_000);

  it('is refused on a body that is not there', async () => {
    const world = createPhysicsWorld(await loadJolt(), { gravity: [0, -9.81, 0] });
    expect(() =>
      world.createMonowheel({
        body: 99,
        wheel: { axle: [0, 0, 0], radius: 0.9, width: 0.3, up: 0.02, down: 0.02, brake: 1 },
        layer: 1,
        mask: 3,
      }),
    ).toThrow(/unknown/);
    world.dispose();
  }, 60_000);
});
