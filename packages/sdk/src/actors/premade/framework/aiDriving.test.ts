import { expect, it, vi } from 'vitest';
import { scene } from '../../components';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { possess, unPossess } from '../../framework/possession';
import type { ActorHandle } from '../../types';
import { Transform as T, Velocity } from '../../../ecs';
import { runWorld } from '../world/testHelpers';
import { spline } from '../components/spline';
import { vehicleMovementOf } from '../components/vehicleMovement';
import { TargetPoint } from '../world/TargetPoint';
import { AIController, defineAIController, setFocus, moveStatus } from './AIController';
import { aiState } from './aiState';
import { driveTowards, stopDriving, followRacingLine, chaseVehicle } from './aiDriving';
import { WheeledVehicle } from './WheeledVehicle';
import { racingTarget } from './aiRacingLine';

const origin = { x: 0, y: 0.8, z: 0 };
const Plain = defineActor('DrivePlainTest', { components: { root: scene() } });
const Track = defineActor('DriveTrackTest', {
  components: {
    root: scene(),
    line: spline(
      [
        [0, 0, 0],
        [0, 0, 20],
        [20, 0, 20],
        [20, 0, 0],
      ],
      { closed: true, curve: 'linear' },
    ),
  },
});
function pair(ctx: Parameters<typeof spawnActor>[0], brain = AIController) {
  const pawn = spawnActor(ctx, WheeledVehicle, { position: origin });
  const ai = spawnActor(ctx, brain, { position: origin });
  possess(ctx, ai, pawn);
  return { pawn, ai };
}
it('collects before an earlier spawned pawn; focus and driving never write a transform', () => {
  let pawn: ActorHandle;
  let ai: ActorHandle;
  const result = runWorld(
    {
      init(ctx) {
        ({ pawn, ai } = pair(ctx));
        driveTowards(ctx, ai, { x: 10, y: 0, z: 30 });
        setFocus(ctx, ai, { x: -40, y: 0, z: 0 });
      },
      systems: [
        () => {
          expect(vehicleMovementOf(pawn)!.input.throttle).toBeGreaterThan(0);
          expect(vehicleMovementOf(pawn)!.input.steer).toBeLessThan(0);
          expect(T.qy[pawn.entity]).toBe(0);
          expect(pawn.position).toMatchObject(origin);
          expect(() => JSON.stringify(aiState(ai))).not.toThrow();
        },
      ],
    },
    4,
  );
  expect(
    result.commands.some((c) => c.tag === 'set-body-transform' || c.tag === 'set-body-velocity'),
  ).toBe(false);
  expect(
    result.commands.some((c) => c.tag === 'set-vehicle-input' && c.val.controls.throttle > 0),
  ).toBe(true);
});
it('fails clearly for missing/non-vehicle pawn, line, TargetPoint and target', () => {
  runWorld(
    {
      init(ctx) {
        const ai = spawnActor(ctx, AIController, { position: origin });
        expect(() => {
          driveTowards(ctx, ai, origin);
        }).toThrow('possessed vehicleMovement');
        possess(ctx, ai, spawnActor(ctx, Plain, { position: origin }));
        expect(() => {
          driveTowards(ctx, ai, origin);
        }).toThrow('possessed vehicleMovement');
        possess(ctx, ai, spawnActor(ctx, WheeledVehicle, { position: origin }));
        expect(() => {
          followRacingLine(ctx, ai, { actor: 'missing', component: 'line' });
        }).toThrow('Missing racing line');
        expect(() => {
          followRacingLine(ctx, ai, ['missing', 'missing2']);
        }).toThrow('Missing TargetPoint');
        const target = spawnActor(ctx, WheeledVehicle, { position: origin });
        destroyActor(ctx, target);
        expect(() => {
          driveTowards(ctx, ai, target);
        }).toThrow('Missing AI driving target');
        expect(() => {
          chaseVehicle(ctx, ai, target);
        }).toThrow('living vehicle');
        expect(() => {
          driveTowards(ctx, ai, origin, { speed: NaN });
        }).toThrow('setting');
      },
    },
    1,
  );
});
it('stops once on unpossess/replacement, neutralizing the old buffer without driving its replacement', () => {
  const complete =
    vi.fn<
      (
        _self: ActorHandle,
        result: 'success' | 'aborted',
        ctx: import('../../../defineGame').GameContext,
      ) => void
    >();
  const Brain = defineAIController('DriveReplacementTest', { onMoveCompleted: complete });
  runWorld(
    {
      init(ctx) {
        const { pawn, ai } = pair(ctx, Brain);
        driveTowards(ctx, ai, { x: 0, y: 0, z: 40 });
        const replacement = spawnActor(ctx, WheeledVehicle, { position: origin });
        possess(ctx, ai, replacement);
        expect(vehicleMovementOf(pawn)!.input).toMatchObject({
          throttle: 0,
          steer: 0,
          handbrake: 1,
        });
        expect(aiState(ai).drive).toBeNull();
        expect(complete).toHaveBeenCalledTimes(1);
        driveTowards(ctx, ai, { x: 0, y: 0, z: 40 });
        unPossess(ctx, ai);
        stopDriving(ctx, ai);
        expect(complete).toHaveBeenCalledTimes(2);
      },
    },
    3,
  );
});
it.each(['target', 'line'] as const)('aborts a destroyed %s once', (kind) => {
  const complete =
    vi.fn<
      (
        _self: ActorHandle,
        result: 'success' | 'aborted',
        ctx: import('../../../defineGame').GameContext,
      ) => void
    >();
  let ai: ActorHandle, source: ActorHandle;
  const Brain = defineAIController(`DriveLost${kind}`, { onMoveCompleted: complete });
  runWorld(
    {
      init(ctx) {
        ({ ai } = pair(ctx, Brain));
        source = spawnActor(ctx, Track, { position: { x: 0, y: 0, z: 20 }, name: 'lost-track' });
        if (kind === 'line') followRacingLine(ctx, ai, { actor: 'lost-track', component: 'line' });
        else driveTowards(ctx, ai, source);
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) destroyActor(ctx, source);
        },
      ],
    },
    4,
  );
  expect(complete.mock.calls.map((call) => call[1])).toEqual(['aborted']);
});
it('completes arrival once and bounds timed reverse/retry on a stationary blocked car', () => {
  const complete =
    vi.fn<
      (
        _self: ActorHandle,
        result: 'success' | 'aborted',
        ctx: import('../../../defineGame').GameContext,
      ) => void
    >();
  let ai: ActorHandle;
  let sawReverse = false;
  const Brain = defineAIController('DriveRecoveryTest', { onMoveCompleted: complete });
  runWorld(
    {
      init(ctx) {
        ({ ai } = pair(ctx, Brain));
        driveTowards(ctx, ai, origin);
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) {
            expect(complete).toHaveBeenCalledTimes(1);
            driveTowards(
              ctx,
              ai,
              { x: 0, y: 0, z: 40 },
              { tuning: { stuckSeconds: 0.05, reverseSeconds: 0.1 } },
            );
          }
          if (aiState(ai).drive?.reverse) sawReverse = true;
        },
      ],
    },
    120,
  );
  expect(sawReverse).toBe(true);
  expect(complete.mock.calls.map((call) => call[1])).toEqual(['success', 'aborted']);
  expect(moveStatus(ai!)).toBe('idle');
});
it('resolves ordered points and keeps hairpin acquisition within the previous segment window', () => {
  runWorld(
    {
      init(ctx) {
        const { ai } = pair(ctx);
        for (let i = 0; i < 40; i++)
          spawnActor(ctx, TargetPoint, {
            position: { x: i < 20 ? 0 : 1, y: 0, z: i < 20 ? i * 2 : (39 - i) * 2 },
            name: `p${String(i)}`,
          });
        followRacingLine(
          ctx,
          ai,
          Array.from({ length: 40 }, (_, i) => `p${String(i)}`),
        );
        const line = aiState(ai).drive!;
        if (line.kind !== 'line') throw new Error('line');
        const out = { x: 0, y: 0, z: 0 },
          direction = { ...out };
        racingTarget(line, { x: 0, y: 0, z: 4 }, 4, out, direction);
        expect(line.segment).toBeLessThan(4);
        racingTarget(line, { x: 1, y: 0, z: 4 }, 4, out, direction);
        expect(line.segment).toBeLessThan(10);
      },
    },
    1,
  );
});
it('previews sharp corners and applies independent rival offsets', () => {
  runWorld(
    {
      init(ctx) {
        const { ai } = pair(ctx);
        spawnActor(ctx, Track, { position: { x: 0, y: 0, z: 0 }, name: 'corner-track' });
        followRacingLine(
          ctx,
          ai,
          { actor: 'corner-track', component: 'line' },
          { lateralOffset: 2 },
        );
        const line = aiState(ai).drive!;
        if (line.kind !== 'line') throw new Error('line');
        const out = { x: 0, y: 0, z: 0 },
          direction = { ...out };
        const curvature = racingTarget(line, { x: 0, y: 0, z: 12 }, 5, out, direction);
        expect(out.x).toBeCloseTo(2);
        expect(curvature).toBeGreaterThan(0.1);
      },
    },
    1,
  );
});
it('predicts chase lead with a cap, matches speed and respects the ram cooldown without touching the target', () => {
  let ai: ActorHandle, target: ActorHandle;
  let first = 0;
  runWorld(
    {
      init(ctx) {
        ({ ai } = pair(ctx));
        target = spawnActor(ctx, WheeledVehicle, { position: { x: 0, y: 0.8, z: 4 } });
        Velocity.x[target.entity] = 50;
        chaseVehicle(ctx, ai, target, { leadTime: 10, maxLead: 2, ramDistance: 5, ramCooldown: 2 });
      },
      systems: [
        (ctx) => {
          const request = aiState(ai).drive!;
          if (request.kind !== 'chase') throw new Error('chase');
          if (ctx.frame === 0) {
            first = request.cooldown;
            expect(request.ram).toBe(0.5);
          }
          if (ctx.frame === 45) {
            expect(request.ram).toBe(0);
            expect(request.cooldown).toBeLessThan(first);
          }
          expect(target.position.z).toBe(4);
          expect(Velocity.x[target.entity]).toBe(50);
        },
      ],
    },
    60,
  );
});
