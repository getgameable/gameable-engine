import { expect, it } from 'vitest';
import { spawnActor } from '../../spawn';
import { defineActor } from '../../registry';
import { scene } from '../../components';
import type { ActorHandle } from '../../types';
import { TriggerCapsule } from './TriggerCapsule';
import { onTrigger } from './onTrigger';
import { runWorld } from './testHelpers';
it('TriggerCapsule uses instance dimensions and emits one named transition per crossing', () => {
  const actor = defineActor('TriggerCapsuleVisitor', {
    components: { root: scene() },
    overlaps: true,
  });
  let who!: ActorHandle;
  const events: string[] = [];
  const inside = [0, 3, 0];
  const outside = [0, 3.01, 0];
  const run = runWorld({
    init(ctx) {
      spawnActor(ctx, TriggerCapsule, {
        name: 'gate',
        position: { x: 0, y: 0, z: 0 },
        props: { radius: 1, halfHeight: 2 },
      });
      who = spawnActor(ctx, actor, { position: { x: inside[0], y: inside[1], z: inside[2] } });
      onTrigger(ctx, 'gate', {
        enter: () => events.push('enter'),
        exit: () => events.push('exit'),
      });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 1) who.setPosition(ctx, { x: outside[0], y: outside[1], z: outside[2] });
      },
    ],
  });
  expect(events).toEqual(['enter', 'exit']);
  expect(run.host.log_).toEqual([]);
});
it('TriggerCapsule ignores ordinary markers without overlap opt-in and supports unsubscribe', () => {
  let hits = 0;
  const run = runWorld({
    init(ctx) {
      spawnActor(ctx, TriggerCapsule, { name: 'gate', position: { x: 0, y: 0, z: 0 } });
      const off = onTrigger(ctx, 'gate', { enter: () => hits++ });
      off();
      spawnActor(ctx, TriggerCapsule, { position: { x: 0, y: 0, z: 0 } });
    },
  });
  expect(hits).toBe(0);
  expect(run.host.log_).toEqual([]);
});
