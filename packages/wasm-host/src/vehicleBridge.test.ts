import { describe, expect, it } from 'vitest';
import { createHeadlessEngine } from '@gameable/core/headless';
import { physics as physicsModule } from '@gameable/physics-jolt';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
import { createDirectSandbox } from './sandbox';
import { ServerAdapter } from './server/ServerAdapter';
import { vehicleBridge } from './adapter/VehicleBridge';
import { applyCommand, applyOutput } from './apply';
import game from './vehicleTestGame';
import { settings, initialVehicleState } from './vehicleTestGame';
import { CommandBuffer } from '@gameable/sdk';
import { driveVehicle, driveNativeVehicle } from './vehicleTestHelpers';
import { NullEngineAdapter } from './adapter/EngineAdapter';

async function fixture() {
  const engine = await createHeadlessEngine({ modules: [physicsModule()] });
  const world = engine.get('physics');
  world.addBody({
    id: 10000,
    shape: 'box',
    dims: [10000, 1, 10000],
    position: [0, -1, 0],
    rotation: [0, 0, 0, 1],
    mass: 0,
    kind: 'static',
    layer: 2,
    mask: 0xffff,
    friction: 0.8,
    restitution: 0,
  });
  return { engine, world, adapter: new ServerAdapter(world) };
}

describe('vehicle bridge', () => {
  it('dispatches create/input/reset/remove to the recording adapter', () => {
    const commands = new CommandBuffer();
    commands.addVehicle(1, settings, initialVehicleState());
    commands.setVehicleInput(1, { throttle: 1, steer: 0, brake: 0, handbrake: 0 }, 1);
    commands.resetVehicle(1, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 0, w: 1 });
    commands.removeVehicle(1);
    const adapter = NullEngineAdapter();
    for (const c of commands.list) {
      applyCommand(adapter, c);
    }
    expect(adapter.calls.map((c) => c.method)).toEqual([
      'addVehicle',
      'setVehicleInput',
      'resetVehicle',
      'removeVehicle',
    ]);
  });

  it('creates, drives, resets and disposes through the SDK and server adapter', async () => {
    const { engine, world, adapter } = await fixture();
    const sandbox = createDirectSandbox({ mode: 'direct', game, host: createMockHost() });
    const rows = new Float32Array(150);
    sandbox.init(createGameConfig());
    let maxSpeed = 0;
    try {
      for (let frame = 0; frame < 180; frame++) {
        const out = sandbox.tick(
          createFrameInput({ frame, vehicles: vehicleBridge(world).read(), bodies: rows }),
        );
        applyOutput(adapter, out);
        world.step(1 / 60);
        world.readBodies(rows);
        const readback = vehicleBridge(world).read();
        if (frame < 170) maxSpeed = Math.max(maxSpeed, readback[3]);
        if (frame === 150) expect(Math.abs(readback[3])).toBeLessThan(0.2);
        if (frame === 170) expect(readback.length).toBe(2);
      }
      expect(sandbox.dead).toBe(false);
      expect(maxSpeed).toBeGreaterThan(5);
    } finally {
      sandbox.shutdown();
      await engine.dispose();
    }
  });

  it('removeBody alone releases the car and permits reusing its id', async () => {
    const { engine, world, adapter } = await fixture();
    const sandbox = createDirectSandbox({ mode: 'direct', game, host: createMockHost() });
    sandbox.init(createGameConfig());
    try {
      const out = sandbox.tick(createFrameInput());
      applyOutput(adapter, out);
      const add = out.commands.find((c) => c.tag === 'add-body')!;
      const attach = out.commands.find((c) => c.tag === 'add-vehicle')!;
      expect(vehicleBridge(world).read().length).toBe(24);
      adapter.removeBody(1);
      expect(vehicleBridge(world).read().length).toBe(2);
      applyCommand(adapter, add);
      applyCommand(adapter, attach);
      applyCommand(adapter, attach);
      expect(vehicleBridge(world).read().length).toBe(24);
      adapter.removeVehicle(1);
      adapter.removeVehicle(1);
      expect(vehicleBridge(world).read().length).toBe(2);
    } finally {
      sandbox.shutdown();
      await engine.dispose();
    }
  });

  it('restores saved integrator history on the first tick, including after a host restart', async () => {
    const first = await fixture();
    const sandbox = createDirectSandbox({ mode: 'direct', game, host: createMockHost() });
    sandbox.init(createGameConfig());
    let addBody: ReturnType<CommandBuffer['list']['slice']>[number] | undefined;
    try {
      for (let frame = 0; frame < 120; frame++) {
        const out = sandbox.tick(
          createFrameInput({ frame, vehicles: vehicleBridge(first.world).read() }),
        );
        addBody ??= out.commands.find((c) => c.tag === 'add-body');
        applyOutput(first.adapter, out);
        first.world.step(1 / 60);
      }
      // Ingest the just-completed step before taking the snapshot.
      sandbox.tick(createFrameInput({ frame: 120, vehicles: vehicleBridge(first.world).read() }));
      const saved = sandbox.snapshot(),
        expected = vehicleBridge(first.world).read().slice();
      sandbox.restore(saved);
      const rebound = sandbox.tick(createFrameInput({ frame: 121 }));
      applyOutput(first.adapter, rebound);
      expect(vehicleBridge(first.world).read()).toEqual(expected);
      expect(rebound.commands.map((c) => c.tag).slice(0, 2)).toEqual([
        'remove-vehicle',
        'add-vehicle',
      ]);
      const second = await fixture();
      try {
        applyCommand(second.adapter, addBody!);
        sandbox.restore(saved);
        applyOutput(second.adapter, sandbox.tick(createFrameInput({ frame: 121 })));
        expect(vehicleBridge(second.world).read()).toEqual(expected);
      } finally {
        await second.engine.dispose();
      }
    } finally {
      sandbox.shutdown();
      await first.engine.dispose();
    }
  });
});

it('direct guest bridge matches native host API state on a short drive', async () => {
  const result = await driveVehicle(
    createDirectSandbox({ mode: 'direct', game, host: createMockHost() }),
  );
  expect(result.rows).toEqual(await driveNativeVehicle());
});
