import { beforeEach, expect, it } from 'vitest';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
import { defineGame, type GameContext } from '../defineGame';
import { entityExists, Transform } from '../ecs';
import { resetPrefabRegistry } from '../prefab';
import { createGuest } from '../runtime';
import { scene, sphere } from './components';
import { destroyActor } from './lifecycle';
import { defineActor, resetActorRegistry } from './registry';
import { spawnActor } from './spawn';
import { afterActorSteps, afterAttachmentSteps } from './stepHooks';
import type { ActorHandle } from './types';

const origin = { x: 0, y: 0, z: 0 };

beforeEach(() => {
  resetActorRegistry();
  resetPrefabRegistry();
});

function boot(init: (ctx: GameContext) => void, role: 'solo' | 'client' = 'solo') {
  const host = createMockHost();
  let systems = 0;
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 64 },
      init,
      systems: [
        () => {
          systems++;
        },
      ],
    }),
  );
  guest.init(
    createGameConfig({
      options:
        role === 'client'
          ? JSON.stringify({ net: { role, localPlayer: 0, maxPlayers: 2 } })
          : undefined,
    }),
  );
  return {
    host,
    guest,
    get systems() {
      return systems;
    },
    step(frame = 0) {
      return guest.tick(createFrameInput({ frame }));
    },
  };
}

it('one throwing actor does not stop later actors ticking in the same frame', () => {
  const events: string[] = [];
  const broken = defineActor('Broken', {
    components: { root: scene() },
    tick() {
      events.push('broken');
      const err = new TypeError('bad target');
      err.stack = 'TypeError: bad target\n    at tick (game.ts:12:3)';
      throw err;
    },
  });
  const healthy = defineActor('Healthy', {
    components: { root: scene() },
    tick() {
      events.push('healthy');
    },
  });
  let actor!: ActorHandle;
  const env = boot((ctx) => {
    actor = spawnActor(ctx, broken, { position: origin, name: 'trouble' });
    spawnActor(ctx, healthy, { position: origin });
  });
  env.step();
  expect(events).toEqual(['broken', 'healthy']);
  expect(env.systems).toBe(1);
  expect(env.host.log_).toEqual([
    {
      level: 'error',
      msg: `actor Broken "trouble" (entity ${String(actor.entity)}) tick threw: TypeError: bad target\n  at tick (game.ts:12:3)`,
    },
  ]);
});

it('a throwing beginPlay does not stop other actors beginning play', () => {
  const events: string[] = [];
  const broken = defineActor('BrokenBegin', {
    components: { root: scene() },
    beginPlay() {
      events.push('broken begin');
      throw new Error('begin failed');
    },
    tick() {
      events.push('broken tick');
    },
  });
  const healthy = defineActor('HealthyBegin', {
    components: { root: scene() },
    beginPlay() {
      events.push('healthy begin');
    },
    tick() {
      events.push('healthy tick');
    },
  });
  const env = boot((ctx) => {
    spawnActor(ctx, broken, { position: origin });
    spawnActor(ctx, healthy, { position: origin });
  });
  env.step();
  env.step(1);
  expect(events).toEqual([
    'broken begin',
    'healthy begin',
    'broken tick',
    'healthy tick',
    'broken tick',
    'healthy tick',
  ]);
  expect(env.host.log_).toHaveLength(1);
  expect(env.host.log_[0].msg).toContain('beginPlay threw: Error: begin failed');
});

it('an actor that throws 8 ticks in a row is quarantined, logged once, and no longer ticks', () => {
  let ticks = 0,
    components = 0,
    healthyTicks = 0;
  let actor!: ActorHandle;
  const broken = defineActor('AlwaysBroken', {
    components: {
      root: {
        ...sphere([1], { body: 'dynamic' }),
        step() {
          components++;
        },
      },
    },
    tick() {
      ticks++;
      throw new Error('still broken');
    },
  });
  const healthy = defineActor('StillHealthy', {
    components: { root: scene() },
    tick() {
      healthyTicks++;
    },
  });
  const env = boot((ctx) => {
    actor = spawnActor(ctx, broken, { position: origin, name: 'repeat' });
    spawnActor(ctx, healthy, { position: origin });
  });
  expect(actor.quarantined).toBe(false);
  for (let frame = 0; frame < 7; frame++) env.step(frame);
  expect(actor.quarantined).toBe(false);
  env.step(7);
  expect(actor.quarantined).toBe(true);
  for (let frame = 8; frame < 12; frame++) {
    const output = env.step(frame);
    expect(output.commands.some((c) => c.tag === 'despawn' || c.tag === 'remove-body')).toBe(false);
  }
  expect(ticks).toBe(8);
  expect(components).toBe(8);
  expect(healthyTicks).toBe(12);
  expect(env.systems).toBe(12);
  expect(env.guest.dead).toBe(false);
  expect(env.guest.state.failures).toBe(0);
  expect(actor.alive).toBe(true);
  expect(entityExists(env.guest.state.world, actor.entity)).toBe(true);
  expect(env.host.log_.filter((line) => line.msg.startsWith('GAMEABLE_ACTOR_QUARANTINED'))).toEqual(
    [
      {
        level: 'error',
        msg: `GAMEABLE_ACTOR_QUARANTINED AlwaysBroken "repeat" (entity ${String(actor.entity)}): threw 8 ticks in a row; it no longer ticks`,
      },
    ],
  );
  expect(env.host.log_).toHaveLength(9);
});

