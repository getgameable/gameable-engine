import { expect, it } from 'vitest';
import { spawnActor } from '../../spawn';
import { defineActor } from '../../registry';
import { scene } from '../../components';
import type { ActorHandle } from '../../types';
import { TriggerBox } from './TriggerBox';
import { onTrigger } from './onTrigger';
import { runWorld } from './testHelpers';
it('TriggerBox uses instance dimensions and emits one named transition per crossing', () => {
  const actor = defineActor('TriggerBoxVisitor', { components: { root: scene() }, overlaps: true });
  let who!: ActorHandle;
  const events: string[] = [];
  const inside = [2, 0, 0];
  const outside = [2.01, 0, 0];
  const run = runWorld({
    init(ctx) {
      spawnActor(ctx, TriggerBox, {
        name: 'gate',
        position: { x: 0, y: 0, z: 0 },
        props: { halfExtents: [2, 1, 1] },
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
it('TriggerBox ignores ordinary markers without overlap opt-in and supports unsubscribe', () => {
  let hits = 0;
  const run = runWorld({
    init(ctx) {
      spawnActor(ctx, TriggerBox, { name: 'gate', position: { x: 0, y: 0, z: 0 } });
      const off = onTrigger(ctx, 'gate', { enter: () => hits++ });
      off();
      spawnActor(ctx, TriggerBox, { position: { x: 0, y: 0, z: 0 } });
    },
  });
  expect(hits).toBe(0);
  expect(run.host.log_).toEqual([]);
});
it('TriggerBox tests the rotated shape rather than its world-axis bounds', () => {
  const visitor = defineActor('RotatedVisitor', { components: { root: scene() }, overlaps: true });
  let enters = 0;
  const run = runWorld({
    init(ctx) {
      spawnActor(ctx, TriggerBox, {
        name: 'rotated',
        yaw: 90,
        position: { x: 0, y: 0, z: 0 },
        props: { halfExtents: [3, 1, 0.5] },
      });
      spawnActor(ctx, visitor, { position: { x: 0, y: 0, z: 2 } });
      spawnActor(ctx, visitor, { position: { x: 2, y: 0, z: 0 } });
      onTrigger(ctx, 'rotated', { enter: () => enters++ });
    },
  });
  expect(enters).toBe(1);
  expect(run.host.log_).toEqual([]);
});
