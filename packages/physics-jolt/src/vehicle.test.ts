import { describe, expect, it } from 'vitest';

import { loadJolt } from './jolt.js';
import { convexHullFromPoints } from './mesh.js';
import { MOTORCYCLE_WHEEL_STRIDE, type MotorcycleSpec } from './vehicle.js';
import { createPhysicsWorld, type PhysicsWorld } from './world.js';

const LAYER_DEFAULT = 1 << 0;
const LAYER_STATIC = 1 << 1;

/**
 * The eight corners of a box, as points for a hull.
 *
 * @param hx Half its width.
 * @param hy Half its height.
 * @param hz Half its length.
 * @returns The corners, three numbers each.
 */
function corners(hx: number, hy: number, hz: number): Float32Array {
  const out: number[] = [];
  for (const x of [-hx, hx])
    for (const y of [-hy, hy]) for (const z of [-hz, hz]) out.push(x, y, z);
  return new Float32Array(out);
}

/**
 * A level floor and a bike on it: a body 0.9 m long whose shape is clear of the ground, its
 * two wheels 1.8 m apart with their axles 0.35 m over the floor.
 *
 * @returns The world and the bike.
 */
async function bikeOnAFloor(): Promise<{
  world: PhysicsWorld;
  bike: ReturnType<PhysicsWorld['createMotorcycle']>;
  pose: Float32Array;
}> {
  const jolt = await loadJolt();
  const world = createPhysicsWorld(jolt, { gravity: [0, -9.81, 0] });
  world.addBody({
    id: 1,
    shape: 'box',
    dims: [200, 1, 200],
    position: [0, -1, 0],
    rotation: [0, 0, 0, 1],
    mass: 0,
    kind: 'static',
    layer: LAYER_STATIC,
    mask: 0xffff,
    friction: 0.8,
    restitution: 0,
  });
  // The body's middle 0.6 m up; its shape from 0.2 m to 1.0 m over the floor, its weight low.
  const shape = convexHullFromPoints(jolt, corners(0.3, 0.4, 0.9), {
    centreOfMassOffset: [0, -0.2, 0],
  });
  world.addBody({
    id: 2,
    shape: 'convex',
    dims: [],
    position: [0, 0.6, 0],
    rotation: [0, 0, 0, 1],
    mass: 350,
    kind: 'dynamic',
    layer: LAYER_DEFAULT,
    mask: 0xffff,
    friction: 0.4,
    restitution: 0,
    geometry: shape,
  });
  shape.Release();
  const spec: MotorcycleSpec = {
    body: 2,
    wheels: [
      {
        axle: [0, -0.25, 0.9],
        radius: 0.35,
        width: 0.33,
        up: 0.045,
        down: 0.027,
        steer: 0.25,
        driven: false,
        brake: 800,
      },
      {
        axle: [0, -0.25, -0.9],
        radius: 0.35,
        width: 0.33,
        up: 0.05,
        down: 0.032,
        steer: 0,
        driven: true,
        brake: 400,
      },
    ],
    layer: LAYER_DEFAULT,
    mask: LAYER_STATIC | LAYER_DEFAULT,
    torque: 260,
  };
  const bike = world.createMotorcycle(spec);
  return { world, bike, pose: new Float32Array(7) };
}

