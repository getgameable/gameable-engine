import { expect, it } from 'vitest';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
import { defineGame } from '../../../defineGame';
import { createGuest } from '../../../runtime';
import { scene } from '../../components';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { actors } from '../../query';
import { destroyActor } from '../../lifecycle';
import { audioComponent, isSoundPlaying, playSound, stopSound } from './audioComponent';

const SoundActor = defineActor('AudioComponentTest', {
  components: {
    root: scene(),
    sound: audioComponent('wind', { autoPlay: true, offset: [2, 0, 0], pitch: 1.2 }),
    other: audioComponent('wind'),
  },
});

/** @returns A guest with two audio components and a manifest audio asset. */
function setup() {
  const observed = { entity: 0, soundEntity: 0, playing: false, otherPlaying: false };
  const host = createMockHost({ assets: ['wind'] });
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 64 },
      init(ctx) {
        const actor = spawnActor(ctx, SoundActor, {
          name: 'audio',
          position: { x: 0, y: 0, z: 0 },
        });
        expect(isSoundPlaying(actor)).toBe(false);
      },
      systems: [
        (ctx) => {
          const actor = actors.named('audio')!;
          if (ctx.frame === 1) {
            playSound(ctx, actor);
            stopSound(ctx, actor, 'sound', 20);
            stopSound(ctx, actor);
            playSound(ctx, actor, 'other');
          }
          if (ctx.frame === 2) {
            destroyActor(ctx, actor);
            destroyActor(ctx, actor);
          }
          observed.entity = actor.entity;
          observed.soundEntity = actor.component('sound');
          observed.playing = isSoundPlaying(actor);
          observed.otherPlaying = isSoundPlaying(actor, 'other');
        },
      ],
    }),
  );
  guest.init(createGameConfig());
  return { guest, host, observed };
}

it('autoplays on first step attached to its own entity, restarts, stops and destroys once', () => {
  const { guest, host, observed } = setup();
  const first = guest.tick(createFrameInput({ frame: 0 }));
  expect(first.commands.filter((c) => c.tag === 'play-sound')).toHaveLength(1);
  expect(first.commands.find((c) => c.tag === 'play-sound')?.val).toMatchObject({
    entity: observed.soundEntity,
    pitch: Math.fround(1.2),
    volume: 1,
    looping: false,
    bus: 'sfx',
  });
  expect(observed.soundEntity).not.toBe(observed.entity);
  expect(observed.playing).toBe(true);
  expect(observed.otherPlaying).toBe(false);
  const second = guest.tick(createFrameInput({ frame: 1 }));
  expect(second.commands.filter((c) => c.tag === 'stop-sound')).toHaveLength(2);
  const third = guest.tick(createFrameInput({ frame: 2 }));
  expect(third.commands.filter((c) => c.tag === 'stop-sound')).toHaveLength(1);
  expect(observed.playing).toBe(false);
  expect(host.log_).toEqual([]);
});

it('sound-ended clears only the matching live handle and snapshots keep playback IDs', () => {
  const { guest, observed } = setup();
  guest.tick(createFrameInput({ frame: 0 }));
  const saved = guest.snapshot();
  const frame = createFrameInput({
    frame: 5,
    events: [{ tag: 'sound-ended', val: { sound: 99, completed: true } }],
  });
  const expected = JSON.stringify(guest.tick(frame));
  expect(observed.playing).toBe(true);
  guest.restore(saved);
  expect(JSON.stringify(guest.tick(frame))).toBe(expected);
  expect(observed.playing).toBe(true);
  const ended = guest.tick(
    createFrameInput({
      frame: 6,
      events: [{ tag: 'sound-ended', val: { sound: 1, completed: true } }],
    }),
  );
  expect(observed.playing).toBe(false);
  expect(ended.commands.filter((c) => c.tag === 'play-sound')).toHaveLength(0);
});

it('rejects invalid volume and pitch', () => {
  expect(() => audioComponent('wind', { volume: 2 })).toThrow();
  expect(() => audioComponent('wind', { pitch: 0 })).toThrow();
});
