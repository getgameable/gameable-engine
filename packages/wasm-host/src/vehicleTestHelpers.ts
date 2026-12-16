import { CommandBuffer } from '@gameable/sdk';
import { settings, initialVehicleState } from './vehicleTestGame';
import { expect } from 'vitest';
import { createHeadlessEngine } from '@gameable/core/headless';
import { physics as physicsModule } from '@gameable/physics-jolt';
import { createFrameInput, createGameConfig } from '@gameable/test-harness';
import { ServerAdapter } from './server/ServerAdapter';
import { vehicleBridge } from './adapter/VehicleBridge';
import { applyOutput } from './apply';
import type { Sandbox } from './sandbox';

/**
 *
 */
export async function vehicleFixture() {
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

/**
 * Every post-step row, including grip history, must agree across the actual ABI.
 *
 * @param sandbox
 */
export async function driveVehicle(
  sandbox: Sandbox,
): Promise<{ rows: number[][]; hud: (string | undefined)[] }> {
  const { engine, world, adapter } = await vehicleFixture();
  const rows: number[][] = [],
    hud: (string | undefined)[] = [];
  const bodies = new Float32Array(150);
  try {
    sandbox.init(createGameConfig());
    for (let frame = 0; frame < 180; frame++) {
      const out = sandbox.tick(
        createFrameInput({ frame, vehicles: vehicleBridge(world).read(), bodies }),
      );
      expect(sandbox.dead, `frame ${String(frame)}: ${String(sandbox.error?.message)}`).toBe(false);
      hud.push(out.hud);
      applyOutput(adapter, out);
      world.step(1 / 60);
      world.readBodies(bodies);
      rows.push(Array.from(vehicleBridge(world).read()));
    }
    return { rows, hud };
  } finally {
    sandbox.shutdown();
    await engine.dispose();
  }
}

/** Native host reference uses the same chassis, f32 tuning and scripted intent. */
export async function driveNativeVehicle(): Promise<number[][]> {
  const { engine, world } = await vehicleFixture();
  const f = Math.fround;
  world.addBody({
    id: 1,
    shape: 'box',
    dims: [f(0.9), f(0.4), f(1.8)],
    position: [0, f(0.8), 0],
    rotation: [0, 0, 0, 1],
    kind: 'dynamic',
    mass: 1200,
    layer: 1,
    mask: 0xffff,
    friction: f(0.5),
    restitution: 0,
    linearDamping: f(0.05),
    angularDamping: f(0.05),
  });
  const commands = new CommandBuffer();
  commands.addVehicle(1, settings, initialVehicleState());
  const add = commands.list[0];
  if (add.tag !== 'add-vehicle') throw new Error('Expected attachment');
  const car = world.createArcadeVehicle(1, add.val.settings, add.val.initialState);
  const controls = { throttle: 1, steer: 0, brake: 0, handbrake: 0 };
  const rows: number[][] = [];
  try {
    for (let frame = 0; frame < 180; frame++) {
      controls.steer = frame > 90 ? f(0.13) : 0;
      if (frame === 150)
        world.resetVehicle(car, { position: [0, f(0.8), 0], rotation: [0, 0, 0, 1] });
      if (frame === 170) world.removeVehicle(car);
      if (frame < 170)
        world.setVehicleInput(car, controls, frame > 100 && frame < 130 ? f(0.6) : 1);
      world.step(1 / 60);
      if (frame >= 170) {
        rows.push([1, 22]);
        continue;
      }
      const s = world.vehicleState(car);
      const row = [
        1,
        22,
        1,
        s.speed,
        s.supportBits,
        s.steer,
        Number(s.reversing),
        Number(s.braking),
      ];
      for (const w of s.wheels) row.push(w.compression, w.spin, w.slip, w.grip);
      rows.push(Array.from(new Float32Array(row)));
    }
    return rows;
  } finally {
    await engine.dispose();
  }
}
