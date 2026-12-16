import { createFrameInput } from '@gameable/test-harness';
import { prefab } from '../../../prefab';
import { expect, it, vi } from 'vitest';
import { loadLevel, type LevelFile } from '../../level';
import { createCircuitRace } from '../../../gameplay/circuit/circuitRace';
import { Transform, Velocity } from '../../../ecs';
import { respawnPointOf } from './respawn';
import { boot } from './testUtils';
import './checkpointVolume';

function level(id = 'track', x = 0): LevelFile {
  return {
    format: 1,
    actors: [0, 1].map((order) => ({
      class: 'CheckpointVolume',
      name: `${id}${String(order)}`,
      position: [x, 0, order * 10],
      scale: [3, 2, 1],
      props: { mode: 'lap', raceId: id, order, respawnOffset: [0, 1, -2] },
    })),
  };
}
function race(id = 'track') {
  return createCircuitRace({ id, laps: 2, maxRacers: 4, gates: [`${id}0`, `${id}1`] });
}

it('sweeps synthetic pawn movers through level gates; overlap alone never awards', () => {
  const r = race();
  let step = 0;
  const env = boot({
    init(ctx) {
      loadLevel(ctx, level());
      r.init(ctx);
      r.register(ctx, { racer: 1, seat: 0, entity: ctx.player });
    },
    systems: [
      (ctx) => {
        if (step === 1) expect(respawnPointOf(ctx.player)?.position.z).toBe(-2);
        Transform.z[ctx.player] = step === 0 ? 10 : step === 1 ? 5 : 15;
        step++;
        r.system(ctx);
      },
    ],
  });
  env.run(); // Starting inside gate one triggers overlap but has no crossing history.
  expect(r.progress(1)?.lastGate).toBe(0);
  env.run(); // Reverse crossing cannot award.
  expect(r.progress(1)?.lastGate).toBe(0);
  env.run(); // Entire volume crossed in one frame.
  expect(r.progress(1)?.lastGate).toBe(1);
});

it('respawns pawns from accepted gates and at lap wrap, preserving progress and resetting view/velocity', () => {
  const reset = vi.fn();
  let step = 0,
    yaw = 0;
  const r = createCircuitRace({
    id: 'track',
    laps: 2,
    maxRacers: 2,
    gates: ['track0', 'track1'],
    onRespawn: reset,
  });
  const env = boot({
    player: { prefab: prefab({ body: { kind: 'character', shape: 'capsule' } }) },
    init(ctx) {
      const l = level();
      l.actors[1].yaw = 90;
      loadLevel(ctx, l);
      r.init(ctx);
      r.register(ctx, { racer: 1, seat: 0, entity: ctx.player });
    },
    systems: [
      (ctx) => {
        r.crossGate(ctx, 1, step++ === 0 ? 1 : 0, 0.5);
        Velocity.x[ctx.player] = 8;
        ctx.camera.look.pitch = 1;
        expect(r.respawn(ctx, 1)).toBe(true);
        expect(Velocity.x[ctx.player]).toBe(0);
        expect(ctx.camera.look.pitch).toBe(0);
        yaw = ctx.camera.look.yaw;
        r.system(ctx); // Teleport does not award another gate.
      },
    ],
  });
  const output = env.guest.tick(createFrameInput());
  expect(output.commands.find((c) => c.tag === 'set-body-velocity')?.val).toMatchObject({
    linear: { x: 0, y: 0, z: 0 },
    angular: { x: 0, y: 0, z: 0 },
  });
  expect(output.commands.find((c) => c.tag === 'set-body-transform')?.val).toMatchObject({
    position: { x: -2, y: 1, z: 10 },
    teleport: true,
  });
  expect(Transform.x[env.ctx.player]).toBeCloseTo(-2);
  expect(Transform.y[env.ctx.player]).toBe(1);
  expect(Transform.z[env.ctx.player]).toBeCloseTo(10);
  expect(yaw).toBeCloseTo(Math.PI / 2);
  expect(r.progress(1)?.nextGate).toBe(0);
  env.run();
  expect(Transform.z[env.ctx.player]).toBe(-2);
  expect(r.progress(1)?.completedLaps).toBe(1);
  expect(r.progress(1)?.nextGate).toBe(1);
  expect(reset).toHaveBeenCalledTimes(2);
});

it('keeps two raceIds independent in one world', () => {
  const a = race('a'),
    b = race('b');
  const env = boot({
    init(ctx) {
      loadLevel(ctx, { format: 1, actors: [...level('a').actors, ...level('b', 20).actors] });
      a.init(ctx);
      b.init(ctx);
      a.register(ctx, { racer: 1, seat: 0, entity: ctx.player });
      b.register(ctx, { racer: 1, seat: null, entity: 100 });
    },
    systems: [
      (ctx) => {
        Transform.x[ctx.player] = 0;
        Transform.z[ctx.player] = ctx.frame ? 20 : 5;
        Transform.x[100] = 20;
        Transform.z[100] = 5;
        a.system(ctx);
        b.system(ctx);
      },
    ],
  });
  env.run(2);
  expect(a.progress(1)?.lastGate).toBe(1);
  expect(b.progress(1)?.lastGate).toBe(0);
});

it('updates the existing world store only on accepted gates, including lap wrap', () => {
  const r = race();
  boot({
    init(ctx) {
      loadLevel(ctx, level());
      r.init(ctx);
      r.register(ctx, { racer: 1, seat: 0, entity: ctx.player });
      const point = respawnPointOf(ctx.player);
      expect(r.crossGate(ctx, 1, 0, 0.5)).toBe(false);
      expect(point?.position.z).toBe(-2);
      r.crossGate(ctx, 1, 1, 0.5);
      expect(respawnPointOf(ctx.player)).toBe(point);
      expect(point?.position.z).toBe(8);
      r.crossGate(ctx, 1, 0, 0.5);
      expect(point?.position.z).toBe(-2);
    },
  });
});

it('allows reverse swept gates only when forwardOnly is false', () => {
  const r = race();
  const env = boot({
    init(ctx) {
      const l = level();
      l.actors[1].props!.forwardOnly = false;
      loadLevel(ctx, l);
      r.init(ctx);
      r.register(ctx, { racer: 1, seat: 0, entity: ctx.player });
    },
    systems: [
      (ctx) => {
        Transform.z[ctx.player] = ctx.frame ? 5 : 15;
        r.system(ctx);
      },
    ],
  });
  env.run(2);
  expect(r.progress(1)?.lastGate).toBe(1);
});
