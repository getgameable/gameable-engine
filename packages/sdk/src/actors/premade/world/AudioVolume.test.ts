import { expect, it } from 'vitest';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
import { createGuest } from '../../../runtime';
import { defineGame, type GameSpec } from '../../../defineGame';
import { prefab } from '../../../prefab';
import { Transform as T } from '../../../ecs';
import { scene } from '../../components';
import { defineActor } from '../../registry';
import { setSeat, possess } from '../../framework/possession';
import { actors } from '../../query';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { AudioVolume } from './AudioVolume';

/**
 * @param spec Game declaration. @param role Execution role. @returns An initialized audio test guest.
 * @param role
 */
function setup(spec: GameSpec, role = 'solo') {
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      ...spec,
      world: { maxEntities: 64 },
      player: { prefab: prefab({}), spawn: [10, 0, 0] },
    }),
  );
  guest.init(createGameConfig({ options: JSON.stringify({ net: { role } }) }));
  return { guest, host };
}

it('emits only entry, highest-priority, tie-by-spawn-order and exit effects', () => {
  const { guest, host } = setup({
    init(ctx) {
      spawnActor(ctx, AudioVolume, {
        position: { x: 0, y: 0, z: 0 },
        props: {
          halfExtents: [5, 1, 1],
          reverb: 'room',
          fadeMs: 100,
        },
      });
      spawnActor(ctx, AudioVolume, {
        position: { x: 0, y: 0, z: 0 },
        props: {
          reverb: 'cave',
          priority: 2,
          fadeMs: 200,
        },
      });
      spawnActor(ctx, AudioVolume, {
        position: { x: 0, y: 0, z: 0 },
        props: {
          reverb: 'hall',
          priority: 2,
        },
      });
    },
    systems: [
      (ctx) => {
        // Actor steps see these positions on the following frame.
        if (ctx.frame === 0) T.x[ctx.player] = 4;
        if (ctx.frame === 1) T.x[ctx.player] = 0;
        if (ctx.frame === 3) T.x[ctx.player] = 4;
        if (ctx.frame === 4) T.x[ctx.player] = 10;
      },
    ],
  });
  const effects: unknown[] = [];
  for (let frame = 0; frame < 7; frame++) {
    const out = guest.tick(createFrameInput({ frame }));
    // Commands are pooled: copy each payload before the next tick reuses it.
    effects.push(out.commands.filter((c) => c.tag === 'set-bus-fx').map((c) => ({ ...c.val })));
  }
  expect(effects).toEqual([
    [],
    [expect.objectContaining({ bus: 'sfx', preset: 'room', fadeMs: 100 })],
    [expect.objectContaining({ bus: 'sfx', preset: 'cave', fadeMs: 200 })],
    [],
    [expect.objectContaining({ bus: 'sfx', preset: 'room', fadeMs: 100 })],
    [expect.objectContaining({ bus: 'sfx', preset: 'dry', fadeMs: 100 })],
    [],
  ]);
  expect(host.log_).toEqual([]);
});

it('restores inside and applied state without reemitting entry; destroy restores dry once', () => {
  let observedState = '';
  const { guest } = setup({
    init(ctx) {
      T.x[ctx.player] = 0;
      spawnActor(ctx, AudioVolume, { name: 'volume', position: { x: 0, y: 0, z: 0 } });
    },
    systems: [
      (ctx) => {
        const volume = actors.named('volume')!;
        observedState = JSON.stringify(volume.state.audioVolume);
        if (ctx.frame === 2) destroyActor(ctx, volume);
      },
    ],
  });
  guest.tick(createFrameInput({ frame: 0 }));
  expect(observedState).toBe(JSON.stringify({ inside: true, applied: true }));
  const saved = guest.snapshot();
  const first = guest.tick(createFrameInput({ frame: 1 }));
  expect(first.commands.filter((c) => c.tag === 'set-bus-fx')).toEqual([]);
  const firstJson = JSON.stringify(first);
  const destroyed = guest.tick(createFrameInput({ frame: 2 }));
  expect(destroyed.commands.filter((c) => c.tag === 'set-bus-fx').map((c) => c.val)).toEqual([
    expect.objectContaining({ preset: 'dry' }),
  ]);
  const destroyedJson = JSON.stringify(destroyed);
  guest.restore(saved);
  expect(JSON.stringify(guest.tick(createFrameInput({ frame: 1 })))).toBe(firstJson);
  expect(observedState).toBe(JSON.stringify({ inside: true, applied: true }));
  expect(JSON.stringify(guest.tick(createFrameInput({ frame: 2 })))).toBe(destroyedJson);
});

it('skips room authority and clients', () => {
  for (const role of ['authority', 'client']) {
    const { guest } = setup(
      {
        init(ctx) {
          spawnActor(ctx, AudioVolume, { position: { x: 10, y: 0, z: 0 } });
        },
      },
      role,
    );
    expect(guest.tick(createFrameInput()).commands.filter((c) => c.tag === 'set-bus-fx')).toEqual(
      [],
    );
  }
});

const Controller = defineActor('AudioVolumeTestController', { components: { root: scene() } });
it('follows possession and arbitrates different buses independently', () => {
  const { guest } = setup({
    init(ctx) {
      const controller = spawnActor(ctx, Controller, { position: { x: 0, y: 0, z: 0 } });
      const pawn = ctx.spawn(prefab({}), { x: 0, y: 0, z: 0 });
      setSeat(controller, 0);
      possess(ctx, controller, pawn);
      spawnActor(ctx, AudioVolume, { position: { x: 0, y: 0, z: 0 } });
      spawnActor(ctx, AudioVolume, {
        position: { x: 0, y: 0, z: 0 },
        props: { bus: 'voice', reverb: 'hall' },
      });
    },
  });
  expect(
    guest
      .tick(createFrameInput())
      .commands.filter((c) => c.tag === 'set-bus-fx')
      .map((c) => c.val),
  ).toEqual([
    expect.objectContaining({ bus: 'sfx', preset: 'room' }),
    expect.objectContaining({ bus: 'voice', preset: 'hall' }),
  ]);
});
