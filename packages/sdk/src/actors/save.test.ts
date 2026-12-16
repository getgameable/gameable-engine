import { beforeEach, expect, it } from 'vitest';
import {
  createFrameInput,
  createGameConfig,
  createMockHost,
  hashFrameOutput,
  simulate,
} from '@gameable/test-harness';
import { defineGame } from '../defineGame';
import { Health, Transform } from '../ecs';
import { createGuest } from '../runtime';
import { peekSnapshotHeader } from '../save';
import { box, scene, sphere } from './components';
import { defineActor, resetActorRegistry } from './registry';
import { spawnActor } from './spawn';
import { attach } from './attachment';
import { applyDamage, destroyActor } from './lifecycle';
import { actors } from './query';
import { actorRuntime } from './save';
import type { ActorHandle } from './types';

beforeEach(resetActorRegistry);
function replayGame() {
  resetActorRegistry();
  const transient = defineActor('Transient', {
    components: { root: scene(), child: scene({ offset: [0, 1, 0] }) },
    props: { steps: 0 },
    overlaps: true,
    lifeSpan: 0.2,
    tick(self, ctx) {
      self.props.steps++;
      self.setPosition(ctx, { x: ctx.rng.float() * 4, y: 0, z: 0 });
    },
  });
  const cls = defineActor('Replay', {
    components: {
      root: box([1, 1, 1], { body: 'kinematic' }),
      sensor: sphere([2], { collision: 'overlap' }),
    },
    props: { steps: 0, enters: 0, exits: 0 },
    health: 10000,
    tags: ['saved'],
    tick(self, ctx) {
      self.props.steps++;
      self.setPosition(ctx, { x: ctx.rng.float() * 4, y: 0, z: 0 });
      if (self.props.steps % 17 === 0)
        spawnActor(ctx, transient, {
          position: self.position,
          owner: self,
          instigator: self,
          name: 'transient',
        });
      applyDamage(ctx, self, ctx.rng.float());
    },
    onBeginOverlap(self) {
      self.props.enters++;
    },
    onEndOverlap(self) {
      self.props.exits++;
    },
  });
  let root!: ActorHandle<{ steps: number; enters: number; exits: number }>;
  let userState = 0;
  const host = createMockHost({ seed: 123 });
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 32 },
      init(ctx) {
        root = spawnActor(ctx, cls, { position: { x: 0, y: 0, z: 0 }, name: 'root' });
        const attached = spawnActor(ctx, transient, {
          position: { x: 0, y: 0, z: 0 },
          owner: root,
          name: 'child',
        });
        attach(ctx, attached, root, { offset: [1, 0, 0] });
      },
      systems: [
        (ctx) => {
          userState++;
          ctx.hud.set({
            steps: root.props.steps,
            enters: root.props.enters,
            exits: root.props.exits,
            hp: Health.current[root.entity],
            count: actors.all().length,
            userState,
          });
        },
      ],
      snapshot: () => userState,
      restore(state) {
        userState = state as number;
      },
    }),
  );
  guest.init(createGameConfig());
  return { guest, host };
}
it('REPLAY DETERMINISM: hooks, RNG, spawns, destroys, damage and overlaps produce 300 identical frame hashes', () => {
  const first = replayGame();
  const expected = simulate(first.guest, { frames: 300 });
  const second = replayGame();
  const actual = simulate(second.guest, { frames: 300 });
  expect(actual.hashes).toEqual(expected.hashes);
  expect(new Set(expected.hashes).size).toBeGreaterThan(100);
  expect(first.host.log_).toEqual([]);
  expect(second.host.log_).toEqual([]);
});
it('SNAPSHOT: actor tables and composed user state continue with identical frame hashes after restoring into a fresh guest', () => {
  const first = replayGame();
  for (let frame = 0; frame < 151; frame++) first.guest.tick(createFrameInput({ frame }));
  const saved = first.guest.snapshot();
  const expected: number[] = [];
  for (let frame = 151; frame < 300; frame++)
    expected.push(hashFrameOutput(first.guest.tick(createFrameInput({ frame }))));
  const second = replayGame();
  second.guest.restore(saved);
  const actual: number[] = [];
  for (let frame = 151; frame < 300; frame++)
    actual.push(hashFrameOutput(second.guest.tick(createFrameInput({ frame }))));
  expect(actual).toEqual(expected);
  expect(first.host.log_).toEqual([]);
  expect(second.host.log_).toEqual([]);
});
it('restores pending beginPlay, props, tags, names, owner/instigator and attachments exactly', () => {
  let parent!: ActorHandle<{ nested: { n: number } }>,
    child!: ActorHandle<{ nested: { n: number } }>;
  let restored = false;
  const hooks: string[] = [];
  const cls = defineActor('Saved', {
    components: { root: scene() },
    props: { nested: { n: 1 } },
    beginPlay(self) {
      hooks.push(self.name);
    },
  });
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 32 },
      init(ctx) {
        parent = spawnActor(ctx, cls, { position: { x: 2, y: 0, z: 0 }, name: 'parent' });
        child = spawnActor(ctx, cls, {
          position: { x: 0, y: 0, z: 0 },
          owner: parent,
          instigator: parent,
          name: 'child',
          tags: ['extra'],
        });
        attach(ctx, child, parent, { offset: [3, 0, 0] });
      },
      systems: [
        (ctx) => {
          if (!restored) {
            destroyActor(ctx, child);
            parent.props.nested.n = 9;
          } else {
            expect(actors.named('child')).toBe(child);
            expect(child.owner).toBe(parent);
            expect(child.instigator).toBe(parent);
            expect(child.position.x).toBe(5);
            expect(child.hasTag('extra')).toBe(true);
            expect(parent.props.nested.n).toBe(1);
          }
        },
      ],
      snapshot() {
        return actorRuntime.snapshot();
      },
      restore(saved) {
        expect(actorRuntime.snapshot()).toEqual(saved);
        child = actors.named('child') as typeof child;
        restored = true;
      },
    }),
  );
  guest.init(createGameConfig());
  const saved = guest.snapshot();
  guest.tick(createFrameInput());
  guest.restore(saved);
  guest.tick(createFrameInput());
  expect(hooks).toEqual(['parent', 'child', 'parent', 'child']);
  expect(host.log_).toEqual([]);
});

