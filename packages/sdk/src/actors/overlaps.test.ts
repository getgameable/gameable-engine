import { beforeEach, expect, it } from 'vitest';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
import { defineGame } from '../defineGame';
import { Player, Transform as T } from '../ecs';
import { prefab } from '../prefab';
import { createGuest } from '../runtime';
import { defineActor, resetActorRegistry } from './registry';
import { box, sphere, capsule, scene } from './components';
import { spawnActor } from './spawn';
import { destroyActor } from './lifecycle';
import type { ActorHandle } from './types';

beforeEach(resetActorRegistry);
it.each(['box', 'sphere', 'capsule'] as const)(
  'dispatches %s enter/exit once for eligible actors and players; shapes follow their actor',
  (kind) => {
    const events: string[] = [];
    let volume!: ActorHandle,
      watched!: ActorHandle,
      player = 0;
    const shape =
      kind === 'box'
        ? box([1, 1, 1], { collision: 'overlap', offset: [1, 0, 0] })
        : kind === 'sphere'
          ? sphere([1], { collision: 'overlap', offset: [1, 0, 0] })
          : capsule([1, 2], { collision: 'overlap', offset: [1, 0, 0] });
    const volumeClass = defineActor('Volume', {
      components: { root: scene(), shape },
      onBeginOverlap(_self, other) {
        events.push(`in ${String(typeof other === 'number' ? other : other.entity)}`);
      },
      onEndOverlap(_self, other) {
        events.push(`out ${String(typeof other === 'number' ? other : other.entity)}`);
      },
    });
    const watchClass = defineActor('Watched', { components: { root: scene() }, overlaps: true });
    const ignored = defineActor('Ignored', { components: { root: scene() } });
    const host = createMockHost();
    const guest = createGuest(
      host,
      defineGame({
        world: { maxEntities: 32 },
        init(ctx) {
          volume = spawnActor(ctx, volumeClass, { position: { x: 10, y: 0, z: 0 }, yaw: 90 });
          watched = spawnActor(ctx, watchClass, { position: { x: 10, y: 0, z: -1 } });
          spawnActor(ctx, ignored, { position: { x: 10, y: 0, z: -1 } });
          player = ctx.spawn(prefab({ components: [Player] }), { x: 10, y: 0, z: -1 });
        },
        systems: [
          (ctx) => {
            if (ctx.frame === 1) volume.setPosition(ctx, { x: 20, y: 0, z: 0 });
            if (ctx.frame === 3) {
              watched.setPosition(ctx, { x: 20, y: 0, z: -1 });
              T.x[player] = 20;
            }
          },
        ],
      }),
    );
    guest.init(createGameConfig());
    for (let frame = 0; frame < 6; frame++) guest.tick(createFrameInput({ frame }));
    expect(events).toEqual([
      `in ${String(watched.entity)}`,
      `in ${String(player)}`,
      `out ${String(watched.entity)}`,
      `out ${String(player)}`,
      `in ${String(watched.entity)}`,
      `in ${String(player)}`,
    ]);
    expect(host.log_).toEqual([]);
  },
);
it('tests capsule caps and scaled rotated boxes in local space', () => {
  const entered: number[] = [];
  let watch!: ActorHandle;
  const cls = defineActor('Capsule', {
    components: { root: capsule([1, 2], { collision: 'overlap', scale: [2, 2, 2] }) },
    onBeginOverlap(_self, other) {
      entered.push(typeof other === 'number' ? other : other.entity);
    },
  });
  const watcher = defineActor('Point', { components: { root: scene() }, overlaps: true });
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 32 },
      init(ctx) {
        spawnActor(ctx, cls, { position: { x: 0, y: 0, z: 0 } });
        watch = spawnActor(ctx, watcher, { position: { x: 0, y: 6, z: 0 } });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) watch.setPosition(ctx, { x: 0, y: 6.1, z: 0 });
        },
      ],
    }),
  );
  guest.init(createGameConfig());
  guest.tick(createFrameInput());
  expect(entered).toEqual([watch.entity]);
  expect(host.log_).toEqual([]);
});
it('maps blocking contact component entities to owning actors and ignores end contacts', () => {
  const hits: unknown[] = [];
  let a!: ActorHandle, b!: ActorHandle;
  const cls = defineActor('Hit', {
    components: { root: scene(), block: box([1, 1, 1], { reportHits: true }) },
    onHit(self, other, _ctx, contact) {
      hits.push([self, other, contact.phase]);
    },
  });
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 32 },
      init(ctx) {
        a = spawnActor(ctx, cls, { position: { x: 0, y: 0, z: 0 } });
        b = spawnActor(ctx, cls, { position: { x: 0, y: 0, z: 0 } });
      },
    }),
  );
  guest.init(createGameConfig());
  for (const phase of ['begin', 'stay', 'end'] as const)
    guest.tick(
      createFrameInput({
        contacts: [
          {
            a: 1,
            b: 2,
            entityA: a.component('block'),
            entityB: b.component('block'),
            phase,
            point: { x: 0, y: 0, z: 0 },
            normal: { x: 0, y: 1, z: 0 },
            impulse: 1,
          },
        ],
      }),
    );
  expect(hits).toEqual([
    [a, b, 'begin'],
    [b, a, 'begin'],
    [a, b, 'stay'],
    [b, a, 'stay'],
  ]);
  expect(host.log_).toEqual([]);
});
it('reports exit when a watched actor is destroyed, without stale events after entity reuse', () => {
  const events: string[] = [];
  let target!: ActorHandle;
  const volume = defineActor('Volume', {
    components: { root: sphere([2], { collision: 'overlap' }) },
    onBeginOverlap() {
      events.push('in');
    },
    onEndOverlap() {
      events.push('out');
    },
  });
  const point = defineActor('Point', { components: { root: scene() }, overlaps: true });
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 32 },
      init(ctx) {
        spawnActor(ctx, volume, { position: { x: 0, y: 0, z: 0 } });
        target = spawnActor(ctx, point, { position: { x: 0, y: 0, z: 0 } });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) destroyActor(ctx, target);
        },
      ],
    }),
  );
  guest.init(createGameConfig());
  guest.tick(createFrameInput());
  guest.tick(createFrameInput({ frame: 1 }));
  expect(events).toEqual(['in', 'out']);
  expect(host.log_).toEqual([]);
});

