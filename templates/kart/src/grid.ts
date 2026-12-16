import {
  AIController,
  WheeledVehicle,
  actors,
  clearVehicleGrip,
  destroyActor,
  followRacingLine,
  possess,
  prefab,
  resetVehicle,
  spawnActor,
  Transform,
  markMoved,
  TRANSFORM_FLAGS,
  type GameContext,
} from 'gameable';
import cast from './cast.json';
import { resetPads } from './pads';
import { classNames, kartClasses, lineNames } from './content';
import { brains, cars, drivers, race, resetLanes } from './state';

const starts = Array.from({ length: 6 }, (_, i) => ({
  x: 28 + (i % 2) * 4,
  y: 0.8,
  z: -4 - Math.floor(i / 2) * 5,
}));
const driverPrefabs = cast.drivers.map((driver) =>
  prefab({ character: driver.asset, scale: [0.65, 0.65, 0.65] }),
);
const skills = new Float32Array(6);
const offsets = new Float32Array(6);
const route = { speed: 11, cornerSpeed: 8, lookAhead: 6, lateralOffset: 0, loop: true };

export function setupGrid(ctx: GameContext): void {
  cars.length = 0;
  brains.length = 0;
  for (let i = 0; i < 6; i++) {
    const stats = kartClasses.get(classNames[i])!;
    const car = spawnActor(ctx, WheeledVehicle, {
      name: `kart${String(i)}`,
      position: starts[i],
      props: {
        handling: 'drift',
        maxSpeed: stats.speed,
        acceleration: stats.accel,
        steerAngle: stats.handling,
        mass: stats.weight,
      },
    });
    cars.push(car);
    drivers[i] = ctx.spawn(driverPrefabs[i], starts[i]);
    // Generated only in init, from the guest's env-seeded RNG.
    skills[i] = ctx.rng.range(0.92, 1.08);
    offsets[i] = ctx.rng.range(-1.1, 1.1);
    if (i > 0) {
      const brain = spawnActor(ctx, AIController, { position: starts[i] });
      possess(ctx, brain, car);
      brains.push(brain);
    }
  }
  resetGrid(ctx);
}
export function resetGrid(ctx: GameContext): void {
  const transients = actors.withTag('kart-item');
  for (let i = 0; i < transients.length; i++) destroyActor(ctx, transients[i]);
  const boxes = actors.withTag('kart-box');
  for (let i = 0; i < boxes.length; i++)
    (boxes[i].state.pickup as { cooldown: number }).cooldown = 0;
  resetLanes();
  resetPads();
  race.reset();
  race.init(ctx);
  for (let i = 0; i < cars.length; i++) {
    const car = cars[i];
    resetVehicle(ctx, car, starts[i], 0);
    clearVehicleGrip(ctx, car);
    car.state.frozen = true;
    car.state.parked = false;
    race.register(ctx, { racer: i + 1, seat: i === 0 ? 0 : null, entity: car.entity });
    if (i > 0) {
      resumeBot(ctx, i);
    }
  }
}
export function seatDrivers(): void {
  for (let i = 0; i < cars.length; i++) {
    const car = cars[i],
      driver = drivers[i],
      e = car.entity;
    Transform.x[driver] = car.position.x;
    Transform.y[driver] = car.position.y + 0.25;
    Transform.z[driver] = car.position.z;
    Transform.qx[driver] = Transform.qx[e];
    Transform.qy[driver] = Transform.qy[e];
    Transform.qz[driver] = Transform.qz[e];
    Transform.qw[driver] = Transform.qw[e];
    markMoved(driver, TRANSFORM_FLAGS.POSITION | TRANSFORM_FLAGS.ROTATION);
  }
}

/** Resume the engine request after its bounded stuck recovery aborts. */
export function resumeBot(ctx: GameContext, index: number): void {
  route.speed = 11 * skills[index];
  route.cornerSpeed = 8 * skills[index];
  route.lateralOffset = offsets[index];
  followRacingLine(ctx, brains[index - 1], lineNames, route);
}