it('preserves destroyed owner references even when their entity id is recycled', () => {
  let orphan!: ActorHandle;
  const cls = defineActor('Owner', { components: { root: scene() } });
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 32 },
      init(ctx) {
        const owner = spawnActor(ctx, cls, { position: { x: 0, y: 0, z: 0 }, name: 'owner' });
        orphan = spawnActor(ctx, cls, {
          position: { x: 0, y: 0, z: 0 },
          name: 'orphan',
          owner,
          instigator: owner,
        });
        destroyActor(ctx, owner);
        spawnActor(ctx, cls, { position: { x: 0, y: 0, z: 0 }, name: 'replacement' });
      },
      restore() {
        orphan = actors.named('orphan') as ActorHandle;
      },
    }),
  );
  guest.init(createGameConfig());
  guest.tick(createFrameInput());
  const saved = guest.snapshot();
  guest.restore(saved);
  expect(orphan.owner?.name).toBe('owner');
  expect(orphan.owner?.alive).toBe(false);
  expect(orphan.instigator).toBe(orphan.owner);
  expect(host.log_).toEqual([]);
});

it('preserves recycled entity ids and frame hashes after restoring into a fresh guest', () => {
  function makeGuest() {
    resetActorRegistry();
    const cls = defineActor('Recycled', { components: { root: scene() } });
    const spawned: number[] = [];
    const host = createMockHost();
    const guest = createGuest(
      host,
      defineGame({
        world: { maxEntities: 32 },
        init(ctx) {
          const initial = [];
          for (let i = 0; i < 5; i++)
            initial.push(spawnActor(ctx, cls, { position: { x: i, y: 0, z: 0 } }));
          expect(initial.map((actor) => actor.entity)).toEqual([1, 2, 3, 4, 5]);
          destroyActor(ctx, initial[1]);
          destroyActor(ctx, initial[4]);
        },
        systems: [
          (ctx) => {
            if (ctx.frame > 0)
              spawned.push(spawnActor(ctx, cls, { position: { x: 9, y: 0, z: 0 } }).entity);
          },
        ],
      }),
    );
    guest.init(createGameConfig());
    return { guest, host, spawned };
  }
  const first = makeGuest();
  first.guest.tick(createFrameInput({ frame: 0 }));
  const saved = first.guest.snapshot();
  const expected: number[] = [];
  for (let frame = 1; frame <= 4; frame++)
    expected.push(hashFrameOutput(first.guest.tick(createFrameInput({ frame }))));
  const second = makeGuest();
  second.guest.restore(saved);
  const actual: number[] = [];
  for (let frame = 1; frame <= 4; frame++)
    actual.push(hashFrameOutput(second.guest.tick(createFrameInput({ frame }))));
  expect(second.spawned).toEqual(first.spawned);
  expect(actual).toEqual(expected);
  expect(first.host.log_).toEqual([]);
  expect(second.host.log_).toEqual([]);
});

