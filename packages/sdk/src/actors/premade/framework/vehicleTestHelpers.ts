import { createPhysicsWorld, loadJolt, type PhysicsWorld } from '@gameable/physics-jolt';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  createMockHost,
} from '@gameable/test-harness';
import { createGuest } from '../../../runtime';
import { defineGame, type GameSpec } from '../../../defineGame';
import type { FrameOutput, PlayerInput, HostApi } from '../../../types';
import { setActiveRuntime } from '../../../state';

/**
 * Real Jolt behind the production command adapter and vehicle readback.
 *
 * @param spec Test game.
 * @param role Solo or authority.
 * @param realQueries Use production host raycasts into the real physics world.
 * @returns Real host/guest fixture and disposal helper.
 * @example const t = await vehicleTestGame({});
 */
export async function vehicleTestGame(
  spec: GameSpec,
  role: 'solo' | 'authority' = 'solo',
  realQueries = false,
) {
  const world = createPhysicsWorld(await loadJolt());
  // Keep the SDK's production dependency graph free of host dependencies.
  const adapterPath = '../../../../../wasm-host/src/server/ServerAdapter.ts';
  const applyPath = '../../../../../wasm-host/src/apply.ts';
  const bridgePath = '../../../../../wasm-host/src/adapter/VehicleBridge.ts';
  const { ServerAdapter } = (await import(/* @vite-ignore */ adapterPath)) as {
    ServerAdapter: new (world: PhysicsWorld) => unknown;
  };
  const { applyOutput } = (await import(/* @vite-ignore */ applyPath)) as {
    applyOutput: (adapter: unknown, out: FrameOutput) => void;
  };
  const { vehicleBridge } = (await import(/* @vite-ignore */ bridgePath)) as {
    vehicleBridge: (world: PhysicsWorld) => { read(): Float32Array };
  };
  const adapter = new ServerAdapter(world);
  world.addBody({
    id: 10000,
    shape: 'box',
    dims: [1000, 1, 1000],
    position: [0, -1, 0],
    rotation: [0, 0, 0, 1],
    kind: 'static',
    mass: 0,
    layer: 2,
    mask: 0xffff,
    friction: 0.8,
    restitution: 0,
  });
  let action: ((ctx: import('../../../defineGame').GameContext) => void) | undefined;
  const systems = [
    ...(spec.systems ?? []),
    (ctx: import('../../../defineGame').GameContext) => {
      const run = action;
      action = undefined;
      run?.(ctx);
    },
  ];
  const host = createMockHost();
  if (realQueries) {
    const hostPath = '../../../../../wasm-host/src/server/ServerHost.ts';
    const assetsPath = '../../../../../assets/src/index.ts';
    const { createAssetRegistry, parseManifest } = (await import(
      /* @vite-ignore */ assetsPath
    )) as Pick<typeof import('@gameable/assets'), 'createAssetRegistry' | 'parseManifest'>;
    const { ServerHost } = (await import(/* @vite-ignore */ hostPath)) as {
      ServerHost: new (
        world: PhysicsWorld,
        assets: import('@gameable/assets').AssetRegistry,
        adapter: unknown,
      ) => HostApi;
    };
    const queries = new ServerHost(
      world,
      createAssetRegistry({
        manifest: parseManifest({ version: 1, assets: [] }),
        loaders: {},
      }),
      adapter,
    );
    host.raycast = queries.raycast.bind(queries);
  }
  const guest = createGuest(host, defineGame({ ...spec, systems, world: { maxEntities: 128 } }));
  guest.init(createGameConfig({ options: JSON.stringify({ net: { role, maxPlayers: 4 } }) }));
  const input = createInputState();
  const rows = new Float32Array(128 * 15);
  let frame = 0;
  /**
   *
   *
   *
   * @param players Optional room input seats.
   * @returns Commands applied this step.
   */
  function tick(players?: readonly PlayerInput[]) {
    const out = guest.tick(
      createFrameInput({
        frame: frame++,
        input,
        bodies: rows,
        vehicles: vehicleBridge(world).read(),
        players,
      }),
    );
    applyOutput(adapter, out);
    world.step(1 / 60);
    world.readBodies(rows);
    setActiveRuntime(guest.state);
    return out;
  }
  /**
   *
   */
  function dispose() {
    guest.shutdown();
    world.dispose();
    setActiveRuntime(null);
  }
  return {
    guest,
    world,
    input,
    tick,
    dispose,
    adapter,
    run(fn: NonNullable<typeof action>) {
      action = fn;
    },
  };
}
