import process from 'node:process';
import { afterEach, expect, it } from 'vitest';
import {
  actors,
  RigidBody,
  resetVehicle,
  driveTowards,
  vehicleStateOf,
  stopDriving,
} from 'gameable';
import { boot, scriptDriver } from './harness';
import { fireRocket, dropOil, Rocket } from './weapons';

let t: Awaited<ReturnType<typeof boot>> | undefined;
afterEach(() => {
  t?.dispose();
  t = undefined;
});

it('scripted player and four offset rivals complete three real-physics laps; places change and police close', async () => {
  t = await boot();
  const car = t.game.cars[0];
  const drive = scriptDriver(car, t.input);
  const orders = new Set<string>();
  let closestPolice = Infinity;
  let frames = 0;
  for (; frames < 9000; frames++) {
    if (frames >= 240) drive();
    t.tick();
    orders.add(t.race.standings.map((p) => p.racer).join(','));
    closestPolice = Math.min(
      closestPolice,
      Math.hypot(
        car.position.x - t.game.police.position.x,
        car.position.z - t.game.police.position.z,
      ),
    );
    if (t.race.standings.every((p) => p.status === 'finished')) break;
  }
  process.stdout.write(
    'vehicle-race solo ' +
      JSON.stringify({
        finishFrame: frames,
        closestPolice,
        orders: orders.size,
        progress: t.race.standings.map((p) => [p.racer, p.completedLaps, p.nextGate]),
        ...t.costs.report(),
      }) +
      '\n',
  );
  expect(t.race.standings).toHaveLength(5);
  expect(t.race.standings.every((p) => p.completedLaps === 3 && p.status === 'finished')).toBe(
    true,
  );
  expect(new Set(t.race.standings.map((p) => p.finishPlace)).size).toBe(5);
  expect(orders.size).toBeGreaterThan(1);
  expect(closestPolice).toBeLessThan(5);
}, 60000);

it('the reference homing rocket hits and slows a rival without Health', async () => {
  t = await boot();
  // Isolate the encounter using supported reset/possession APIs, not synthetic hits.
  t.run((ctx) => {
    stopDriving(ctx, t!.game.policeBrain);
    resetVehicle(ctx, t!.game.police, { x: -40, y: 0.8, z: -40 }, 0);
    resetVehicle(ctx, t!.game.cars[0], { x: 31, y: 0.8, z: -20 }, 0);
    resetVehicle(ctx, t!.game.cars[1], { x: 30, y: 0.8, z: -8 }, 0);
    driveTowards(ctx, t!.game.brains[0], { x: 30, y: 0, z: 1000 }, { speed: 16 });
  });
  for (let i = 0; i < 180; i++) t.tick();
  const rival = t.game.cars[1];
  t.run((ctx) => {
    resetVehicle(
      ctx,
      t!.game.cars[0],
      { x: rival.position.x + 1, y: rival.position.y, z: rival.position.z - 12 },
      0,
    );
    fireRocket(ctx, t!.game.cars[0], rival);
  });
  let hitSpeed = 0,
    hits = 0;
  for (let i = 0; i < 240; i++) {
    const out = t.tick();
    if (
      out.commands.some(
        (c) => c.tag === 'apply-impulse' && c.val.body === RigidBody.handle[rival.entity],
      )
    ) {
      hitSpeed = Math.abs(vehicleStateOf(rival)!.speed);
      hits++;
      break;
    }
  }
  expect(hits).toBe(1);
  expect(actors.ofClass(Rocket)).toHaveLength(0);
  t.tick();
  const after = Math.abs(vehicleStateOf(rival)!.speed);
  process.stdout.write('vehicle-race rocket ' + JSON.stringify({ hitSpeed, after }) + '\n');
  expect(after).toBeLessThan(hitSpeed * 0.85);
  for (let i = 0; i < 40; i++)
    expect(t.tick().commands.some((c) => c.tag === 'apply-impulse')).toBe(false);
}, 30000);

it('fall and respawn preserve an earned lap and last gate; circuit reset clears progress', async () => {
  t = await boot(1, 'authority');
  const car = t.game.cars[0];
  const drive = scriptDriver(car, t.input);
  const player = { seq: 0, player: 0, entity: car.entity, input: t.input };
  for (
    let i = 0;
    i < 3600 && (t.race.progress(1)!.completedLaps < 1 || t.race.progress(1)!.lastGate !== 1);
    i++
  ) {
    drive();
    t.tick([player]);
  }
  const before = t.race.progress(1)!;
  expect(before.completedLaps).toBeGreaterThanOrEqual(1);
  const laps = before.completedLaps,
    gate = before.lastGate,
    pose = [...before.respawnPose.position];
  t.run((ctx) => {
    resetVehicle(ctx, car, { x: 60, y: -20, z: 0 }, 0);
    t!.race.markTeleported(1);
  });
  for (let i = 0; i < 4; i++) t.tick([player]);
  expect(car.alive).toBe(true);
  expect(car.position.y).toBeGreaterThan(-10);
  expect(Math.hypot(car.position.x - pose[0], car.position.z - pose[2])).toBeLessThan(3);
  expect(t.race.progress(1)).toMatchObject({ completedLaps: laps, lastGate: gate });
  const saved = t.race.snapshot();
  t.race.reset();
  expect(t.race.standings).toHaveLength(0);
  t.race.restore(saved);
  expect(t.race.progress(1)).toMatchObject({ completedLaps: laps, lastGate: gate });
}, 30000);

