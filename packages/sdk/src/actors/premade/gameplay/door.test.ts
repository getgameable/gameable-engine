import { expect, it } from 'vitest';
import { press, simulate } from '@gameable/test-harness';
import { Door } from './door';
import { spawnActor } from '../../spawn';
import type { ActorHandle } from '../../types';
import type { DoorProps } from './door';
import { createInventory } from '../../../gameplay/inventory';
import { boot } from './testUtils';

it('shows Locked, consumes a key, slides its body, and automatically closes', () => {
  const bag = createInventory({ owners: 1, slots: 1, items: [{ id: 'key' }] });
  let door!: ActorHandle<DoorProps>;
  const positions: number[] = [];
  const env = boot(
    {
      init(ctx) {
        door = spawnActor(ctx, Door, {
          position: { x: 0, y: 0, z: -1 },
          props: {
            lockedBy: 'key',
            consumeKey: true,
            openOffset: [1, 0, 0],
            seconds: 1 / 60,
            autoCloseSeconds: 2 / 60,
          },
        });
      },
      systems: [
        (ctx) => {
          positions.push(door.position.x);
          if (ctx.frame === 0) bag.add(0, 'key');
        },
      ],
    },
    { inventory: bag },
  );
  const result = simulate(env.guest, {
    frames: 5,
    script(frame, input) {
      if (frame === 0 || frame === 1) press(input, 'E');
    },
  });
  expect(result.hud[0].json).toContain('Locked');
  expect(bag.count(0, 'key')).toBe(0);
  expect(positions.some((x) => x === 1)).toBe(true);
  expect(door.position.x).toBe(0);
  expect(door.props.lockedBy).toBe('');
  expect(result.commandTags.flat()).toContain('set-body-transform');
});
it('starts open, rotates, and permits zero-duration doors', () => {
  let door!: ActorHandle<DoorProps>;
  const env = boot({
    init(ctx) {
      door = spawnActor(ctx, Door, {
        position: { x: 0, y: 0, z: -1 },
        props: { startOpen: true, openYaw: 90, seconds: 0 },
      });
    },
  });
  expect(door.rotation.y).toBeCloseTo(Math.SQRT1_2);
  simulate(env.guest, {
    frames: 2,
    script(frame, input) {
      if (frame === 0) press(input, 'E');
    },
  });
  expect(door.rotation.y).toBeCloseTo(0);
});
