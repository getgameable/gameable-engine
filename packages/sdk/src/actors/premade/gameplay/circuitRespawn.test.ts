import { expect, it } from 'vitest';
import { createCircuitRace } from '../../../gameplay/circuit/circuitRace';
import { Transform } from '../../../ecs';
import { prefab } from '../../../prefab';
import { boot } from './testUtils';

function makeRace(id: string, radius = 0.5) {
  return createCircuitRace({
    id,
    laps: 2,
    maxRacers: 12,
    racerRadius: radius,
    gates: [0, 10].map((z) => ({
      position: [0, 0, z],
      yaw: 0,
      halfExtents: [3, 3, 1],
      respawnOffset: [0, 0, -2],
    })),
  });
}
it('avoids an AI racer from a different circuit using bounded fallback slots', () => {
  const a = makeRace('a'),
    b = makeRace('b');
  const env = boot({
    init(ctx) {
      a.init(ctx);
      b.init(ctx);
      a.register(ctx, { racer: 1, seat: 0, entity: ctx.player });
      const entity = ctx.spawn(prefab({}), { x: 0, y: 0, z: -2 });
      b.register(ctx, { racer: 2, seat: null, entity });
      expect(a.respawn(ctx, 1)).toBe(true);
      expect(Transform.x[ctx.player]).toBeCloseTo(-1.1);
      expect(Transform.z[ctx.player]).toBeCloseTo(-3.1);
    },
  });
  expect(env.ctx.player).toBeGreaterThan(0);
});
it('holds progress and retries after all slots are occupied; reset itself awards no gate', () => {
  const r = makeRace('a');
  const blockers: number[] = [];
  const env = boot({
    init(ctx) {
      r.init(ctx);
      r.register(ctx, { racer: 1, seat: 0, entity: ctx.player });
      for (let slot = 0; slot < 9; slot++) {
        const x = slot === 0 ? 0 : (((slot - 1) % 3) - 1) * 1.1;
        const z = -2 + (slot === 0 ? 0 : (-1 - Math.floor((slot - 1) / 3)) * 1.1);
        const entity = ctx.spawn(prefab({}), { x, y: 0, z });
        blockers.push(entity);
        r.register(ctx, { racer: slot + 2, seat: null, entity });
      }
      expect(r.respawn(ctx, 1)).toBe(false);
      expect(r.crossGate(ctx, 1, 1, 0.5)).toBe(false);
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) for (const entity of blockers) Transform.x[entity] = 100;
        r.system(ctx);
      },
    ],
  });
  env.run(20);
  expect(Transform.z[env.ctx.player]).toBe(-2);
  expect(r.progress(1)?.lastGate).toBe(0);
  expect(r.progress(1)?.completedLaps).toBe(0);
});
