import { describe, expect, it } from 'vitest';
import { createHeadlessEngine } from '@gameable/core/headless';
import { physics as physicsModule } from '@gameable/physics-jolt';
import { defineGame, physics, prefab } from '@gameable/sdk';
import {
  createInputState,
  hashFrameOutput,
  hashTransforms,
  press,
  stableJson,
} from '@gameable/test-harness';

import { createGameSlot } from '../adapter/GameSlot';
import { createDirectSandbox, type Sandbox } from '../sandbox';
import { createServerAdapter } from './createServerAdapter';
import { createServerHost } from './ServerHost';
import { createServerLoop } from './ServerLoop';
import type { InputSource } from './types';

/**
 * Build fresh game state and prefabs for each replay, rather than sharing guest closure state.
 *
 * @returns The SDK game, query state and joint handles for assertions.
 */
function puzzle() {
  const Door = prefab({
    name: 'door',
    body: { shape: 'box', dims: [0.6, 1, 0.08], kind: 'dynamic', mass: 15 },
  });
  const Gate = prefab({
    name: 'gate',
    body: { shape: 'box', dims: [0.5, 0.5, 0.1], kind: 'dynamic', mass: 25 },
  });
  const Base = prefab({
    name: 'base',
    body: { shape: 'box', dims: [0.2, 0.2, 0.2], kind: 'fixed' },
  });
  const Weight = prefab({
    name: 'weight',
    body: { shape: 'sphere', dims: [0.3], kind: 'dynamic', mass: 10 },
  });
  const state = { angle: 0 as number | null, travel: 0 as number | null, hit: 0, overlaps: 0 };
  const shape = { kind: 'sphere', halfExtents: { x: 0.2, y: 0.2, z: 0.2 } } as const;
  const origin = { x: 5, y: 2, z: -4 };
  const forward = { x: 0, y: 0, z: 1 };
  const rotation = { x: 0, y: 0, z: 0, w: 1 };
  const plate = { x: 5, y: 2, z: 0 };
  const half = { x: 4, y: 0.6, z: 1 };
  const motor = { mode: 'velocity', target: 60, maxForce: 1000 } as const;
  const reverseMotor = { ...motor, target: -60 };
  const gateMotor = { mode: 'position', target: 2, maxForce: 5000 } as const;
  let doorJoint = 0;
  let gateJoint = 0;
  let weightJoint = 0;
  let weight = 0;
  const game = defineGame({
    world: { gravity: -9.81 },
    init(ctx) {
      const door = ctx.spawn(Door, { x: 0.6, y: 2, z: 0 });
      doorJoint = physics.hinge(door, 0, {
        anchor: { x: 0, y: 2, z: 0 },
        axis: { x: 0, y: 1, z: 0 },
        minDeg: -60,
        maxDeg: 60,
      });
      physics.setMotor(doorJoint, motor);
      // The two connected bodies are separated: joints do not disable collisions.
      const base = ctx.spawn(Base, { x: 5, y: 4, z: 0 });
      const gate = ctx.spawn(Gate, { x: 5, y: 2, z: 0 });
      gateJoint = physics.slider(gate, base, {
        anchor: { x: 5, y: 2, z: 0 },
        axis: { x: 1, y: 0, z: 0 },
        min: 0,
        max: 2,
      });
      weight = ctx.spawn(Weight, { x: 10, y: 2, z: 0 });
      weightJoint = physics.distance(weight, 0, {
        anchor: { x: 10, y: 2, z: 0 },
        anchorB: { x: 10, y: 5, z: 0 },
      });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 30) physics.applyImpulse(weight, 30, 0, 0);
        if (ctx.frame === 60) physics.setMotor(gateJoint, gateMotor);
        if (ctx.input.pressed('F')) physics.setMotor(doorJoint, reverseMotor);
        if (ctx.frame === 200) physics.removeJoint(doorJoint);
        if (ctx.frame === 250) ctx.despawn(weight);
        const hit = physics.shapeCast(shape, origin, rotation, forward, 8);
        state.hit = hit?.entity ?? 0;
        state.overlaps = physics.overlapBox(plate, half, rotation).length;
        state.angle = physics.jointValue(doorJoint);
        state.travel = physics.jointValue(gateJoint);
      },
    ],
    snapshot: () => state,
  });
  return { game, state, joints: () => [doorJoint, gateJoint, weightJoint] };
}

