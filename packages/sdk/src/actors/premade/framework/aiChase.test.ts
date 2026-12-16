import { afterEach, expect, it, vi } from 'vitest';
import type { ActorHandle } from '../../types';
import { actors } from '../../query';
import { spawnActor } from '../../spawn';
import { possess } from '../../framework/possession';
import { Velocity } from '../../../ecs';
import { createFrameInput } from '@gameable/test-harness';
import { setActiveRuntime } from '../../../state';
import { runWorld } from '../world/testHelpers';
import { AIController } from './AIController';
import { WheeledVehicle } from './WheeledVehicle';
import { chaseVehicle, driveTowards } from './aiDriving';
import { aiState } from './aiState';
import { bootFramework } from './testHelpers';
import * as policy from './drivingPolicy';

afterEach(() => {
  vi.restoreAllMocks();
  setActiveRuntime(null);
});
it('caps predicted lead by distance and matches speed while the ram cooldown is active', () => {
  const compute = policy.computeDrive;
  let calls = 0;
  vi.spyOn(policy, 'computeDrive').mockImplementation((state, target, tangent, settings, out) => {
    calls++;
    expect(target.x).toBeCloseTo(3);
    expect(target.z).toBe(20);
    expect(settings.speed).toBeCloseTo(2 + (20 - 5) * 0.6);
    compute(state, target, tangent, settings, out);
  });
  runWorld(
    {
      init(ctx) {
        const pawn = spawnActor(ctx, WheeledVehicle, { position: { x: 0, y: 0.8, z: 0 } });
        const ai = spawnActor(ctx, AIController, { position: pawn.position });
        const target = spawnActor(ctx, WheeledVehicle, { position: { x: 0, y: 0.8, z: 20 } });
        possess(ctx, ai, pawn);
        Velocity.x[target.entity] = 2;
        chaseVehicle(ctx, ai, target, { leadTime: 10, maxLead: 3, speed: 20 });
      },
    },
    3,
  );
  expect(calls).toBe(3);
});
it('preserves JSON-safe driving intent across actor snapshot restore and submits fresh controls', () => {
  let ai!: ActorHandle;
  const t = bootFramework({
    init(ctx) {
      const pawn = spawnActor(ctx, WheeledVehicle, {
        position: { x: 0, y: 0.8, z: 0 },
        name: 'saved-car',
      });
      ai = spawnActor(ctx, AIController, { position: pawn.position, name: 'saved-driver' });
      possess(ctx, ai, pawn);
      driveTowards(ctx, ai, { x: 8, y: 0, z: 40 }, { tuning: { steerGain: 7 } });
    },
  });
  try {
    t.guest.tick(createFrameInput());
    const saved = t.guest.snapshot();
    const expected = JSON.stringify(aiState(ai).drive);
    t.guest.restore(saved);
    setActiveRuntime(t.guest.state);
    ai = actors.named('saved-driver')!;
    expect(JSON.stringify(aiState(ai).drive)).toBe(expected);
    const output = t.guest.tick(createFrameInput({ frame: 1 }));
    expect(
      output.commands.some((c) => c.tag === 'set-vehicle-input' && c.val.controls.throttle > 0),
    ).toBe(true);
  } finally {
    t.guest.shutdown();
  }
});
