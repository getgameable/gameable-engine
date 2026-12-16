import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { defineActor } from '../../registry';
import { scene } from '../../components';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { actors } from '../../query';
import { stepActorAttachments } from '../../attachment';
import { runWorld } from '../world/testHelpers';
import { attachedActor, attachedActorOf } from './attachedActor';

const origin = { x: 0, y: 0, z: 0 };
let ended = 0;
const child = defineActor('AttachedActorTestChild', {
  components: { root: scene() },
  props: { value: 0 },
  construct(self) {
    self.state.initialX = self.position.x;
  },
  endPlay() {
    ended++;
  },
});
const parent = defineActor('AttachedActorTestParent', {
  components: {
    root: scene(),
    child: attachedActor(child.name, { offset: [0, 1, 2], props: { value: 42 } }),
  },
});
it('spawns with component world transform and props, follows parent, and destroys exactly once', () => {
  ended = 0;
  const run = runWorld({
    init(ctx) {
      const self = spawnActor(ctx, parent, { position: { x: 3, y: 0, z: 0 }, yaw: 90 });
      const spawned = attachedActorOf(self, 'child')!;
      expect(spawned.props).toEqual({ value: 42 });
      expect(spawned.owner).toBe(self);
      expect(spawned.position.x).toBeCloseTo(5);
      expect(spawned.position.y).toBeCloseTo(1);
      expect(spawned.state.initialX).toBeCloseTo(5);
      expect(spawned.rotation.y).toBeCloseTo(Math.SQRT1_2);
      self.setPosition(ctx, { x: 10, y: 2, z: 0 });
      stepActorAttachments();
      expect(spawned.position.x).toBeCloseTo(12);
      expect(spawned.position.y).toBeCloseTo(3);
      destroyActor(ctx, self);
      destroyActor(ctx, self);
      destroyActor(ctx, spawned);
      expect(spawned.alive).toBe(false);
      expect(attachedActorOf(self, 'child')).toBeNull();
      expect(ended).toBe(1);
    },
  });
  expect(run.host.log_).toEqual([]);
});
it('child destruction survives parent hook overrides and deferred destruction', () => {
  const derived = defineActor('AttachedActorTestDerived', {
    ...parent.spec,
    tick(self, ctx) {
      destroyActor(ctx, self);
    },
  });
  ended = 0;
  const run = runWorld({
    init(ctx) {
      spawnActor(ctx, derived, { position: origin });
    },
  });
  expect(ended).toBe(1);
  expect(run.host.log_).toEqual([]);
});
it('resolves forward class names at spawn and rejects unknown names', () => {
  expect(() => attachedActor('')).toThrow();
  const forward = defineActor('AttachedActorTestForwardParent', {
    components: { root: scene(), child: attachedActor('AttachedActorTestForwardChild') },
  });
  defineActor('AttachedActorTestForwardChild', { components: { root: scene() } });
  const missing = defineActor('AttachedActorTestMissingParent', {
    components: { root: scene(), child: attachedActor('AttachedActorTestMissing') },
  });
  runWorld({
    init(ctx) {
      expect(
        attachedActorOf(spawnActor(ctx, forward, { position: origin }), 'child'),
      ).not.toBeNull();
      expect(() => spawnActor(ctx, missing, { position: origin })).toThrow(
        /Unknown child actor class/,
      );
    },
  });
});
it('snapshot restore keeps the child link, ownership, attachment and destruction', () => {
  function boot() {
    return runWorld(
      {
        init(ctx) {
          spawnActor(ctx, parent, { position: origin, name: 'parent' });
        },
        systems: [
          (ctx) => {
            const self = actors.named('parent');
            if (ctx.frame === 2 && self) self.setPosition(ctx, { x: 4, y: 0, z: 0 });
            if (self) ctx.hud.set({ child: attachedActorOf(self, 'child')?.entity ?? 0 });
            if (ctx.frame === 3 && self) destroyActor(ctx, self);
          },
        ],
      },
      1,
    );
  }
  const first = boot(),
    saved = first.guest.snapshot();
  const expected = [1, 2, 3, 4].map((frame) =>
    structuredClone(first.guest.tick(createFrameInput({ frame }))),
  );
  const second = boot();
  second.guest.restore(saved);
  const actual = [1, 2, 3, 4].map((frame) =>
    structuredClone(second.guest.tick(createFrameInput({ frame }))),
  );
  expect(actual).toEqual(expected);
  expect(second.host.log_).toEqual([]);
});
