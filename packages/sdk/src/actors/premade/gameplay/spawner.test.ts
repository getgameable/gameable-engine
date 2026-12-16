import { expect, it } from 'vitest';
import { TargetPoint } from '../world/TargetPoint';
import { Spawner, spawnerWaves } from './spawner';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { actors } from '../../query';
import { scene } from '../../components';
import { boot, origin } from './testUtils';
import type { ActorHandle } from '../../types';

it('uses waves, sets owner, observes destruction, enforces maxAlive and finishes', () => {
  let spawner!: ActorHandle;
  let spawned = 0;
  let done = false;
  const enemy = defineActor('WaveEnemy', {
    components: { root: scene() },
    construct(self) {
      expect(self.owner?.class.name).toBe('Spawner');
      spawned++;
    },
  });
  const env = boot({
    init(ctx) {
      spawner = spawnActor(ctx, Spawner, {
        position: origin,
        props: { actorClass: enemy.name, waves: [{ count: 3, every: 0 }], maxAlive: 1 },
      });
    },
    systems: [
      (ctx) => {
        const all = actors.ofClass(enemy);
        if (ctx.frame % 2 === 1 && all[0]) destroyActor(ctx, all[0]);
        expect(spawnerWaves(spawner).alive()).toBeLessThanOrEqual(1);
        done = spawnerWaves(spawner).finished();
      },
    ],
  });
  env.run(8);
  expect(spawned).toBe(3);
  expect(done).toBe(true);
});
it('supports manual start and TargetPoint tag selection', () => {
  const enemy = defineActor('PointEnemy', { components: { root: scene() } });
  let point = 0;
  const env = boot({
    init(ctx) {
      spawnActor(ctx, TargetPoint, { position: { x: 9, y: 0, z: 0 }, props: { tag: 'wave' } });
      const spawner = spawnActor(ctx, Spawner, {
        position: origin,
        props: { actorClass: enemy.name, points: 'wave', autoStart: false },
      });
      spawnerWaves(spawner).start(ctx);
    },
    systems: [
      () => {
        point = actors.ofClass(enemy)[0]?.position.x ?? 0;
      },
    ],
  });
  env.run(2);
  expect(point).toBe(9);
});
