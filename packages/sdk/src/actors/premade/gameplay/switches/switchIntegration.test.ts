import { expect, it } from 'vitest';
import { createFrameInput, hashFrameOutput, press, simulate } from '@gameable/test-harness';
import { Lever, type LeverProps } from './Lever';
import { PressurePlate, type PressurePlateProps } from './PressurePlate';
import { SlidingDoor, type SlidingDoorProps } from '../doors/SlidingDoor';
import { isDoorOpen, doorState } from '../doors/doorApi';
import { isSignalOn } from '../doors/signals';
import { boot, origin } from '../testUtils';
import { spawnActor } from '../../../spawn';
import type { ActorHandle } from '../../../types';
import { Transform as T } from '../../../../ecs';

it('opens a sliding door only for lever AND plate, then closes when the lever flips off', () => {
  let lever!: ActorHandle<LeverProps>, plate!: ActorHandle<PressurePlateProps>;
  let door!: ActorHandle<SlidingDoorProps>;
  const env = boot({
    init(ctx) {
      lever = spawnActor(ctx, Lever, { position: { x: 0, y: 0, z: -1 }, name: 'lever1' });
      plate = spawnActor(ctx, PressurePlate, { position: origin, name: 'plate1' });
      door = spawnActor(ctx, SlidingDoor, {
        position: { x: 5, y: 0, z: 0 },
        props: { toggledBy: 'signal', opensWhen: ['lever1', 'plate1'], seconds: 0 },
      });
    },
  });
  simulate(env.guest, {
    frames: 5,
    script(frame, input) {
      if (frame === 1 || frame === 4) press(input, 'E');
      if (frame === 2) T.x[env.ctx.player] = 0.7;
      if (frame === 3) T.x[env.ctx.player] = 0;
    },
    onOutput(frame) {
      expect(isSignalOn(lever)).toBe(frame > 0 && frame < 4);
      expect(isSignalOn(plate)).toBe(frame !== 2);
      expect(isDoorOpen(door)).toBe(frame === 1 || frame === 3);
      if (frame === 4) expect(doorState(door).phase).toBe('closed');
    },
  });
});

it('restores mid-flip and continues identical poses, reset timer, signals and output frames', () => {
  function setup() {
    let lever!: ActorHandle<LeverProps>;
    const env = boot({
      init(ctx) {
        lever = spawnActor(ctx, Lever, {
          position: origin,
          name: 'savedLever',
          props: { seconds: 1, resetSeconds: 0.75 },
        });
        Lever.spec.onInteract!(lever, ctx.player, ctx);
      },
    });
    return { ...env, lever };
  }
  const first = setup();
  for (let frame = 0; frame < 20; frame++) first.guest.tick(createFrameInput({ frame }));
  const pose = T.qx[first.lever.component('handle')];
  expect(pose).toBeLessThan(Math.sin(Math.PI / 8));
  expect(isSignalOn(first.lever)).toBe(true);
  const saved = first.guest.snapshot(),
    expected: number[] = [];
  for (let frame = 20; frame < 120; frame++)
    expected.push(hashFrameOutput(first.guest.tick(createFrameInput({ frame }))));
  const second = setup();
  second.guest.restore(saved);
  expect(T.qx[second.lever.component('handle')]).toBe(pose);
  expect(isSignalOn(second.lever)).toBe(true);
  const actual: number[] = [];
  for (let frame = 20; frame < 120; frame++)
    actual.push(hashFrameOutput(second.guest.tick(createFrameInput({ frame }))));
  expect(actual).toEqual(expected);
  expect(isSignalOn(second.lever)).toBe(false);
});