it.each(['query', 'queryAndPhysics'] as const)(
  'mixed %s profiles dispatch only companion contact edges as overlaps',
  (enabled) => {
    const events: string[] = [];
    let volume!: ActorHandle;
    const cls = defineActor('Mixed', {
      components: {
        root: box([1, 1, 1], {
          collision: {
            objectType: 'worldDynamic',
            enabled,
            responses: { default: 'ignore', worldStatic: 'block', pawn: 'overlap' },
          },
          reportHits: true,
        }),
      },
      onBeginOverlap() {
        events.push('begin');
      },
      onEndOverlap() {
        events.push('end');
      },
      onHit() {
        events.push('hit');
      },
    });
    const watchedClass = defineActor('MixedWatcher', {
      components: { root: scene() },
      overlaps: true,
    });
    const guest = createGuest(
      createMockHost(),
      defineGame({
        world: { maxEntities: 32 },
        init(ctx) {
          volume = spawnActor(ctx, cls, { position: { x: 0, y: 0, z: 0 } });
          spawnActor(ctx, watchedClass, { position: { x: 0, y: 0, z: 0 } });
        },
      }),
    );
    guest.init(createGameConfig());
    const output = guest.tick(createFrameInput({ frame: 0 }));
    const body = output.commands.find((c) => c.tag === 'add-body');
    expect(body?.tag === 'add-body' && body.val.overlapMask).toMatchObject({
      character: true,
      player: true,
      enemy: true,
    });
    if (body?.tag === 'add-body') expect(Object.keys(body.val.overlapMask ?? {})).toHaveLength(16);
    for (const phase of ['begin', 'end'] as const)
      guest.tick(
        createFrameInput({
          frame: phase === 'begin' ? 1 : 2,
          contacts: [
            {
              a: 1,
              b: 2,
              entityA: volume.entity,
              entityB: 31,
              phase,
              point: { x: 0, y: 0, z: 0 },
              normal: { x: 1, y: 0, z: 0 },
              impulse: 0,
              overlap: true,
            },
          ],
        }),
      );
    expect(events).toEqual(['begin', 'end']);
  },
);
