import { afterEach, expect, it, vi } from 'vitest';
import { createTime, pauseFor } from '@gameable/core';
import { startGame } from './start';
vi.mock('./start', () => ({ startGame: vi.fn(() => Promise.resolve()) }));
import {
  defineActor,
  defineGame,
  box,
  spawnActor,
  destroyActor,
  Transform,
  RigidBody,
  actors,
} from '@gameable/sdk';
import type { ActorHandle } from '@gameable/sdk';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
// Load the dev client as an integration-test fixture without adding the plugin
// source tree to the wasm-host TypeScript project.
const clientPath = '../../vite-plugin-gameable/src/directReloadClient';
const { installDirectReloadClient } = (await import(clientPath)) as {
  installDirectReloadClient(hot: {
    send(): void;
    on(event: string, fn: (data: { url: string; message: string }) => void): void;
  }): (url: string) => void;
};
import { createDirectSandbox } from './sandbox';
import { applyOutput } from './apply';
import { vehicleFixture } from './vehicleTestHelpers';

const Actor = defineActor('ReloadTestActor', {
  components: { root: box([0.5, 0.5, 0.5], { body: 'dynamic' }) },
  props: { score: 0 },
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function page(saved?: string) {
  vi.stubGlobal('__gameable', {});
  const target = new EventTarget();
  const storage = new Map<string, string>();
  if (saved) storage.set('gameable:reload:/', saved);
  vi.stubGlobal(
    'window',
    Object.assign(target, {
      location: { href: 'http://localhost/' },
      sessionStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
    }),
  );
  const listeners = new Map<string, (data: { url: string; message: string }) => void>();
  const diagnostics: string[] = [];
  target.addEventListener('gameable:diagnostic', (event) =>
    diagnostics.push((event as CustomEvent<{ code: string }>).detail.code),
  );
  installDirectReloadClient({
    send() {},
    on: (event, fn) => {
      listeners.set(event, fn);
    },
  })('/src/game.ts');
  return {
    storage,
    diagnostics,
    save() {
      listeners.get('gameable:reload-ready')?.({ url: '/src/game.ts', message: '' });
      listeners.get('vite:beforeFullReload')?.({ url: '', message: '' });
      return storage.get('gameable:reload:/')!;
    },
  };
}

it('a good edit keeps player position and score through fresh boot with a real physics body', async () => {
  vi.stubEnv('DEV', true);
  vi.stubEnv('GAMEABLE_DEV_RELOAD', 'true');
  const oldPage = page();
  const oldHost = await vehicleFixture();
  let player!: ActorHandle<{ score: number }>;
  const game = defineGame({
    init(ctx) {
      player = spawnActor(ctx, Actor, { name: 'player', position: { x: 0, y: 2, z: 0 } });
    },
  });
  const old = createDirectSandbox({ mode: 'direct', host: createMockHost(), game });
  try {
    old.init(createGameConfig());
    applyOutput(oldHost.adapter, old.tick(createFrameInput()));
    old.devReload!((output) => {
      applyOutput(oldHost.adapter, output);
    });
    // Feed the host body telemetry back through the normal guest input path.
    const body = RigidBody.handle[player.entity];
    oldHost.adapter.setBodyTransform(
      body,
      { x: 12, y: 3, z: -8 },
      { x: 0, y: 1, z: 0, w: 0 },
      true,
    );
    oldHost.adapter.setBodyVelocity(body, { x: 2, y: 3, z: 4 }, { x: 0, y: 1, z: 0 });
    player.props.score = 42;
    const bodies = new Float32Array(150);
    const count = oldHost.world.readBodies(bodies);
    applyOutput(
      oldHost.adapter,
      old.tick(createFrameInput({ bodies: bodies.subarray(0, count * 15) })),
    );
    const saved = oldPage.save();
    old.shutdown();
    const nextPage = page(saved);
    const nextHost = await vehicleFixture();
    const next = createDirectSandbox({ mode: 'direct', host: createMockHost(), game });
    try {
      next.init(createGameConfig());
      applyOutput(nextHost.adapter, next.tick(createFrameInput()));
      expect(Transform.x[player.entity]).toBe(0);
      next.devReload!((output) => {
        applyOutput(nextHost.adapter, output);
      });
      expect(player.props.score).toBe(42);
      expect(Transform.x[player.entity]).toBe(12);
      const pose = new Float32Array(10);
      expect(nextHost.world.readBodyPose(RigidBody.handle[player.entity], pose, 0)).toBe(true);
      expect(Array.from(pose.subarray(0, 7))).toEqual([12, 3, -8, 0, 1, 0, 0]);
      const restoredBodies = new Float32Array(150);
      nextHost.world.readBodies(restoredBodies);
      expect(Array.from(restoredBodies.subarray(8, 14))).toEqual([2, 3, 4, 0, 1, 0]);
      expect(nextPage.diagnostics).toContain('GAMEABLE_RELOADED');
      expect(next.dead).toBe(false);
    } finally {
      next.shutdown();
      await nextHost.engine.dispose();
    }
  } finally {
    old.shutdown();
    await oldHost.engine.dispose();
  }
});

it('actors spawned during play survive reload and destroyed actors stay destroyed', async () => {
  vi.stubEnv('DEV', true);
  vi.stubEnv('GAMEABLE_DEV_RELOAD', 'true');
  const firstPage = page();
  const firstHost = await vehicleFixture();
  let removed!: ActorHandle;
  let created!: ActorHandle<{ score: number }>;
  let edit = false;
  const restored = { actor: null as ActorHandle | null };
  const game = defineGame({
    init(ctx) {
      spawnActor(ctx, Actor, { name: 'survivor', position: { x: 0, y: 2, z: 0 } });
      removed = spawnActor(ctx, Actor, { name: 'removed', position: { x: 5, y: 2, z: 0 } });
    },
    systems: [
      (ctx) => {
        restored.actor = actors.named('created');
        if (!edit) return;
        edit = false;
        created = spawnActor(ctx, Actor, {
          name: 'created',
          position: { x: 9, y: 4, z: 2 },
          props: { score: 19 },
        });
        destroyActor(ctx, removed);
      },
    ],
  });
  const first = createDirectSandbox({ mode: 'direct', host: createMockHost(), game });
  let saved: string;
  let createdEntity: number;
  let createdBody: number;
  let removedEntity: number;
  let removedBody: number;
  try {
    first.init(createGameConfig());
    applyOutput(firstHost.adapter, first.tick(createFrameInput()));
    first.devReload!((out) => {
      applyOutput(firstHost.adapter, out);
    });
    removedEntity = removed.entity;
    removedBody = RigidBody.handle[removedEntity];
    edit = true;
    applyOutput(firstHost.adapter, first.tick(createFrameInput({ frame: 1 })));
    createdEntity = created.entity;
    createdBody = RigidBody.handle[createdEntity];
    saved = firstPage.save();
  } finally {
    first.shutdown();
    await firstHost.engine.dispose();
  }
  const nextPage = page(saved);
  const nextHost = await vehicleFixture();
  const next = createDirectSandbox({ mode: 'direct', host: createMockHost(), game });
  try {
    next.init(createGameConfig());
    applyOutput(nextHost.adapter, next.tick(createFrameInput()));
    expect(nextHost.adapter.world.entities.has(removedEntity)).toBe(true);
    expect(nextHost.adapter.world.entities.has(createdEntity)).toBe(false);
    next.devReload!((out) => {
      applyOutput(nextHost.adapter, out);
    });
    expect(nextHost.adapter.world.entities.has(removedEntity)).toBe(false);
    expect(nextHost.adapter.world.entities.has(createdEntity)).toBe(true);
    const pose = new Float32Array(7);
    expect(nextHost.world.readBodyPose(removedBody, pose, 0)).toBe(false);
    expect(nextHost.world.readBodyPose(createdBody, pose, 0)).toBe(true);
    expect(Array.from(pose.subarray(0, 3))).toEqual([9, 4, 2]);
    expect(nextPage.diagnostics).toContain('GAMEABLE_RELOADED');
    applyOutput(nextHost.adapter, next.tick(createFrameInput({ frame: 2 })));
    expect(restored.actor?.entity).toBe(createdEntity);
    expect(Transform.x[restored.actor?.entity ?? 0]).toBe(9);
    expect(next.dead).toBe(false);
  } finally {
    next.shutdown();
    await nextHost.engine.dispose();
  }
});

it('paused stays paused, including a pause acquired before any guest telemetry', async () => {
  vi.stubEnv('DEV', true);
  vi.stubEnv('GAMEABLE_DEV_RELOAD', 'true');
  const firstPage = page();
  const oldTime = createTime(1 / 60);
  const oldPause = pauseFor(oldTime);
  vi.stubGlobal('__gameable', { started: true, pause: oldPause });
  const host = await vehicleFixture();
  const game = defineGame({
    init(ctx) {
      spawnActor(ctx, Actor, { position: { x: 1, y: 2, z: 3 } });
    },
  });
  const first = createDirectSandbox({ mode: 'direct', host: createMockHost(), game });
  let saved: string;
  try {
    first.init(createGameConfig());
    applyOutput(host.adapter, first.tick(createFrameInput()));
    first.devReload!((out) => {
      applyOutput(host.adapter, out);
    });
    oldPause.push('menu');
    saved = firstPage.save();
  } finally {
    first.shutdown();
    await host.engine.dispose();
  }
  const nextPage = page(saved);
  const nextTime = createTime(1 / 60);
  const nextPause = pauseFor(nextTime);
  vi.stubGlobal('__gameable', { started: false, pause: nextPause });
  const nextHost = await vehicleFixture();
  const next = createDirectSandbox({ mode: 'direct', host: createMockHost(), game });
  try {
    next.init(createGameConfig());
    applyOutput(nextHost.adapter, next.tick(createFrameInput()));
    next.devReload!((out) => {
      applyOutput(nextHost.adapter, out);
    });
    await vi.waitFor(() => {
      expect(nextPage.diagnostics).toContain('GAMEABLE_RELOADED');
    });
    expect(startGame).toHaveBeenCalledWith({ reason: 'playtest' });
    expect(nextPause.reasons()).toEqual(['menu']);
    expect(nextTime.timeScale).toBe(0);
  } finally {
    next.shutdown();
    await nextHost.engine.dispose();
  }
});

it.each([false, true])(
  'cross-build props migrate by name and typeof (incompatible=%s)',
  async (incompatible) => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('GAMEABLE_DEV_RELOAD', 'true');
    const defaults: Record<string, unknown> = { score: 0, removed: 'old' };
    const cls = defineActor(`ReloadProps${String(incompatible)}`, {
      components: { root: box([0.5, 0.5, 0.5], { body: 'dynamic' }) },
      props: defaults,
    });
    let actor!: ActorHandle<Record<string, unknown>>;
    const game = defineGame({
      init(ctx) {
        actor = spawnActor(ctx, cls, { position: { x: 0, y: 2, z: 0 } });
      },
    });
    const firstPage = page();
    const firstHost = await vehicleFixture();
    const first = createDirectSandbox({ mode: 'direct', host: createMockHost(), game });
    let saved: string;
    try {
      first.init(createGameConfig());
      applyOutput(firstHost.adapter, first.tick(createFrameInput()));
      first.devReload!((out) => {
        applyOutput(firstHost.adapter, out);
      });
      actor.props.score = 42;
      Transform.x[actor.entity] = 12;
      saved = firstPage.save();
    } finally {
      first.shutdown();
      await firstHost.engine.dispose();
    }
    delete defaults.removed;
    defaults.added = true;
    if (incompatible) defaults.score = 'zero';
    const nextPage = page(saved);
    const nextHost = await vehicleFixture();
    const next = createDirectSandbox({ mode: 'direct', host: createMockHost(), game });
    try {
      next.init(createGameConfig());
      applyOutput(nextHost.adapter, next.tick(createFrameInput()));
      expect(() => {
        next.devReload!((out) => {
          applyOutput(nextHost.adapter, out);
        });
      }).not.toThrow();
      expect(actor.props).toEqual({ score: incompatible ? 'zero' : 42, added: true });
      const pose = new Float32Array(7);
      expect(nextHost.world.readBodyPose(RigidBody.handle[actor.entity], pose, 0)).toBe(true);
      expect(pose[0]).toBe(incompatible ? 0 : 12);
      expect(nextPage.diagnostics).toContain(
        incompatible ? 'GAMEABLE_RELOAD_RESTARTED' : 'GAMEABLE_RELOADED',
      );
      expect(next.dead).toBe(false);
    } finally {
      next.shutdown();
      await nextHost.engine.dispose();
    }
  },
);

it('returns to the saved level through the level API after booting the start level', async () => {
  vi.stubEnv('DEV', true);
  vi.stubEnv('GAMEABLE_DEV_RELOAD', 'true');
  let travel = false;
  let current: string | null = null;
  let caveLoads = 0;
  const cls = defineActor('ReloadLevelActor', {
    components: { root: box([0.5, 0.5, 0.5], { body: 'dynamic' }) },
    construct(self) {
      if (self.name === 'cave') caveLoads++;
    },
  });
  const game = defineGame({
    levels: {
      start: { format: 1, actors: [{ class: cls.name, name: 'start', position: [0, 2, 0] }] },
      cave: { format: 1, actors: [{ class: cls.name, name: 'cave', position: [9, 2, 0] }] },
    },
    systems: [
      (ctx) => {
        if (travel) {
          travel = false;
          ctx.levels.load(ctx, 'cave');
        }
        current = ctx.levels.current;
      },
    ],
  });
  const firstPage = page();
  const firstHost = await vehicleFixture();
  const first = createDirectSandbox({ mode: 'direct', host: createMockHost(), game });
  let saved: string;
  try {
    first.init(createGameConfig());
    applyOutput(firstHost.adapter, first.tick(createFrameInput()));
    first.devReload!((out) => {
      applyOutput(firstHost.adapter, out);
    });
    travel = true;
    applyOutput(firstHost.adapter, first.tick(createFrameInput({ frame: 1 })));
    saved = firstPage.save();
  } finally {
    first.shutdown();
    await firstHost.engine.dispose();
  }
  const nextPage = page(saved);
  const nextHost = await vehicleFixture();
  const next = createDirectSandbox({ mode: 'direct', host: createMockHost(), game });
  try {
    next.init(createGameConfig());
    applyOutput(nextHost.adapter, next.tick(createFrameInput()));
    expect(current).toBe('start');
    const loads = caveLoads;
    next.devReload!((out) => {
      applyOutput(nextHost.adapter, out);
    });
    expect(caveLoads).toBeGreaterThan(loads);
    applyOutput(nextHost.adapter, next.tick(createFrameInput({ frame: 2 })));
    expect(current).toBe('cave');
    expect(nextPage.diagnostics).toContain('GAMEABLE_RELOADED');
    expect(nextHost.adapter.world.entities.size).toBe(1);
    expect([...nextHost.adapter.world.entities.values()][0].position[0]).toBe(9);
  } finally {
    next.shutdown();
    await nextHost.engine.dispose();
  }
});

it.each(['construction', 'host application', 'Play handler'])(
  'a %s exception leaves the fresh actors and bodies intact without blocking boot',
  async (failure) => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('GAMEABLE_DEV_RELOAD', 'true');
    let add = false;
    let broken = false;
    const extra = defineActor(`ReloadBrokenConstruction${failure}`, {
      components: { root: box([0.5, 0.5, 0.5], { body: 'dynamic' }) },
      construct() {
        if (broken) throw new Error('changed constructor');
      },
    });
    const game = defineGame({
      init(ctx) {
        spawnActor(ctx, Actor, { name: 'fresh', position: { x: 0, y: 2, z: 0 } });
      },
      systems: [
        (ctx) => {
          if (add) {
            add = false;
            spawnActor(ctx, extra, { name: 'extra', position: { x: 8, y: 2, z: 0 } });
          }
        },
      ],
    });
    const firstPage = page();
    const firstHost = await vehicleFixture();
    const first = createDirectSandbox({ mode: 'direct', host: createMockHost(), game });
    let saved: string;
    try {
      first.init(createGameConfig());
      applyOutput(firstHost.adapter, first.tick(createFrameInput()));
      first.devReload!((out) => {
        applyOutput(firstHost.adapter, out);
      });
      add = true;
      applyOutput(firstHost.adapter, first.tick(createFrameInput({ frame: 1 })));
      if (failure === 'Play handler') vi.stubGlobal('__gameable', { started: true });
      saved = firstPage.save();
    } finally {
      first.shutdown();
      await firstHost.engine.dispose();
    }
    broken = failure === 'construction';
    const nextPage = page(saved);
    const nextHost = await vehicleFixture();
    const next = createDirectSandbox({ mode: 'direct', host: createMockHost(), game });
    try {
      next.init(createGameConfig());
      applyOutput(nextHost.adapter, next.tick(createFrameInput()));
      if (failure === 'Play handler')
        vi.mocked(startGame).mockRejectedValueOnce(new Error('Play failed'));
      let failed = false;
      expect(() => {
        next.devReload!((out) => {
          applyOutput(nextHost.adapter, out);
          if (failure === 'host application' && !failed) {
            failed = true;
            throw new Error('host failed after applying commands');
          }
        });
      }).not.toThrow();
      await vi.waitFor(() => {
        expect(nextPage.diagnostics).toContain('GAMEABLE_RELOAD_RESTARTED');
      });
      expect(nextHost.adapter.world.entities.size).toBe(1);
      expect(nextHost.adapter.world.entities.has(1)).toBe(true);
      const pose = new Float32Array(7);
      expect(nextHost.world.readBodyPose(1, pose, 0)).toBe(true);
      expect(nextHost.world.readBodyPose(2, pose, 0)).toBe(false);
      applyOutput(nextHost.adapter, next.tick(createFrameInput({ frame: 2 })));
      expect(next.dead).toBe(false);
    } finally {
      next.shutdown();
      await nextHost.engine.dispose();
    }
  },
);
