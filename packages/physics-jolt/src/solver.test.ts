import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { loadJolt, type JoltInstance, type JoltModule } from './jolt.js';
import { createPhysicsWorld, type PhysicsWorld, type PhysicsWorldOptions } from './world.js';
let jolt: JoltModule;
let world: PhysicsWorld;
beforeAll(async () => {
  jolt = await loadJolt();
});
afterEach(() => {
  world.dispose();
  vi.restoreAllMocks();
});
it.each<[PhysicsWorldOptions['solver'], number, number]>([
  [undefined, 10, 2],
  [{ velocitySteps: 4, positionSteps: 1 }, 4, 1],
  [{ velocitySteps: 0, positionSteps: 99 }, 1, 16],
  [{ velocitySteps: 99, positionSteps: 0 }, 32, 1],
  [{ velocitySteps: 4.6 }, 5, 2],
  [{ positionSteps: 3.4 }, 10, 3],
])('applies solver settings once: %j', (solver, velocity, position) => {
  let system: JoltInstance<'PhysicsSystem'> | undefined;
  const original = jolt.JoltInterface.prototype.GetPhysicsSystem;
  vi.spyOn(jolt.JoltInterface.prototype, 'GetPhysicsSystem').mockImplementation(function (
    this: JoltInstance<'JoltInterface'>,
  ) {
    system = original.call(this);
    return system;
  });
  const setter = vi.spyOn(jolt.PhysicsSystem.prototype, 'SetPhysicsSettings');
  world = createPhysicsWorld(jolt, { maxBodies: 256, solver });
  expect(system!.GetPhysicsSettings().mNumVelocitySteps).toBe(velocity);
  expect(system!.GetPhysicsSettings().mNumPositionSteps).toBe(position);
  for (let i = 0; i < 200; i += 1)
    world.addBody({
      id: i + 1,
      shape: 'box',
      dims: [0.5, 0.5, 0.5],
      position: [i % 10, Math.floor(i / 10), 0],
      rotation: [0, 0, 0, 1],
      mass: 1,
      kind: 'dynamic',
      layer: 1,
      mask: 1,
      friction: 0.5,
      restitution: 0,
      flags: { noSleep: true },
    });
  // Assert the deterministic setting, not wall-clock ordering on shared CI workers.
  for (let i = 0; i < 120; i += 1) world.step(1 / 60);
  expect(setter).toHaveBeenCalledTimes(solver === undefined ? 0 : 1);
});
