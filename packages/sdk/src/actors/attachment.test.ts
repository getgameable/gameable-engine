import { beforeEach, expect, it } from 'vitest';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
import { defineGame } from '../defineGame';
import { Transform as T, RigidBody } from '../ecs';
import { createGuest } from '../runtime';
import { defineActor, resetActorRegistry } from './registry';
import { scene, box, mesh } from './components';
import { spawnActor } from './spawn';
import { attach, detach } from './attachment';
import { destroyActor } from './lifecycle';
import type { ActorHandle } from './types';

beforeEach(resetActorRegistry);
it('composes multilevel local transforms and actor attachments after user systems, without set-parent', () => {
  let parent!: ActorHandle, child!: ActorHandle;
  const cls = defineActor('Rig', {
    components: {
      root: scene({ scale: [2, 2, 2] }),
      tip: mesh('crate', { attach: 'middle', offset: [0, 0, 1] }),
      middle: box([1, 1, 1], { body: 'kinematic', offset: [1, 0, 0] }),
    },
  });
  const host = createMockHost({ assets: ['crate'] });
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 32 },
      init(c) {
        // Spawn child first: parent must still be composed before this child.
        child = spawnActor(c, cls, { position: { x: 0, y: 0, z: 0 } });
        parent = spawnActor(c, cls, { position: { x: 10, y: 0, z: 0 }, yaw: 90 });
        attach(c, child, parent, { offset: [0, 0, 2] });
        expect(() => {
          attach(c, parent, child);
        }).toThrow('cycle');
      },
      systems: [
        () => {
          T.x[parent.entity] = 20;
        },
      ],
    }),
  );
  guest.init(createGameConfig());
  const out = guest.tick(createFrameInput());
  expect(T.x[child.entity]).toBeCloseTo(24);
  expect(T.z[child.entity]).toBeCloseTo(0);
  expect(T.x[child.component('middle')]).toBeCloseTo(24);
  expect(T.z[child.component('middle')]).toBeCloseTo(-2);
  expect(T.x[child.component('tip')]).toBeCloseTo(26);
  expect(T.z[child.component('tip')]).toBeCloseTo(-2);
  expect(out.commands.some((c) => c.tag === 'set-parent')).toBe(false);
  expect(out.commands.some((c) => c.tag === 'set-body-transform' && c.val.teleport)).toBe(true);
  // Detach through a guest system so command facades have an active runtime.
  const saved = guest.snapshot();
  expect(saved.length).toBeGreaterThan(0);
  expect(host.log_).toEqual([]);
});
it('detaches preserving world pose and destroys a parent without destroying attached actors', () => {
  let parent!: ActorHandle, child!: ActorHandle;
  const cls = defineActor('Marker', { components: { root: scene() } });
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 32 },
      init(ctx) {
        parent = spawnActor(ctx, cls, { position: { x: 10, y: 0, z: 0 } });
        child = spawnActor(ctx, cls, { position: { x: 0, y: 0, z: 0 } });
        attach(ctx, child, parent, { offset: [1, 0, 0] });
        detach(ctx, child);
        parent.setPosition(ctx, { x: 20, y: 0, z: 0 });
        expect(child.position.x).toBe(11);
        attach(ctx, child, parent, { offset: [2, 0, 0] });
        destroyActor(ctx, parent);
      },
    }),
  );
  guest.init(createGameConfig());
  guest.tick(createFrameInput());
  expect(parent.alive).toBe(false);
  expect(child.alive).toBe(true);
  expect(child.position.x).toBe(22);
  expect(host.log_).toEqual([]);
});
it('follows host-ingested dynamic root rows and built-in velocity before actor hooks', () => {
  let actor!: ActorHandle;
  let seen = 0;
  const cls = defineActor('Dynamic', {
    components: { root: box([1, 1, 1], { body: 'dynamic' }), child: scene({ offset: [0, 2, 0] }) },
    tick(self) {
      seen = self.position.x;
    },
  });
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 32 },
      init(ctx) {
        actor = spawnActor(ctx, cls, { position: { x: 0, y: 0, z: 0 } });
      },
    }),
  );
  guest.init(createGameConfig());
  const body = RigidBody.handle[actor.entity];
  const rows = new Float32Array(15);
  rows[0] = body;
  rows[1] = 5;
  rows[2] = 3;
  rows[7] = 1;
  guest.tick(createFrameInput({ bodies: rows }));
  expect(seen).toBe(5);
  expect(T.y[actor.component('child')]).toBe(5);
  expect(host.log_).toEqual([]);
});
it('setters move the root body and attachments; explicit quaternion takes precedence over yaw', () => {
  let actor!: ActorHandle;
  const cls = defineActor('Move', {
    components: { root: box([1, 1, 1]), child: scene({ offset: [0, 1, 0] }) },
  });
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 32 },
      init(ctx) {
        actor = spawnActor(ctx, cls, {
          position: { x: 0, y: 0, z: 0 },
          yaw: 90,
          rotation: { x: 0, y: 0, z: 0, w: 1 },
        });
        expect(actor.rotation.y).toBe(0);
      },
      systems: [
        (ctx) => {
          actor.setPosition(ctx, { x: 2, y: 3, z: 4 });
          actor.setRotation(ctx, { x: 0, y: 1, z: 0, w: 0 });
        },
      ],
    }),
  );
  guest.init(createGameConfig());
  const out = guest.tick(createFrameInput());
  expect(actor.position).toEqual({ x: 2, y: 3, z: 4 });
  expect(T.y[actor.component('child')]).toBe(4);
  expect(out.commands.filter((c) => c.tag === 'set-body-transform')).not.toHaveLength(0);
  expect(host.log_).toEqual([]);
});