it('oil from the reference recipe reduces grip and increases tyre slip on the same scripted turn', async () => {
  async function run(oil: boolean) {
    const fixture = await boot();
    t = fixture;
    const car = fixture.game.cars[0];
    fixture.run((ctx) => {
      stopDriving(ctx, fixture.game.policeBrain);
      resetVehicle(ctx, fixture.game.police, { x: -40, y: 0.8, z: -40 }, 0);
      resetVehicle(ctx, car, { x: 30, y: 0.8, z: -25 }, 0);
      for (let j = 0; j < 4; j++) {
        stopDriving(ctx, fixture.game.brains[j]);
        resetVehicle(ctx, fixture.game.cars[j + 1], { x: -35, y: 0.8, z: -30 + j * 6 }, 0);
      }
    });
    fixture.input.control = { yaw: 0, pitch: 0, moveX: 0, moveY: 1, spawn: 0 };
    let minGrip = 1,
      slip = 0;
    for (let i = 0; i < 260; i++) {
      if (i === 180)
        fixture.run((ctx) => {
          // A stationary donor drops the exact recipe ahead of the already moving car.
          const donor = fixture.game.cars[1];
          resetVehicle(
            ctx,
            donor,
            { x: car.position.x, y: car.position.y, z: car.position.z + 4 },
            0,
          );
          if (oil) dropOil(ctx, donor);
          resetVehicle(ctx, donor, { x: -35, y: 0.8, z: -30 }, 0);
        });
      if (i === 190) fixture.input.control!.moveX = 0.5;
      const out = fixture.tick();
      const cmd = out.commands.find(
        (c) => c.tag === 'set-vehicle-input' && c.val.body === RigidBody.handle[car.entity],
      );
      if (cmd?.tag === 'set-vehicle-input') minGrip = Math.min(minGrip, cmd.val.gripScale);
      if (i > 190) {
        slip += vehicleStateOf(car)!.wheels.reduce((n, w) => n + Math.abs(w.slip), 0);
      }
    }
    const end = { ...car.position };
    fixture.dispose();
    t = undefined;
    return { minGrip, slip, end };
  }
  const dry = await run(false),
    oil = await run(true);
  process.stdout.write('vehicle-race oil ' + JSON.stringify({ dry, oil }) + '\n');
  expect(dry.minGrip).toBe(1);
  expect(oil.minGrip).toBeCloseTo(0.15);
  expect(oil.slip).toBeGreaterThan(dry.slip * 2);
  expect(Math.hypot(oil.end.x - dry.end.x, oil.end.z - dry.end.z)).toBeGreaterThan(2);
}, 30000);

it('an AI racer falls mid-race, recovers its accepted gate, and continues to finish', async () => {
  t = await boot();
  const car = t.game.cars[1];
  for (
    let i = 0;
    i < 3000 && (t.race.progress(10)!.completedLaps < 1 || t.race.progress(10)!.lastGate !== 1);
    i++
  )
    t.tick();
  const before = t.race.progress(10)!;
  expect(before.completedLaps).toBeGreaterThanOrEqual(1);
  const laps = before.completedLaps,
    gate = before.lastGate;
  const pose = [...before.respawnPose.position];
  t.run((ctx) => resetVehicle(ctx, car, { x: 60, y: -20, z: 0 }, 0));
  const out = t.tick();
  expect(out.commands.some((c) => c.tag === 'reset-vehicle')).toBe(true);
  for (let i = 0; i < 4; i++) t.tick();
  expect(car.alive).toBe(true);
  expect(car.position.y).toBeGreaterThan(-10);
  expect(Math.hypot(car.position.x - pose[0], car.position.z - pose[2])).toBeLessThan(3);
  expect(t.race.progress(10)).toMatchObject({ completedLaps: laps, lastGate: gate });
  for (let i = 0; i < 5000 && t.race.progress(10)!.status !== 'finished'; i++) t.tick();
  expect(t.race.progress(10)).toMatchObject({ completedLaps: 3, status: 'finished' });
}, 60000);