it('a tick without a throw resets the consecutive count', () => {
  let ticks = 0;
  let actor!: ActorHandle;
  const broken = defineActor('SometimesBroken', {
    components: { root: scene() },
    tick() {
      ticks++;
      if (ticks !== 8) throw new Error('intermittent');
    },
  });
  const env = boot((ctx) => {
    actor = spawnActor(ctx, broken, { position: origin });
  });
  for (let frame = 0; frame < 15; frame++) env.step(frame);
  expect(actor.quarantined).toBe(false);
  env.step(15);
  expect(actor.quarantined).toBe(true);
  expect(ticks).toBe(16);
});

it('guards each component step and counts multiple callback throws as one failing tick', () => {
  const events: string[] = [];
  let actor!: ActorHandle;
  const broken = defineActor('BrokenComponents', {
    components: {
      root: {
        ...scene(),
        step() {
          events.push('root');
          throw new Error('root failed');
        },
      },
      child: {
        ...scene(),
        step() {
          events.push('child');
          throw new Error('child failed');
        },
      },
    },
    beginPlay() {
      throw new Error('begin failed');
    },
    tick() {
      events.push('tick');
      throw new Error('tick failed');
    },
  });
  const env = boot((ctx) => {
    actor = spawnActor(ctx, broken, { position: origin });
  });
  for (let frame = 0; frame < 7; frame++) env.step(frame);
  expect(actor.quarantined).toBe(false);
  env.step(7);
  env.step(8);
  expect(actor.quarantined).toBe(true);
  expect(events).toEqual(Array.from({ length: 8 }, () => ['root', 'child', 'tick']).flat());
  expect(env.host.log_[0].msg).toContain('actor BrokenComponents "1"');
  expect(env.host.log_[1].msg).toContain('component root step threw: Error: root failed');
  expect(env.host.log_[2].msg).toContain('component child step threw: Error: child failed');
});

it('guards clientTick and quarantines failing client actors without stopping other clients', () => {
  let calls = 0,
    healthyCalls = 0;
  let actor!: ActorHandle;
  const broken = defineActor('BrokenClient', {
    components: { root: scene() },
    clientTick() {
      calls++;
      throw new Error('client failed');
    },
  });
  const healthy = defineActor('HealthyClient', {
    components: { root: scene() },
    clientTick() {
      healthyCalls++;
    },
  });
  const env = boot((ctx) => {
    actor = spawnActor(ctx, broken, { position: origin });
    spawnActor(ctx, healthy, { position: origin });
  }, 'client');
  for (let frame = 0; frame < 10; frame++) env.step(frame);
  expect(calls).toBe(8);
  expect(healthyCalls).toBe(10);
  expect(actor.quarantined).toBe(true);
  expect(env.host.log_[0].msg).toContain('clientTick threw: Error: client failed');
  expect(env.guest.dead).toBe(false);
});

it('continues attachments, overlaps, deferred removals and after-steps after a callback throws', () => {
  let overlap = 0,
    attachmentSteps = 0,
    afterSteps = 0;
  let brokenActor!: ActorHandle, removedActor!: ActorHandle;
  const broken = defineActor('MoveThenThrow', {
    components: { root: scene(), child: scene({ offset: [1, 0, 0] }) },
    tick(self, ctx) {
      self.setPosition(ctx, { x: 2, y: 0, z: 0 });
      destroyActor(ctx, removedActor);
      throw new Error('after move');
    },
  });
  const target = defineActor('OverlapTarget', { components: { root: scene() }, overlaps: true });
  const volume = defineActor('Volume', {
    components: { root: sphere([5], { collision: 'overlap' }) },
    onBeginOverlap() {
      overlap++;
    },
  });
  const env = boot((ctx) => {
    brokenActor = spawnActor(ctx, broken, { position: origin });
    removedActor = spawnActor(ctx, target, { position: origin });
    spawnActor(ctx, target, { position: origin });
    spawnActor(ctx, volume, { position: origin });
  });
  const attachmentHook = () => {
    attachmentSteps++;
  };
  const afterHook = () => {
    afterSteps++;
  };
  afterAttachmentSteps.push(attachmentHook);
  afterActorSteps.push(afterHook);
  try {
    env.step();
  } finally {
    afterAttachmentSteps.splice(afterAttachmentSteps.indexOf(attachmentHook), 1);
    afterActorSteps.splice(afterActorSteps.indexOf(afterHook), 1);
  }
  expect(Transform.x[brokenActor.component('child')]).toBe(3);
  expect(overlap).toBeGreaterThan(0);
  expect(removedActor.alive).toBe(false);
  expect(attachmentSteps).toBe(1);
  expect(afterSteps).toBe(1);
});
