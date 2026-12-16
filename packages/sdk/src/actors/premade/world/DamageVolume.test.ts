import { expect, it } from 'vitest';
import { prefab } from '../../../prefab';
import { Transform as T, Health } from '../../../ecs';
import { scene } from '../../components';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import type { ActorHandle } from '../../types';
import { DamageVolume } from './DamageVolume';
import { runWorld } from './testHelpers';
it('damages players and actors immediately, then each interval, with attribution', () => {
  const hits: string[] = [];
  const victim = defineActor('PainVictim', {
    components: { root: scene() },
    overlaps: true,
    health: 100,
    onDamage(_a, amount, info) {
      hits.push(`${String(amount)}:${info.type ?? ''}:${info.causer?.class.name ?? ''}`);
    },
  });
  let a!: ActorHandle;
  const run = runWorld({
    player: { prefab: prefab({ health: 100 }) },
    init(ctx) {
      spawnActor(ctx, DamageVolume, {
        position: { x: 0, y: 0, z: 0 },
        props: { damagePerSecond: 60, interval: 2 / 60, type: 'fire' },
      });
      a = spawnActor(ctx, victim, { position: { x: 0, y: 0, z: 0 } });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 3) {
          expect(Health.current[a.entity]).toBe(96);
          expect(Health.current[ctx.player]).toBe(96);
        }
      },
    ],
  });
  expect(hits).toEqual(['2:fire:DamageVolume', '2:fire:DamageVolume']);
  expect(run.host.log_).toEqual([]);
});
it('disabled volumes do no damage and start with an immediate hit when enabled', () => {
  let volume!: ActorHandle<NonNullable<typeof DamageVolume.spec.props>>;
  const run = runWorld({
    player: { prefab: prefab({ health: 100 }) },
    init(ctx) {
      volume = spawnActor(ctx, DamageVolume, {
        position: { x: 0, y: 0, z: 0 },
        props: { enabled: false },
      });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) {
          expect(Health.current[ctx.player]).toBe(100);
          volume.props.enabled = true;
        }
        if (ctx.frame === 1) expect(Health.current[ctx.player]).toBe(90);
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});
it('stops damage on exit and hits immediately on re-entry', () => {
  const run = runWorld({
    player: { prefab: prefab({ health: 100 }) },
    init(ctx) {
      spawnActor(ctx, DamageVolume, {
        position: { x: 0, y: 0, z: 0 },
        props: { damagePerSecond: 60, interval: 1 / 60 },
      });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) {
          expect(Health.current[ctx.player]).toBe(99);
          T.x[ctx.player] = 10;
        }
        if (ctx.frame === 1) {
          expect(Health.current[ctx.player]).toBe(99);
          T.x[ctx.player] = 0;
        }
        if (ctx.frame === 2) expect(Health.current[ctx.player]).toBe(98);
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});