/**
 * Run through the real server loop, adapter, query host and Jolt before pooled data is reused.
 *
 * @returns Per-frame body rows, body hashes, output hashes and query state.
 */
async function replay() {
  const fixture = puzzle();
  const input = createInputState();
  const slots = [0];
  let frame = 0;
  const inputs: InputSource = {
    players: () => slots,
    snapshotFor: () => {
      input.keys.down.fill(0);
      input.keys.pressed.fill(0);
      input.keys.released.fill(0);
      if (frame === 120) press(input, 'F');
      return input;
    },
  };
  const slot = createGameSlot();
  const engine = await createHeadlessEngine({
    manifest: { version: 1, assets: [] },
    modules: [physicsModule({ gravity: [0, -9.81, 0] }), slot.module],
  });
  const world = engine.modules.get('physics');
  const adapter = createServerAdapter(world);
  const host = createServerHost(world, engine.assets, adapter, { seed: 7 });
  const sandbox = createDirectSandbox({ mode: 'direct', game: fixture.game, host });
  const bodies: number[] = [];
  const outputs: number[] = [];
  const states: string[] = [];
  const rows: Float32Array[] = [];
  const values: (typeof fixture.state)[] = [];
  const joints: number[][] = [];
  const observed: Sandbox = {
    ...sandbox,
    tick(input) {
      expect(Number(input.frame)).toBe(frame);
      bodies.push(hashTransforms(input.bodies));
      rows.push(input.bodies.slice());
      const output = sandbox.tick(input);
      outputs.push(hashFrameOutput(output));
      states.push(stableJson(fixture.state));
      values.push({ ...fixture.state });
      frame += 1;
      return output;
    },
  };
  try {
    await slot.attach(createServerLoop(engine, observed, adapter, inputs, { seed: 7 }), engine.ctx);
    engine.step(0);
    for (let step = 1; step <= 400; step += 1) {
      engine.step((step + 0.01) * (1000 / 60));
      joints.push(world.jointIds().slice());
    }
    expect(sandbox.error).toBeNull();
    expect(sandbox.dead).toBe(false);
    expect(frame).toBe(400);
    const [door, gate, weight] = fixture.joints();
    expect(joints[199]).toEqual([door, gate, weight]);
    expect(joints[200]).toEqual([gate, weight]);
    expect(joints[250]).toEqual([gate]);
    expect(world.jointValue(door)).toBeNull();
    expect(world.jointValue(weight)).toBeNull();
    expect(adapter.world.entities.size).toBe(3);
    expect(Math.max(...values.slice(0, 200).map((v) => v.angle ?? 0))).toBeGreaterThan(55);
    expect(Math.min(...values.slice(120, 200).map((v) => v.angle ?? 0))).toBeLessThan(-5);
    expect(values[199].travel).toBeGreaterThan(0.5);
    expect(values[201].angle).toBeNull();
    expect(values.some((v) => v.hit !== 0)).toBe(true);
    expect(values.some((v) => v.overlaps > 0)).toBe(true);
    // Weight's body is id 4; prove the scripted impulse produced swing, not just a command.
    expect(rows[60][rows[60].findIndex((v, i) => i % 15 === 0 && v === 4) + 1]).toBeGreaterThan(
      10.1,
    );
    return { bodies, outputs, states, rows };
  } finally {
    await engine.dispose();
  }
}

describe('server joint replay with real Jolt', () => {
  it('repeats all 400 body and output hashes from a fresh SDK guest and world', async () => {
    const first = await replay();
    const second = await replay();
    for (let frame = 0; frame < 400; frame += 1) {
      // Retain body rows to make any last-bit failure identify its frame, body id and lane.
      expect(second.rows[frame], `body rows at frame ${String(frame)}`).toEqual(first.rows[frame]);
      expect(second.bodies[frame], `body hash at frame ${String(frame)}`).toBe(first.bodies[frame]);
      expect(second.outputs[frame], `output hash at frame ${String(frame)}`).toBe(
        first.outputs[frame],
      );
      expect(second.states[frame], `query state at frame ${String(frame)}`).toBe(
        first.states[frame],
      );
    }
  }, 60_000);
});