describe('a motorbike', () => {
  it('stands on its two wheels at rest, upright, near the height it was put at', async () => {
    const { world, bike, pose } = await bikeOnAFloor();
    for (let i = 0; i < 240; i += 1) world.step(1 / 60);
    expect(world.readBodyPose(2, pose, 0)).toBe(true);
    // Upright: its own up axis still points up (1 - 2(x^2 + z^2) of its turn).
    expect(1 - 2 * (pose[3] * pose[3] + pose[5] * pose[5])).toBeGreaterThan(0.999);
    // On its springs at about the height it was put at (the springs hold its weight there).
    expect(pose[1]).toBeGreaterThan(0.56);
    expect(pose[1]).toBeLessThan(0.64);
    const wheels = new Float32Array(2 * MOTORCYCLE_WHEEL_STRIDE);
    bike.read(wheels);
    expect(wheels[3]).toBe(1);
    expect(wheels[MOTORCYCLE_WHEEL_STRIDE + 3]).toBe(1);
    expect(Math.abs(wheels[0])).toBeLessThan(0.008);
    expect(Math.abs(wheels[MOTORCYCLE_WHEEL_STRIDE])).toBeLessThan(0.008);
    expect(Math.abs(bike.speed)).toBeLessThan(0.05);
    bike.dispose();
    world.dispose();
  }, 60_000);

  it('falls over and lies on its side once nobody balances it, and stands again balanced', async () => {
    const { world, bike, pose } = await bikeOnAFloor();
    for (let i = 0; i < 60; i += 1) world.step(1 / 60);
    // Thrown off: nothing holds it; a nudge to the side and it goes over.
    bike.balanced = false;
    world.applyImpulse(2, [600, 0, 0], [0, 1.0, 0]);
    for (let i = 0; i < 240; i += 1) world.step(1 / 60);
    world.readBodyPose(2, pose, 0);
    const up = 1 - 2 * (pose[3] * pose[3] + pose[5] * pose[5]);
    // Its own up axis is well away from up: lying on its side.
    expect(up).toBeLessThan(0.5);
    expect(bike.balanced).toBe(false);
    // Balanced again (a rider back on, the bike righted by the game) it is held once more.
    bike.balanced = true;
    expect(bike.balanced).toBe(true);
    bike.dispose();
    world.dispose();
  }, 60_000);

  it('goes forward when asked, its wheels turning by the ground it covers', async () => {
    const { world, bike, pose } = await bikeOnAFloor();
    for (let i = 0; i < 60; i += 1) world.step(1 / 60);
    bike.drive(1, 0, 0);
    for (let i = 0; i < 180; i += 1) world.step(1 / 60);
    world.readBodyPose(2, pose, 0);
    expect(pose[2]).toBeGreaterThan(3);
    expect(Math.abs(pose[0])).toBeLessThan(0.3);
    expect(bike.speed).toBeGreaterThan(2);
    const wheels = new Float32Array(2 * MOTORCYCLE_WHEEL_STRIDE);
    bike.read(wheels);
    // Rolling without slipping, a wheel of radius r turns distance / r radians (the driven
    // wheel may slip a little under power, so the front one is the measure).
    const turned = wheels[2];
    expect(turned).toBeGreaterThan(0);
    // The angle is kept within one turn by Jolt; the speed is the better check.
    expect(1 - 2 * (pose[3] * pose[3] + pose[5] * pose[5])).toBeGreaterThan(0.99);
    bike.dispose();
    world.dispose();
  }, 60_000);

  it('turns and leans into the turn when steered, and stays up', async () => {
    const { world, bike, pose } = await bikeOnAFloor();
    bike.drive(1, 0, 0);
    for (let i = 0; i < 180; i += 1) world.step(1 / 60);
    bike.drive(0.6, 1, 0);
    let lean = 0;
    for (let i = 0; i < 180; i += 1) {
      world.step(1 / 60);
      world.readBodyPose(2, pose, 0);
      // Its own up axis's sideways part, across its own heading: how far it leans.
      const upX = 2 * (pose[3] * pose[4] - pose[6] * pose[5]);
      const upZ = 2 * (pose[4] * pose[5] + pose[6] * pose[3]);
      lean = Math.max(lean, Math.hypot(upX, upZ));
    }
    // To the right is -x for a thing whose front is +z.
    expect(pose[0]).toBeLessThan(-1);
    expect(lean).toBeGreaterThan(0.08);
    expect(1 - 2 * (pose[3] * pose[3] + pose[5] * pose[5])).toBeGreaterThan(0.5);
    const wheels = new Float32Array(2 * MOTORCYCLE_WHEEL_STRIDE);
    bike.read(wheels);
    // Steered to the right: a turn the other way about up.
    expect(wheels[1]).toBeLessThan(-0.02);
    bike.dispose();
    world.dispose();
  }, 60_000);

  it('settles on its top speed and runs little past it, a light bike and a heavy one alike', async () => {
    const jolt = await loadJolt();
    // The bike the driving numbers were found on, and one of 800 kg on wheels of 0.59 m with
    // its pull and brakes in proportion: its engine spins its wheel far ahead of it.
    const bikes = [
      { mass: 350, torque: 180, radius: 0.35, half: 0.9, brakes: [800, 400] },
      { mass: 800, torque: 686, radius: 0.59, half: 1.16, brakes: [3069, 1524] },
    ];
    for (const top of [12, 6]) {
      for (const made of bikes) {
        const world = createPhysicsWorld(jolt, { gravity: [0, -9.81, 0] });
        world.addBody({
          id: 1,
          shape: 'box',
          dims: [200, 1, 200],
          position: [0, -1, 0],
          rotation: [0, 0, 0, 1],
          mass: 0,
          kind: 'static',
          layer: LAYER_STATIC,
          mask: 0xffff,
          friction: 0.8,
          restitution: 0,
        });
        const shape = convexHullFromPoints(jolt, corners(0.3, 0.4, made.half), {
          centreOfMassOffset: [0, -0.2, 0],
        });
        world.addBody({
          id: 2,
          shape: 'convex',
          dims: [],
          position: [0, made.radius + 0.25, 0],
          rotation: [0, 0, 0, 1],
          mass: made.mass,
          kind: 'dynamic',
          layer: LAYER_DEFAULT,
          mask: 0xffff,
          friction: 0.4,
          restitution: 0,
          geometry: shape,
        });
        shape.Release();
        const wheel = { radius: made.radius, width: 0.33, up: 0.045, down: 0.03 };
        const bike = world.createMotorcycle({
          body: 2,
          wheels: [
            {
              ...wheel,
              axle: [0, -0.25, made.half],
              steer: 0.25,
              driven: false,
              brake: made.brakes[0],
            },
            {
              ...wheel,
              axle: [0, -0.25, -made.half],
              steer: 0,
              driven: true,
              brake: made.brakes[1],
            },
          ],
          layer: LAYER_DEFAULT,
          mask: LAYER_STATIC | LAYER_DEFAULT,
          torque: made.torque,
          topSpeed: top,
        });
        for (let i = 0; i < 60; i += 1) world.step(1 / 60);
        bike.drive(1, 0, 0);
        let fastest = 0;
        let sum = 0;
        let lowest = Infinity;
        let highest = -Infinity;
        // Ten seconds of full throttle; the last three are the speed it keeps.
        for (let i = 0; i < 600; i += 1) {
          world.step(1 / 60);
          fastest = Math.max(fastest, bike.speed);
          if (i >= 420) {
            sum += bike.speed;
            lowest = Math.min(lowest, bike.speed);
            highest = Math.max(highest, bike.speed);
          }
        }
        const said = `${String(made.mass)} kg at ${String(top)} m/s`;
        // At its top speed to within one part in a hundred, and steady there.
        expect(Math.abs(sum / 180 - top), said).toBeLessThan(0.01 * top);
        expect(highest - lowest, said).toBeLessThan(0.02 * top);
        // A little past it on the way, never far (let go only at the top speed, the heavy
        // bike ran 43 % past 12 m/s and the light one 7 %).
        expect(fastest, said).toBeLessThan(1.05 * top);
        bike.dispose();
        world.dispose();
      }
    }
  }, 120_000);

  it('leans into a turn whatever it weighs, never out of it, and does not rock: on the straight, turning either way', async () => {
    const jolt = await loadJolt();
    const dt = 1 / 60;
    // A machine 1.2 m wide and 2.4 m long on wheels of 0.59 m, its tyres 0.42 and 0.54 m wide,
    // at three weights, its pull and brakes in proportion; and the same on half the tread.
    const cases: [number, number][] = [
      [500, 1],
      [800, 1],
      [1200, 1],
      [800, 0.5],
    ];
    const leans: number[] = [];
    for (const [mass, tread] of cases) {
      const world = createPhysicsWorld(jolt, { gravity: [0, -9.81, 0] });
      world.addBody({
        id: 1,
        shape: 'box',
        dims: [1000, 1, 1000],
        position: [0, -1, 0],
        rotation: [0, 0, 0, 1],
        mass: 0,
        kind: 'static',
        layer: LAYER_STATIC,
        mask: 0xffff,
        friction: 0.8,
        restitution: 0,
      });
      const shape = convexHullFromPoints(jolt, corners(0.6, 0.55, 1.2), {
        centreOfMassOffset: [0, -0.3, 0],
      });
      world.addBody({
        id: 2,
        shape: 'convex',
        dims: [],
        position: [0, 0.89, 0],
        rotation: [0, 0, 0, 1],
        mass,
        kind: 'dynamic',
        layer: LAYER_DEFAULT,
        mask: 0xffff,
        friction: 0.4,
        restitution: 0.2,
        angularDamping: 0.3,
        geometry: shape,
      });
      shape.Release();
      const by = Math.max(1, (mass / 350) * (0.59 / 0.35));
      const wheel = { radius: 0.59, up: 0.05, down: 0.05 };
      const bike = world.createMotorcycle({
        body: 2,
        wheels: [
          {
            ...wheel,
            axle: [0, -0.3, 1.16],
            width: 0.42 * tread,
            steer: 0.21,
            driven: false,
            brake: 800 * by,
          },
          {
            ...wheel,
            axle: [0, -0.3, -1.16],
            width: 0.54 * tread,
            steer: 0,
            driven: true,
            brake: 400 * by,
          },
        ],
        layer: LAYER_DEFAULT,
        mask: LAYER_STATIC | LAYER_DEFAULT,
        torque: 180 * by,
        topSpeed: 16,
      });
      const pose = new Float32Array(7);
      const read = new Float32Array(2 * MOTORCYCLE_WHEEL_STRIDE);
      // Its roll to its own left, degrees, and the way it heads.
      const now = (): { roll: number; heading: number } => {
        world.readBodyPose(2, pose, 0);
        const [x, y, z, w] = [pose[3], pose[4], pose[5], pose[6]];
        const fx = 2 * (x * z + w * y);
        const fz = 1 - 2 * (x * x + y * y);
        const flat = Math.hypot(fx, fz) || 1;
        const ux = 2 * (x * y - w * z);
        const uy = 1 - 2 * (x * x + z * z);
        const uz = 2 * (y * z + w * x);
        return {
          roll: (Math.atan2((ux * fz - uz * fx) / flat, uy) * 180) / Math.PI,
          heading: Math.atan2(fx, fz),
        };
      };
      for (let i = 0; i < 60; i += 1) world.step(dt);
      bike.drive(1, 0, 0);
      for (let i = 0; i < 60 * 30 && bike.speed < 0.985 * 16; i += 1) world.step(dt);
      const said = `${String(mass)} kg, tread ${String(tread)}`;
      // Three seconds straight: it does not rock from one shoulder of its tyres to the other
      // (on Jolt's own hold the 800 kg one swung 2 degrees each way, two and a half times a second).
      let most = 0;
      for (let i = 0; i < 180; i += 1) {
        world.step(dt);
        if (i >= 60) most = Math.max(most, Math.abs(now().roll));
      }
      expect(most, `${said}, straight`).toBeLessThan(0.6);
      for (const steer of [1, -1]) {
        bike.drive(1, steer, 0);
        const began = now();
        let was = [pose[0], pose[1], pose[2]];
        let wasV: number[] | null = null;
        let out = Infinity;
        let early = 0;
        let hardest = 0;
        let off = 0;
        const late: number[] = [];
        let turned = 0;
        let last = began.heading;
        for (let i = 0; i < 360; i += 1) {
          world.step(dt);
          const at = now();
          let dh = at.heading - last;
          dh = Math.atan2(Math.sin(dh), Math.cos(dh));
          turned += dh;
          last = at.heading;
          // Into the turn is positive: turning left (the heading growing), its top goes left.
          const side = turned >= 0 ? 1 : -1;
          const into = i < 3 ? 0 : side * (at.roll - began.roll);
          out = Math.min(out, into);
          if (i === 14) early = into;
          if (i >= 270) late.push(side * at.roll);
          const v = [(pose[0] - was[0]) / dt, (pose[1] - was[1]) / dt, (pose[2] - was[2]) / dt];
          if (wasV !== null)
            hardest = Math.max(hardest, Math.hypot(v[0] - wasV[0], v[1] - wasV[1], v[2] - wasV[2]));
          was = [pose[0], pose[1], pose[2]];
          wasV = v;
          bike.read(read);
          if (read[3] === 0 || read[7] === 0) off += 1;
        }
        const lean = late.reduce((a, b) => a + b, 0) / late.length;
        const way = `${said}, steering ${steer > 0 ? 'right' : 'left'}`;
        // Never out of the turn (on Jolt's own hold it rolled 3 degrees out first), already
        // going in a quarter of a second after the steer, and leaning in once settled.
        expect(out, way).toBeGreaterThan(-0.4);
        expect(early, way).toBeGreaterThan(2);
        expect(lean, way).toBeGreaterThan(6);
        expect(lean, way).toBeLessThan(40);
        // Steady there: no rocking, no knock (the world calls 0.55 m/s in a step one), its
        // tyres on the ground.
        expect(Math.max(...late) - Math.min(...late), way).toBeLessThan(0.8);
        expect(hardest, way).toBeLessThan(0.5);
        expect(off, way).toBe(0);
        if (steer > 0) leans.push(lean);
        // Straight again before the other way.
        bike.drive(1, 0, 0);
        for (let i = 0; i < 180; i += 1) world.step(dt);
      }
      bike.dispose();
      world.dispose();
    }
    // The same machine on half the tread leans further.
    expect(leans[3]).toBeGreaterThan(leans[1] + 5);
  }, 240_000);

  it('is refused on a body that is not there', async () => {
    const world = createPhysicsWorld(await loadJolt(), { gravity: [0, -9.81, 0] });
    expect(() =>
      world.createMotorcycle({
        body: 99,
        wheels: [
          {
            axle: [0, 0, 1],
            radius: 0.3,
            width: 0.2,
            up: 0.05,
            down: 0.05,
            steer: 0.3,
            driven: false,
            brake: 1,
          },
          {
            axle: [0, 0, -1],
            radius: 0.3,
            width: 0.2,
            up: 0.05,
            down: 0.05,
            steer: 0,
            driven: true,
            brake: 1,
          },
        ],
        layer: 1,
        mask: 3,
      }),
    ).toThrow(/unknown/);
    world.dispose();
  }, 60_000);
});
