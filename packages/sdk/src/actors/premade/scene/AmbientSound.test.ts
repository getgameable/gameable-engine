import { expect, it } from 'vitest';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
import { createGuest } from '../../../runtime';
import { defineGame } from '../../../defineGame';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { actors } from '../../query';
import { isSoundPlaying } from '../components/audioComponent';
import { AmbientSound, playAmbientSound, stopAmbientSound } from './AmbientSound';

it('plays looping on its component and retains idempotent ambient helpers', () => {
  let soundEntity = 0;
  const host = createMockHost({ assets: ['wind'] });
  const guest = createGuest(
    host,
    defineGame({
      init(ctx) {
        spawnActor(ctx, AmbientSound, {
          name: 'ambient',
          position: { x: 0, y: 0, z: 0 },
          props: { sound: 'wind', volume: 0.5 },
        });
      },
      systems: [
        (ctx) => {
          const actor = actors.ofClass(AmbientSound)[0];
          soundEntity = actor.component('sound');
          if (ctx.frame === 0) {
            expect(playAmbientSound(ctx, actor)).toBe(1);
            expect(isSoundPlaying(actor)).toBe(true);
          }
          if (ctx.frame === 1) {
            stopAmbientSound(ctx, actor);
            stopAmbientSound(ctx, actor);
            destroyActor(ctx, actor);
          }
        },
      ],
    }),
  );
  guest.init(createGameConfig());
  const first = guest.tick(createFrameInput({ frame: 0 }));
  expect(first.commands.filter((c) => c.tag === 'play-sound')).toHaveLength(1);
  expect(first.commands.find((c) => c.tag === 'play-sound')?.val).toMatchObject({
    entity: soundEntity,
    looping: true,
    volume: 0.5,
  });
  const second = guest.tick(createFrameInput({ frame: 1 }));
  expect(second.commands.filter((c) => c.tag === 'stop-sound')).toHaveLength(1);
  expect(host.log_).toEqual([]);
});

it('honors manual playback, nonlooping playback, and unknown assets', () => {
  const host = createMockHost({ assets: ['wind'] });
  const guest = createGuest(
    host,
    defineGame({
      init(ctx) {
        const position = { x: 0, y: 0, z: 0 };
        spawnActor(ctx, AmbientSound, { position, props: { sound: 'wind', autoPlay: false } });
        spawnActor(ctx, AmbientSound, { position, props: { sound: 'wind', looping: false } });
        spawnActor(ctx, AmbientSound, { position, props: { sound: 'missing' } });
      },
    }),
  );
  guest.init(createGameConfig());
  const out = guest.tick(createFrameInput({ frame: 0 }));
  const plays = out.commands.filter((c) => c.tag === 'play-sound');
  expect(plays).toHaveLength(1);
  expect(plays[0].val.looping).toBe(false);
});
