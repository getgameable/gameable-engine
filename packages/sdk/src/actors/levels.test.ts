import './premade/framework/GameMode';
import { prefab } from '../prefab';
import { addComponent, Player } from '../ecs';
import { describe, expect, it } from 'vitest';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
import './premade/world';
import { defineGame } from '../defineGame';
import { peekSnapshotHeader } from '../save';
import { createGuest } from '../runtime';
import { defineActor } from './registry';
import { scene } from './components';
import { actors } from './query';
import { spawnActor } from './spawn';
import { levels } from './levels';
import type { EndPlayReason } from './types';
import type { LevelFile } from './level';

const ended: [string, EndPlayReason][] = [];
const Marker = defineActor('LevelsMarker', {
  components: { root: scene() },
  endPlay(self, _ctx, reason) {
    ended.push([self.name, reason]);
  },
});

const start: LevelFile = {
  format: 1,
  place: 'env.arena',
  actors: [
    { class: 'LevelsMarker', name: 'a1', position: [0, 0, 0] },
    { class: 'LevelsMarker', name: 'a2', position: [1, 0, 0] },
  ],
};
const cave: LevelFile = {
  format: 1,
  place: 'env.cave',
  actors: [{ class: 'LevelsMarker', name: 'c1', position: [5, 0, 0] }],
};

/** The marker actors alive, by name. */
const alive = (): string[] => actors.ofClass(Marker).map((a) => a.name);

describe('levels', () => {
  it('declares, starts on the first, switches with levelUnload and keeps session actors', () => {
    ended.length = 0;
    let keep: string[] = [];
    const guest = createGuest(
      createMockHost(),
      defineGame({
        levels: { start, cave },
        init(ctx) {
          expect(ctx.levels.names()).toEqual(['start', 'cave']);
          expect(ctx.levels.current).toBe('start');
          expect(ctx.levels.place()).toBe('env.arena');
          expect(ctx.levels.place('cave')).toBe('env.cave');
          spawnActor(ctx, Marker, {
            position: { x: 9, y: 0, z: 0 },
            name: 'fromCode',
            persist: 'session',
          });
        },
        systems: [
          (ctx) => {
            if (ctx.frame === 2) {
              const placed = ctx.levels.load(ctx, 'cave');
              expect(placed.named.c1.source).toEqual({ level: 'cave', entry: 0 });
              expect(() => ctx.levels.load(ctx, 'sky')).toThrow('level "sky" is not declared');
            }
            if (ctx.frame === 3) keep = alive();
          },
        ],
      }),
    );
    guest.init(createGameConfig());
    const header = peekSnapshotHeader(guest.snapshot()).user as { levels: unknown };
    expect(header.levels).toEqual({
      current: 'start',
      names: ['start', 'cave'],
      place: 'env.arena',
    });

    for (let i = 0; i < 4; i += 1) guest.tick(createFrameInput({ frame: i }));
    expect(ended).toEqual([
      ['a2', 'levelUnload'],
      ['a1', 'levelUnload'],
    ]);
    expect(keep.sort()).toEqual(['c1', 'fromCode']);
    const after = peekSnapshotHeader(guest.snapshot()).user as { levels: unknown };
    expect(after.levels).toEqual({ current: 'cave', names: ['start', 'cave'], place: 'env.cave' });

    // A restore brings the loaded level's name back with its actors.
    const saved = guest.snapshot();
    const again = createGuest(createMockHost(), defineGame({ levels: { start, cave } }));
    again.init(createGameConfig());
    again.restore(saved);
    expect(levels.current).toBeNull(); // no guest is active outside a tick
  });

  it('starts on startLevel, or on the level the init options ask for', () => {
    const seen: string[] = [];
    const game = defineGame({
      level: start,
      levels: { cave },
      startLevel: 'cave',
      init(ctx) {
        seen.push(ctx.levels.current ?? '');
        expect(ctx.levels.names()).toEqual(['main', 'cave']);
      },
    });
    createGuest(createMockHost(), game).init(createGameConfig());
    createGuest(createMockHost(), game).init(
      createGameConfig({ options: JSON.stringify({ level: 'main' }) }),
    );
    expect(seen).toEqual(['cave', 'main']);
    let failed: unknown;
    try {
      createGuest(createMockHost(), game).init(
        createGameConfig({ options: JSON.stringify({ level: 'moon' }) }),
      );
    } catch (err) {
      failed = err;
    }
    expect((failed as { code: string; message: string }).code).toBe('init-failed');
    expect((failed as { message: string }).message).toContain('"moon" is not declared');
  });
});

it('validates the destination and arrival before destroying anything', () => {
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      levels: {
        start,
        cave,
        invalid: { format: 1, actors: [{ class: 'UnknownTravelClass', position: [0, 0, 0] }] },
      },
      init(ctx) {
        expect(() => ctx.levels.load(ctx, 'invalid')).toThrow();
        expect(() => ctx.levels.load(ctx, 'cave', { arrival: true })).toThrow();
        expect(ctx.levels.current).toBe('start');
        expect(alive()).toEqual(['a1', 'a2']);
        const enemy = spawnActor(ctx, Marker, { position: { x: 0, y: 0, z: 0 } });
        const session = spawnActor(ctx, Marker, {
          position: { x: 0, y: 0, z: 0 },
          persist: 'session',
        });
        const player = spawnActor(ctx, Marker, { position: { x: 0, y: 0, z: 0 } });
        addComponent(ctx.world, player.entity, Player);
        ctx.levels.load(ctx, 'cave');
        expect(player.alive).toBe(true);
        expect(enemy.alive).toBe(false);
        expect(session.alive).toBe(true);
      },
    }),
  );
  guest.init(createGameConfig());
});

it('restored actor lifetimes still control the travel keep-list', () => {
  const definition = defineGame({
    levels: { start, cave },
    init(ctx) {
      spawnActor(ctx, Marker, {
        position: { x: 0, y: 0, z: 0 },
        name: 'session',
        persist: 'session',
      });
      spawnActor(ctx, Marker, { position: { x: 0, y: 0, z: 0 }, name: 'enemy' });
    },
    update(ctx) {
      const session = actors.named('session')!;
      expect(session.persist).toBe('session');
      ctx.levels.load(ctx, 'cave');
      expect(session.alive).toBe(true);
      expect(actors.named('enemy')).toBeNull();
    },
  });
  const first = createGuest(createMockHost(), definition);
  first.init(createGameConfig());
  const saved = first.snapshot();
  const restored = createGuest(createMockHost(), definition);
  restored.init(createGameConfig());
  restored.restore(saved);
  restored.tick(createFrameInput());
});

it('keeps the player binding when travel ends the old GameMode', () => {
  let before = 0,
    after = 0;
  const guest = createGuest(
    createMockHost(),
    defineGame({
      player: { prefab: prefab({}) },
      levels: { start: { format: 1, actors: [{ class: 'GameMode', position: [0, 0, 0] }] }, cave },
      update(ctx) {
        if (ctx.frame !== 1) return;
        before = ctx.player;
        ctx.levels.load(ctx, 'cave');
        after = ctx.player;
      },
    }),
  );
  guest.init(createGameConfig());
  guest.tick(createFrameInput());
  guest.tick(createFrameInput({ frame: 1 }));
  expect(before).toBeGreaterThan(0);
  expect(after).toBe(before);
});
