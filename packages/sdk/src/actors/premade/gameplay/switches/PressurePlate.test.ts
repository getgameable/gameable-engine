import { expect, it } from 'vitest';
import { createInputState, simulate } from '@gameable/test-harness';
import { PressurePlate, type PressurePlateProps } from './PressurePlate';
import { isSignalOn } from '../doors/signals';
import { boot, origin } from '../testUtils';
import { spawnActor } from '../../../spawn';
import { defineActor } from '../../../registry';
import { scene } from '../../../components';
import type { ActorHandle } from '../../../types';
import { Transform as T } from '../../../../ecs';

it('presses under a player, sinks, holds after departure and fires each endpoint once', () => {
  let plate!: ActorHandle<PressurePlateProps>;
  const events: string[] = [];
  const cls = defineActor('PlateEventsTest', {
    ...PressurePlate.spec,
    onPressed(self) {
      expect(isSignalOn(self)).toBe(true);
      events.push('on');
    },
    onReleased(self) {
      expect(isSignalOn(self)).toBe(false);
      events.push('off');
    },
  });
  const env = boot(
    {
      init(ctx) {
        plate = spawnActor(ctx, cls, {
          position: origin,
          props: { holdSeconds: 3 / 60, pressSound: 'press', releaseSound: 'release' },
        });
      },
    },
    { host: { assets: ['press', 'release'] } },
  );
  const initialY = T.y[plate.component('plate')];
  const result = simulate(env.guest, {
    frames: 6,
    script(frame) {
      if (frame === 2) T.x[env.ctx.player] = 3;
    },
    onOutput(frame) {
      expect(isSignalOn(plate)).toBe(frame < 4);
      expect(T.y[plate.component('plate')]).toBeCloseTo(frame < 4 ? initialY - 0.03 : initialY);
    },
  });
  expect(events).toEqual(['on', 'off']);
  expect(plate.state.interactable).toBeUndefined();
  expect(PressurePlate.spec.interactPrompt).toBeUndefined();
  expect(result.commandTags.flat().filter((tag) => tag === 'play-sound')).toHaveLength(2);
});

it('needs two players at weight two and releases when one leaves', () => {
  let plate!: ActorHandle<PressurePlateProps>;
  const env = boot(
    {
      init(ctx) {
        plate = spawnActor(ctx, PressurePlate, { position: origin, props: { weight: 2 } });
      },
    },
    { authority: true },
  );
  const input = createInputState();
  simulate(env.guest, {
    frames: 3,
    script(frame) {
      if (frame === 0)
        return {
          players: [
            { player: 1, seq: 0, input },
            { player: 2, seq: 0, input },
          ],
          events: [
            { tag: 'player-joined', val: { player: 1, name: 'one' } },
            { tag: 'player-joined', val: { player: 2, name: 'two' } },
          ],
        };
      T.x[env.ctx.players.get(2)!.entity] = frame === 1 ? 3 : 0;
    },
    onOutput(frame) {
      expect(isSignalOn(plate)).toBe(frame !== 1);
    },
  });
});

it.each(['crate1', 'SwitchCrateTest'])('counts an actor by %s, once per actor', (name) => {
  // Shared class is registered below; no player should contribute to this count.
  let plate!: ActorHandle<PressurePlateProps>, crate!: ActorHandle;
  const env = boot(
    {
      init(ctx) {
        crate = spawnActor(ctx, Crate, { position: origin, name: 'crate1' });
        plate = spawnActor(ctx, PressurePlate, {
          position: origin,
          props: { pressedBy: [name, name] },
        });
      },
    },
    { player: false },
  );
  env.run();
  expect(isSignalOn(plate)).toBe(true);
  plate.props.weight = 2;
  env.run();
  expect(isSignalOn(plate)).toBe(false);
  plate.props.weight = 1;
  T.x[crate.entity] = 3;
  env.run();
  expect(isSignalOn(plate)).toBe(false);
});
const Crate = defineActor('SwitchCrateTest', { components: { root: scene() } });

it('latches forever with once, even after every occupant leaves', () => {
  let plate!: ActorHandle<PressurePlateProps>;
  const env = boot({
    init(ctx) {
      plate = spawnActor(ctx, PressurePlate, { position: origin, props: { once: true } });
    },
  });
  env.run();
  T.x[env.ctx.player] = 3;
  env.run(60);
  expect(isSignalOn(plate)).toBe(true);
});

it('uses the rotated width/depth footprint and excludes points above and below the top band', () => {
  let plate!: ActorHandle<PressurePlateProps>;
  const env = boot({
    init(ctx) {
      plate = spawnActor(ctx, PressurePlate, {
        position: origin,
        yaw: 90,
        props: { width: 2, depth: 0.5 },
      });
      T.x[ctx.player] = 0.2;
      T.z[ctx.player] = 0.8;
    },
  });
  env.run();
  expect(isSignalOn(plate)).toBe(true);
  T.x[env.ctx.player] = 0.4;
  env.run();
  expect(isSignalOn(plate)).toBe(false);
  T.x[env.ctx.player] = 0;
  T.y[env.ctx.player] = 0.5;
  env.run();
  expect(isSignalOn(plate)).toBe(false);
  T.y[env.ctx.player] = -0.1;
  env.run();
  expect(isSignalOn(plate)).toBe(false);
});
