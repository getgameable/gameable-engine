/** The real guest loop with explicit host body/vehicle readback, as the race base tests use. */
import { createGuest, RigidBody, type GameContext } from 'gameable';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  createMockHost,
  endFrame,
} from 'gameable/test';
import game from '../src/game';
import { cars, race, run } from '../src/state';

export function boot() {
  const host = createMockHost({
    assets: ['char.p0', 'char.p1', 'char.p2', 'char.p3', 'char.p4', 'char.p5'],
  });
  let context!: GameContext;
  let action: ((ctx: GameContext) => void) | undefined;
  const guest = createGuest(host, {
    ...game,
    init(ctx) {
      game.init?.(ctx);
      context = ctx;
    },
    systems: [
      (ctx) => {
        const next = action;
        action = undefined;
        next?.(ctx);
      },
      ...game.systems!,
    ],
  });
  guest.init(createGameConfig());
  const input = createInputState();
  const poses = cars.map((car) => ({
    x: car.position.x,
    z: car.position.z,
    vx: 0,
    vz: 0,
    yaw: 0,
    steer: 0,
  }));
  let frame = 0;
  const tick = (start = false) => {
    const bodies = new Float32Array(6 * 15),
      vehicles = new Float32Array(2 + 6 * 22);
    vehicles.set([1, 22]);
    for (let i = 0; i < 6; i++) {
      const p = poses[i],
        body = RigidBody.handle[cars[i].entity];
      bodies.set(
        [
          body,
          p.x,
          0.8,
          p.z,
          0,
          Math.sin(p.yaw / 2),
          0,
          Math.cos(p.yaw / 2),
          p.vx,
          0,
          p.vz,
          0,
          0,
          0,
          1,
        ],
        i * 15,
      );
      vehicles.set([body, Math.hypot(p.vx, p.vz), 15, p.steer, 0, 0], 2 + i * 22);
    }
    const output = structuredClone(
      guest.tick(
        createFrameInput({
          frame: frame++,
          input,
          bodies,
          vehicles,
          events: start ? [{ tag: 'start', val: { reason: 'playtest' } }] : [],
        }),
      ),
    );
    for (const command of output.commands) {
      if (command.tag !== 'reset-vehicle') continue;
      const index = cars.findIndex((car) => RigidBody.handle[car.entity] === command.val.body);
      if (index < 0) continue;
      const p = poses[index];
      p.x = command.val.position.x;
      p.z = command.val.position.z;
      p.vx = p.vz = 0;
    }
    endFrame(input);
    return output;
  };
  const ticks = (n: number) => {
    for (let i = 0; i < n; i++) tick();
  };
  const start = () => {
    tick(true);
    ticks(182);
    if (run.phase !== 'racing') throw new Error('Countdown failed');
  };
  const lap = (index = 0) => {
    for (let step = 0; step <= 65; step++) {
      const angle = (step * Math.PI) / 32;
      poses[index].x = 30 * Math.cos(angle);
      poses[index].z = 30 * Math.sin(angle);
      tick();
    }
  };
  return {
    guest,
    host,
    input,
    poses,
    tick,
    ticks,
    start,
    lap,
    get ctx() {
      return context;
    },
    run(fn: (ctx: GameContext) => void) {
      action = fn;
      return tick();
    },
    progress: () => race.progress(1),
  };
}
