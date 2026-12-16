import { performance } from 'node:perf_hooks';
import {
  createGuest,
  defineGame,
  vehicleStateOf,
  computeDrive,
  defaultDriveTuning,
  splineOf,
  actors,
} from 'gameable';
import type { ActorHandle, GameContext, FrameOutput, PlayerInput, SplinePath } from 'gameable';
import { createPhysicsWorld, loadJolt } from 'gameable/physics';
import { createAssetRegistry, parseManifest } from 'gameable/assets';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  createMockHost,
  press,
  release,
} from 'gameable/test';
import { ServerAdapter, ServerHost } from '../../packages/wasm-host/src/server/index';
import { applyOutput } from '../../packages/wasm-host/src/apply';
import { vehicleBridge } from '../../packages/wasm-host/src/adapter/VehicleBridge';
import { setActiveRuntime } from '../../packages/sdk/src/state';
import { createRaceGame } from './game';

export class Costs {
  guest: number[] = [];
  host: number[] = [];
  maxCommands = 0;
  maxVehicleInputs = 0;
  record(out: FrameOutput) {
    this.maxCommands = Math.max(this.maxCommands, out.commands.length);
    this.maxVehicleInputs = Math.max(
      this.maxVehicleInputs,
      out.commands.filter((c) => c.tag === 'set-vehicle-input').length,
    );
  }
  report() {
    const summarize = (samples: number[]) => {
      const sorted = [...samples].sort((a, b) => a - b);
      return {
        mean: samples.reduce((a, b) => a + b, 0) / samples.length,
        p95: sorted[Math.floor(sorted.length * 0.95)],
      };
    };
    return {
      frames: this.guest.length,
      guestMs: summarize(this.guest),
      hostMs: summarize(this.host),
      maxCommands: this.maxCommands,
      maxVehicleInputs: this.maxVehicleInputs,
    };
  }
}

export async function boot(humans = 1, role: 'solo' | 'authority' = 'solo') {
  const game = createRaceGame(humans);
  const world = Object.assign(createPhysicsWorld(await loadJolt()), { debugWireframe() {} });
  const adapter = new ServerAdapter(world);
  const queries = new ServerHost(
    world,
    createAssetRegistry({ manifest: parseManifest({ version: 1, assets: [] }), loaders: {} }),
    adapter,
  );
  const host = createMockHost();
  host.raycast = queries.raycast.bind(queries);
  let action: ((ctx: GameContext) => void) | undefined;
  const guest = createGuest(
    host,
    defineGame({
      ...game.definition,
      systems: [
        ...game.definition.systems!,
        (ctx) => {
          const run = action;
          action = undefined;
          run?.(ctx);
        },
      ],
    }),
  );
  guest.init(
    createGameConfig({ seed: 7n, options: JSON.stringify({ net: { role, maxPlayers: 1 } }) }),
  );
  setActiveRuntime(guest.state);
  const rows = new Float32Array(256 * 15);
  const input = createInputState();
  const costs = new Costs();
  let frame = 0;
  function tick(players?: readonly PlayerInput[]) {
    setActiveRuntime(guest.state);
    const frameInput = createFrameInput({
      frame: frame++,
      input,
      players,
      bodies: rows,
      vehicles: vehicleBridge(world).read(),
    });
    const start = performance.now();
    const out = guest.tick(frameInput);
    const afterGuest = performance.now();
    applyOutput(adapter, out);
    world.step(1 / 60);
    world.readBodies(rows);
    costs.guest.push(afterGuest - start);
    costs.host.push(performance.now() - afterGuest);
    costs.record(out);
    setActiveRuntime(guest.state);
    return out;
  }
  return {
    ...game,
    game,
    guest,
    world,
    input,
    costs,
    tick,
    run(fn: NonNullable<typeof action>) {
      action = fn;
    },
    dispose() {
      guest.shutdown();
      world.dispose();
      setActiveRuntime(null);
    },
  };
}

// The test driver uses the SDK policy to author an input tape, outside the game.
// It submits ordinary player input through bindVehicleInput; never drives the body.
export function scriptDriver(
  car: ActorHandle,
  input: ReturnType<typeof createInputState>,
  speed = 10,
  path: SplinePath = splineOf(actors.named('track')!, 'line'),
  readSpeed: () => number = () => vehicleStateOf(car)?.speed ?? 0,
) {
  const target = { x: 0, y: 0, z: 0 },
    tangent = { x: 0, y: 0, z: 0 };
  const out = { throttle: 0, steer: 0, brake: 0, handbrake: 0 };
  const settings = { ...defaultDriveTuning, speed, acceptanceRadius: 1, stopAtTarget: false };
  return () => {
    const p = car.position,
      q = car.rotation;
    const speed = readSpeed();
    const d = path.closestDistance(p) + 5 + Math.abs(speed) * 0.45;
    path.pointAt(d, target);
    path.directionAt(d, tangent);
    computeDrive(
      {
        position: p,
        yaw: Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x)),
        speed,
      },
      target,
      tangent,
      settings,
      out,
    );
    input.control = { yaw: 0, pitch: 0, moveX: out.steer, moveY: out.throttle, spawn: 0 };
    if (out.brake > 0.1) press(input, 'Control');
    else release(input, 'Control');
    return out;
  };
}
