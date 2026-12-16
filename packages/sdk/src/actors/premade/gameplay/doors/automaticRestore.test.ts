import { expect, it } from 'vitest';
import { createFrameInput, hashFrameOutput } from '@gameable/test-harness';
import { AutomaticDoor, type AutomaticDoorProps } from './AutomaticDoor';
import { doorState } from './doorApi';
import { boot, origin } from '../testUtils';
import { spawnActor } from '../../../spawn';
import { defineActor } from '../../../registry';
import { Transform as T } from '../../../../ecs';
import type { ActorHandle } from '../../../types';

it('restores an automatic departure hold and closes on the same frame', () => {
  function setup() {
    let door!: ActorHandle<AutomaticDoorProps>;
    const env = boot({
      init(ctx) {
        T.z[ctx.player] = 1;
        door = spawnActor(ctx, AutomaticDoor, { position: origin, props: { seconds: 0 } });
      },
    });
    return { ...env, door };
  }
  const first = setup();
  first.guest.tick(createFrameInput({ frame: 0 }));
  expect(doorState(first.door).phase).toBe('open');
  T.z[first.ctx.player] = 4;
  for (let frame = 1; frame < 10; frame++) first.guest.tick(createFrameInput({ frame }));
  const snapshot = first.guest.snapshot();
  const expected: number[] = [];
  for (let frame = 10; frame < 60; frame++)
    expected.push(hashFrameOutput(first.guest.tick(createFrameInput({ frame }))));
  expect(doorState(first.door).phase).toBe('closed');
  const second = setup();
  second.guest.restore(snapshot);
  const actual: number[] = [];
  for (let frame = 10; frame < 60; frame++)
    actual.push(hashFrameOutput(second.guest.tick(createFrameInput({ frame }))));
  expect(actual).toEqual(expected);
});

it('restores locked entry tracking without emitting another notice until re-entry', () => {
  let locked = 0;
  const cls = defineActor('AutomaticRestoreEntry', {
    ...AutomaticDoor.spec,
    onLocked() {
      locked++;
    },
  });
  function setup() {
    return boot({
      init(ctx) {
        T.z[ctx.player] = 1;
        spawnActor(ctx, cls, {
          position: origin,
          props: {
            lockedBy: 'key',
            lockedMessage: 'Find a key',
          },
        });
      },
    });
  }
  const first = setup();
  first.guest.tick(createFrameInput({ frame: 0 }));
  expect(locked).toBe(1);
  const saved = first.guest.snapshot();
  const second = setup();
  second.guest.restore(saved);
  second.guest.tick(createFrameInput({ frame: 1 }));
  expect(locked).toBe(1);
  T.z[second.ctx.player] = 4;
  second.guest.tick(createFrameInput({ frame: 2 }));
  T.z[second.ctx.player] = 1;
  second.guest.tick(createFrameInput({ frame: 3 }));
  expect(locked).toBe(2);
});
