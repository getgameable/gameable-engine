import { expect, it } from 'vitest';
import { createFrameInput, hashFrameOutput } from '@gameable/test-harness';
import { HingedDoor } from './HingedDoor';
import { SlidingDoor } from './SlidingDoor';
import { DoubleDoor } from './DoubleDoor';
import { AutomaticDoor } from './AutomaticDoor';
import { Gate } from './Gate';
import { TrapDoor } from './TrapDoor';
import { openDoor, doorState } from './doorApi';
import { spawnActor } from '../../../spawn';
import { boot, origin } from '../testUtils';
import type { DoorCoreProps } from './doorState';
import type { ActorClass, ActorHandle } from '../../../types';

it.each([HingedDoor, SlidingDoor, DoubleDoor, AutomaticDoor, Gate, TrapDoor])(
  'restores $name mid-motion and continues identical frames',
  (cls) => {
    function setup() {
      let door!: ActorHandle<DoorCoreProps>;
      const env = boot({
        init(ctx) {
          door = spawnActor(ctx, cls as ActorClass<DoorCoreProps>, {
            position: origin,
            name: 'saved',
            props: { seconds: 1, autoCloseSeconds: 0.5, toggledBy: 'interact' },
          });
          openDoor(ctx, door);
        },
      });
      return { guest: env.guest, door };
    }
    const first = setup();
    for (let frame = 0; frame < 20; frame++) first.guest.tick(createFrameInput({ frame }));
    const fraction = doorState(first.door).fraction;
    expect(fraction).toBeGreaterThan(0);
    expect(fraction).toBeLessThan(1);
    const saved = first.guest.snapshot(),
      expected: number[] = [];
    for (let frame = 20; frame < 160; frame++)
      expected.push(hashFrameOutput(first.guest.tick(createFrameInput({ frame }))));
    const second = setup();
    second.guest.restore(saved);
    expect(doorState(second.door).fraction).toBe(fraction);
    const actual: number[] = [];
    for (let frame = 20; frame < 160; frame++)
      actual.push(hashFrameOutput(second.guest.tick(createFrameInput({ frame }))));
    expect(actual).toEqual(expected);
  },
);