it('preserves pending init commands and transform rows when restored into a fresh guest before the first actor step', () => {
  function makeGuest() {
    resetActorRegistry();
    const cls = defineActor('Pending', {
      components: { root: scene(), child: scene({ offset: [0, 1, 0] }) },
    });
    const host = createMockHost();
    const guest = createGuest(
      host,
      defineGame({
        world: { maxEntities: 32 },
        init(ctx) {
          spawnActor(ctx, cls, { position: { x: 1, y: 2, z: 3 } });
        },
      }),
    );
    guest.init(createGameConfig());
    return { guest, host };
  }
  const first = makeGuest();
  const saved = first.guest.snapshot();
  const expected = first.guest.tick(createFrameInput());
  const expectedHash = hashFrameOutput(expected);
  const expectedCommands = structuredClone(expected.commands);
  const expectedTransforms = Array.from(expected.transforms);
  expect(expectedCommands.length).toBeGreaterThan(0);
  expect(expectedTransforms.length).toBeGreaterThan(0);
  const second = makeGuest();
  // Consume this guest's init output so restore must supply the saved pending state.
  second.guest.tick(createFrameInput());
  second.guest.restore(saved);
  const actual = second.guest.tick(createFrameInput());
  expect(actual.commands).toEqual(expectedCommands);
  expect(Array.from(actual.transforms)).toEqual(expectedTransforms);
  expect(hashFrameOutput(actual)).toBe(expectedHash);
  expect(first.host.log_).toEqual([]);
  expect(second.host.log_).toEqual([]);
});

it('an older-build snapshot keeps matching props, defaults new ones, drops removed ones', () => {
  const oldClass = defineActor('Migrating', {
    components: { root: scene() },
    props: { score: 0, removed: 'old' },
  });
  let oldActor!: ActorHandle<{ score: number; removed: string }>;
  const old = createGuest(
    createMockHost(),
    defineGame({
      init(ctx) {
        oldActor = spawnActor(ctx, oldClass, { position: { x: 3, y: 0, z: 0 } });
        oldActor.props.score = 42;
      },
      snapshot: () => ({ custom: 'old JSON' }),
    }),
  );
  old.init(createGameConfig());
  const saved = old.snapshot();
  resetActorRegistry();
  defineActor('Migrating', {
    components: { root: scene() },
    props: { score: 0, added: true },
  });
  let custom: unknown;
  const next = createGuest(
    createMockHost(),
    defineGame({
      restore: (value) => {
        custom = value;
      },
    }),
  );
  next.init(createGameConfig());
  const props = () =>
    (
      peekSnapshotHeader(next.snapshot()).user as {
        actors: { rows: { props: object }[] };
      }
    ).actors.rows[0].props;
  // Ordinary restore retains the saved object exactly, including removed keys.
  next.restore(saved);
  expect(props()).toEqual({ score: 42, removed: 'old' });
  next.restoreAcrossBuild(saved);
  expect(props()).toEqual({ score: 42, added: true });
  expect(Transform.x[oldActor.entity]).toBe(3);
  expect(custom).toEqual({ custom: 'old JSON' });
});

it('cross-build restore rejects a kept prop whose typeof changed', () => {
  const cls = defineActor('TypeChange', { components: { root: scene() }, props: { score: 0 } });
  const old = createGuest(
    createMockHost(),
    defineGame({
      init(ctx) {
        spawnActor(ctx, cls, { position: { x: 0, y: 0, z: 0 } });
      },
    }),
  );
  old.init(createGameConfig());
  const saved = old.snapshot();
  resetActorRegistry();
  defineActor('TypeChange', { components: { root: scene() }, props: { score: 'zero' } });
  const next = createGuest(createMockHost(), defineGame({}));
  next.init(createGameConfig());
  expect(() => {
    next.restoreAcrossBuild(saved);
  }).toThrow(
    expect.objectContaining({
      code: 'snapshot-version-mismatch',
      message: 'Actor TypeChange.score changed type',
    }),
  );
});
