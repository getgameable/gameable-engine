import { expect, it } from 'vitest';
import { defineGame, peekSnapshotHeader, playtest, type GameDefinition } from '@gameable/sdk';
import { createInputState } from '@gameable/test-harness';
import { bootHeadlessGame } from './createEngineRoomGame.js';

it('boots the existing tiny guest in solo mode, starts and walks without joining a room', async () => {
  const fixture = (await import(
    new URL('../../../../../fixtures/tiny-game/src/game.ts', import.meta.url).href
  )) as { default: GameDefinition };
  const marks: string[] = [];
  const game = await bootHeadlessGame({
    definition: fixture.default,
    manifest: {
      version: 1,
      assets: [
        { id: 'arena', type: 'splat', src: 'a.spz' },
        { id: 'enemy-capsule', type: 'gltf', src: 'e.glb' },
        { id: 'shot', type: 'audio', src: 's.wav' },
      ],
    },
    onOutput: (out) => {
      for (const cmd of out.commands) if (cmd.tag === 'playtest') marks.push(cmd.val.kind);
    },
  });
  try {
    const entity = peekSnapshotHeader(game.sandbox.snapshot()).player;
    expect(entity).toBeGreaterThan(0);
    expect(marks).toContain('player');
    const input = createInputState();
    input.keys.down[0] = 0; // the input below uses the engine's key index
    const { keyIndex } = await import('@gameable/sdk/keycodes');
    const w = keyIndex('KeyW');
    input.keys.down[w >>> 5] |= 1 << (w & 31);
    game.adapter.events.push({ tag: 'start', val: { reason: 'playtest' } });
    game.tick(0);
    for (let i = 1; i <= 180; i += 1) {
      game.input(0, i, {
        ...input,
        ...input.keys,
        control: { yaw: 0, pitch: 0, moveX: 0, moveY: 1, spawn: 0 },
      });
      game.tick((i * 1000) / 60);
    }
    expect(game.sandbox.dead).toBe(false);
    expect(game.adapter.world.entities.get(entity)!.position[2]).toBeLessThan(-5);
    expect(game.adapter.world.entities.get(entity)!.position[1]).toBeLessThan(-5);
  } finally {
    game.dispose();
    await game.disposed;
  }
}, 60_000);

it('delivers Play to ctx.started and preserves facade events and state', async () => {
  let started = false;
  let role = '';
  const marks: string[] = [];
  const game = await bootHeadlessGame({
    definition: defineGame({
      init(ctx) {
        role = ctx.net.role;
      },
      systems: [
        (ctx) => {
          started = ctx.started;
          if (ctx.started) {
            playtest.death('test');
            playtest.win('test');
          }
        },
      ],
      snapshot: () => ({ started }),
    }),
    onOutput: (out) => {
      for (const cmd of out.commands) if (cmd.tag === 'playtest') marks.push(cmd.val.kind);
    },
  });
  try {
    expect(role).toBe('solo');
    expect(started).toBe(false);
    game.adapter.events.push({ tag: 'start', val: { reason: 'playtest' } });
    game.tick(0);
    game.tick(1000 / 60);
    expect(started).toBe(true);
    expect(marks).toEqual(expect.arrayContaining(['death', 'win']));
  } finally {
    game.dispose();
    await game.disposed;
  }
});
