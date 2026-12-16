import { describe, expect, it, vi } from 'vitest';

import { KEY_WORDS, defineGame, keyIndex, prefab, writeKeyBit } from '@gameable/sdk';
import type { HostApi, InputMods, MouseState, RayHit } from '@gameable/sdk';

import { NullEngineAdapter } from './adapter/EngineAdapter';
import { applyOutput } from './apply';
import { createInputEncoder } from './encode-input';
import { hostBindings } from './host-bindings';
import { createDirectSandbox, createSandbox } from './sandbox';
import { minimalWasi } from './wasi-stubs';

const HIT: RayHit = {
  body: 3,
  entity: 3,
  point: { x: 0, y: 0, z: -4 },
  normal: { x: 0, y: 0, z: 1 },
  distance: 4,
};

/**
 * A host that logs, resolves anything, and always hits.
 *
 * @returns The host plus its recorded log lines.
 */
function makeHost(): { host: HostApi; lines: string[] } {
  const lines: string[] = [];
  const ids = new Map<string, number>();
  let next = 1;
  return {
    lines,
    host: {
      log: (level, msg) => {
        lines.push(`${level}: ${msg}`);
      },
      seed: () => 4242,
      nowMs: () => 0,
      raycast: () => HIT,
      raycastBatch: (rays) => rays.map(() => HIT),
      shapeCast: () => null,
      overlapShape: () => [],
      jointValue: () => null,
      overlapSphere: () => [],
      resolveId: (name) => {
        let id = ids.get(name);
        if (id === undefined) {
          id = next;
          next += 1;
          ids.set(name, id);
        }
        return id;
      },
      describe: () => undefined,
    },
  };
}

const Target = prefab({
  asset: 'target',
  body: { shape: 'box', dims: [0.5, 0.5, 0.5], kind: 'dynamic', mass: 5 },
});

const game = defineGame({
  assets: ['target'],
  spawns: [{ prefab: Target, position: [0, 1, -4] }],
  systems: [
    (ctx) => {
      if (ctx.input.isDown('W')) ctx.physics.applyImpulse(1, 0, 0, -1);
      ctx.hud.set({ frame: Math.floor(ctx.frame / 30) });
    },
  ],
});

/**
 * The neutral input snapshot the encoder takes.
 *
 * @returns A fresh snapshot.
 */
function snapshot(): {
  down: Uint32Array;
  pressed: Uint32Array;
  released: Uint32Array;
  mods: InputMods;
  mouse: MouseState;
  focused: boolean;
} {
  return {
    down: new Uint32Array(KEY_WORDS),
    pressed: new Uint32Array(KEY_WORDS),
    released: new Uint32Array(KEY_WORDS),
    mods: { shift: false, ctrl: false, alt: false, meta: false, capsLock: false, numLock: false },
    mouse: {
      x: 0,
      y: 0,
      dx: 0,
      dy: 0,
      wheel: 0,
      buttons: 0,
      pressed: 0,
      released: 0,
      locked: true,
    },
    focused: true,
  };
}

describe('createDirectSandbox', () => {
  it('runs a game and applies its output to an adapter', () => {
    const { host } = makeHost();
    const adapter = NullEngineAdapter();
    const sandbox = createDirectSandbox({ mode: 'direct', game, host });
    expect(sandbox.mode).toBe('direct');

    sandbox.init({
      seed: 4242n,
      fixedHz: 60,
      viewportWidth: 800,
      viewportHeight: 600,
      devMode: true,
      options: undefined,
    });

    const encoder = createInputEncoder(64);
    const state = snapshot();
    writeKeyBit(state.down, keyIndex('W'), true);

    for (let frame = 0; frame < 5; frame += 1) {
      const input = encoder.encode({
        frame,
        dt: 1 / 60,
        elapsed: frame / 60,
        inputState: state,
        bodies: new Float32Array(15),
        bodyCount: 0,
      });
      applyOutput(adapter, sandbox.tick(input));
    }

    expect(sandbox.dead).toBe(false);
    expect(adapter.by('spawn')).toHaveLength(1);
    expect(adapter.by('addBody')).toHaveLength(1);
    expect(adapter.by('applyImpulse')).toHaveLength(5);
    expect(adapter.by('applyTransforms')).toHaveLength(5);
    // The HUD only crosses on the frames it changed.
    expect(adapter.by('setHud').filter((c) => c.args[0] !== undefined)).toHaveLength(1);
  });

  it('latches dead on a failing call and returns a safe frame', () => {
    const { host, lines } = makeHost();
    const broken = defineGame({
      init: () => {
        throw new Error('nope');
      },
    });
    const sandbox = createDirectSandbox({ mode: 'direct', game: broken, host });
    expect(() => {
      sandbox.init({
        seed: 1n,
        fixedHz: 60,
        viewportWidth: 1,
        viewportHeight: 1,
        devMode: false,
        options: undefined,
      });
    }).toThrow(/init failed/);
    expect(sandbox.dead).toBe(true);
    expect(sandbox.error?.message).toMatch(/init-failed/);
    expect(lines.some((l) => l.includes('sandbox is dead'))).toBe(true);

    const out = sandbox.tick({
      frame: 0n,
      dt: 1 / 60,
      elapsed: 0,
      input: {
        keys: {
          down: new Uint32Array(KEY_WORDS),
          pressed: new Uint32Array(KEY_WORDS),
          released: new Uint32Array(KEY_WORDS),
        },
        mods: snapshot().mods,
        mouse: snapshot().mouse,
        gamepads: [],
        focused: true,
      },
      bodies: new Float32Array(0),
      contacts: [],
      events: [],
      players: [],
    });
    expect(out.transforms).toHaveLength(12);
    expect(out.commands).toHaveLength(0);
  });
});

describe('createSandbox', () => {
  it('returns a direct sandbox when asked for one', async () => {
    const { host } = makeHost();
    const sandbox = await createSandbox({ mode: 'direct', game, host });
    expect(sandbox.mode).toBe('direct');
  });

  it('refuses a wasm sandbox with neither module nor instantiate', async () => {
    const { host } = makeHost();
    await expect(
      createSandbox({
        mode: 'wasm',
        getCoreBytes: () => Promise.reject(new Error('unused core bytes')),
        getCoreModule: () => Promise.reject(new Error('unused')),
        host,
      }),
    ).rejects.toThrow(/guestModuleUrl or instantiate/);
  });

  it('hands the component an unversioned import object', async () => {
    const { host } = makeHost();
    let seenImports: Record<string, unknown> = {};
    const sandbox = await createSandbox({
      mode: 'wasm',
      getCoreBytes: () => Promise.reject(new Error('unused core bytes')),
      getCoreModule: () => Promise.reject(new Error('unused')),
      host,
      instantiate: (_getCore, imports) => {
        seenImports = imports;
        return Promise.resolve({
          'gameable:engine/game@0.2.0': {
            init: () => undefined,
            tick: () => ({
              transforms: new Float32Array(12),
              commands: [],
              localCommands: [],
              camera: {
                mode: 'free' as const,
                projection: 'perspective' as const,
                position: { x: 0, y: 0, z: 0 },
                rotation: { x: 0, y: 0, z: 0, w: 1 },
                target: undefined,
                fovYDeg: 60,
                near: 0.1,
                far: 1000,
                follow: undefined,
                armLength: 0,
                offset: { x: 0, y: 0, z: 0 },
              },
              hud: undefined,
            }),
            shutdown: () => undefined,
            snapshot: () => new Uint8Array(0),
            restore: () => undefined,
          },
        });
      },
    });

    expect(sandbox.mode).toBe('wasm');
    expect(Object.keys(seenImports)).toContain('gameable:engine/env');
    expect(Object.keys(seenImports)).toContain('gameable:engine/physics-query');
    expect(Object.keys(seenImports)).toContain('gameable:engine/assets');
    expect(Object.keys(seenImports)).toContain('wasi:clocks/monotonic-clock');
    // Versioned keys would be silently ignored by jco; make sure we emit none.
    expect(Object.keys(seenImports).some((k) => k.includes('@0.'))).toBe(false);
  });
});

describe('hostBindings', () => {
  it('lowers seed to a bigint and option returns to undefined', () => {
    const { host } = makeHost();
    const bindings = hostBindings(host);
    expect(bindings['gameable:engine/env'].seed()).toBe(4242n);
    expect(bindings['gameable:engine/assets'].describe(1)).toBeUndefined();
    expect(bindings['gameable:engine/assets'].resolveId('x')).toBe(1);
    expect(
      bindings['gameable:engine/physics-query'].raycast(
        { x: 0, y: 0, z: 0 },
        { x: 0, y: 0, z: -1 },
        10,
        { layers: {}, solidOnly: true },
      ),
    ).toBe(HIT);
  });
});

describe('minimalWasi', () => {
  it('covers every interface a componentize-qjs guest imports', () => {
    const wasi = minimalWasi();
    // 18 today; `jco transpile` lists exactly these in dist/guest/interfaces.
    expect(Object.keys(wasi)).toHaveLength(18);
    expect(Object.keys(wasi).every((k) => k.startsWith('wasi:'))).toBe(true);
  });

  it('provides a working stderr stream and monotonic clock', () => {
    const written: string[] = [];
    const wasi = minimalWasi({
      stderr: (bytes) => written.push(new TextDecoder().decode(bytes)),
      monotonicNs: () => 7n,
    });
    const stderrFactory = wasi['wasi:cli/stderr'] as { getStderr: () => Record<string, unknown> };
    const stream = stderrFactory.getStderr();
    expect(typeof stream.checkWrite).toBe('function');
    expect(typeof stream.write).toBe('function');
    expect(typeof stream.blockingWrite).toBe('function');
    expect(typeof stream.blockingWriteAndFlush).toBe('function');
    expect(typeof stream.flush).toBe('function');
    expect(typeof stream.blockingFlush).toBe('function');
    expect(typeof stream.subscribe).toBe('function');

    (stream.blockingWriteAndFlush as (b: Uint8Array) => void)(
      new TextEncoder().encode('trap: bang'),
    );
    expect(written).toEqual(['trap: bang']);

    const clock = wasi['wasi:clocks/monotonic-clock'] as { now: () => bigint };
    expect(clock.now()).toBe(7n);
  });

  it('throws loudly for an interface a guest is not expected to need', () => {
    const wasi = minimalWasi();
    const exit = wasi['wasi:cli/exit'] as { exit: () => never };
    expect(() => exit.exit()).toThrow(/not expected to need it/);
  });
});

it('maps both compiled guard logs and the dying sandbox error after a lazy fetch', async () => {
  const { host, lines } = makeHost();
  const fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: () => ({ version: 3, sources: ['../src/game.ts'], mappings: 'AAAA;;WAMI' }),
  });
  vi.stubGlobal('fetch', fetch);
  try {
    const sandbox = await createSandbox({
      mode: 'wasm',
      guestModuleUrl: 'https://example.test/guest/game.js',
      host,
      getCoreModule: () => Promise.reject(new Error('unused')),
      instantiate: (_getCore, imports) =>
        Promise.resolve({
          'gameable:engine/game@0.2.0': {
            init() {
              const env = imports['gameable:engine/env'] as {
                log(level: string, message: string): void;
              };
              env.log('error', 'update threw: Error: probe\n    at update (/entry.ts:3:12)');
              const error = new Error('probe');
              error.stack = 'Error: probe\n    at init (/entry.ts:3:12)';
              throw error;
            },
          },
        }),
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(() => {
      sandbox.init({
        seed: 1n,
        fixedHz: 60,
        viewportWidth: 800,
        viewportHeight: 600,
        devMode: true,
        options: undefined,
      });
    }).toThrow('probe');
    expect(sandbox.dead).toBe(true);
    await vi.waitFor(() => {
      expect(sandbox.error?.stack).toContain('src/game.ts:7:5');
    });
    expect(
      lines.some((line) => line.includes('update threw:') && line.includes('src/game.ts:7:5')),
    ).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

// These tests assert the documented contract, not the current implementation.
describe('sandbox public promises', () => {
  it.each(['init', 'snapshot', 'restore'] as const)(
    'does not re-enter a poisoned guest through %s',
    async (method) => {
      const { host } = makeHost();
      const guest = {
        init: vi.fn(),
        tick: vi.fn(() => {
          throw new Error('guest trap');
        }),
        snapshot: vi.fn(() => new Uint8Array()),
        restore: vi.fn(),
        shutdown: vi.fn(),
      };
      const sandbox = await createSandbox({
        mode: 'wasm',
        host,
        memoryLimitBytes: null,
        getCoreModule: () => Promise.reject(new Error('unused')),
        instantiate: () => Promise.resolve({ 'gameable:engine/game@0.2.0': guest }),
      });
      const config = { seed: 1n, fixedHz: 60, viewportWidth: 1, viewportHeight: 1, devMode: true };
      sandbox.init(config);
      const saved = sandbox.snapshot();
      const input = createInputEncoder(1).encode({
        frame: 0,
        dt: 1 / 60,
        elapsed: 0,
        inputState: snapshot(),
        bodies: new Float32Array(),
        bodyCount: 0,
      });
      sandbox.tick(input);
      expect(sandbox.dead).toBe(true);
      const before = guest[method].mock.calls.length;
      try {
        if (method === 'init') sandbox.init(config);
        else if (method === 'snapshot') sandbox.snapshot();
        else sandbox.restore(saved);
      } catch {
        /* Refusing the call is allowed; entering the guest is not. */
      }
      expect(guest[method].mock.calls).toHaveLength(before);
    },
  );

  it.fails('requires raw core bytes while the default memory cap applies', async () => {
    const { host } = makeHost();
    // engine promise broken: the default 512 MiB cap accepts a compiled-only loader.
    await expect(
      createSandbox({
        mode: 'wasm',
        host,
        getCoreModule: () => Promise.reject(new Error('unused')),
        instantiate: () =>
          Promise.resolve({
            'gameable:engine/game@0.2.0': {
              init() {},
              tick() {
                throw new Error('unused');
              },
              shutdown() {},
              snapshot: () => new Uint8Array(),
              restore() {},
            },
          }),
      }),
    ).rejects.toThrow(/getCoreBytes/);
  });
});

it('loads a guestModuleUrl dynamically and asks for relative core paths', async () => {
  const { host } = makeHost();
  const module = await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
  const core = vi.fn(() => Promise.resolve(module));
  const source = `export async function instantiate(getCore) {
    await getCore('game.core.wasm');
    return { 'gameable:engine/game@0.2.0': {
      init() {}, tick() {}, shutdown() {},
      snapshot() { return new Uint8Array([7]); }, restore() {}
    } };
  }`;
  const url = new URL(`data:text/javascript,${encodeURIComponent(source)}`);
  const sandbox = await createSandbox({
    mode: 'wasm',
    host,
    guestModuleUrl: url,
    getCoreModule: core,
    memoryLimitBytes: null,
  });
  expect(sandbox.mode).toBe('wasm');
  expect(core).toHaveBeenCalledExactlyOnceWith('game.core.wasm');
  expect(sandbox.snapshot()).toEqual(new Uint8Array([7]));
  sandbox.shutdown();
});

it('snapshots and restores a direct guest state from the same build', () => {
  const { host } = makeHost();
  const sandbox = createDirectSandbox({ mode: 'direct', host, game });
  const config = { seed: 1n, fixedHz: 60, viewportWidth: 1, viewportHeight: 1, devMode: true };
  sandbox.init(config);
  const encode = createInputEncoder(1);
  const args = {
    frame: 0,
    dt: 1 / 60,
    elapsed: 0,
    inputState: snapshot(),
    bodies: new Float32Array(),
    bodyCount: 0,
  };
  sandbox.tick(encode.encode(args));
  const saved = sandbox.snapshot();
  sandbox.tick(encode.encode({ ...args, frame: 30, elapsed: 0.5 }));
  sandbox.restore(saved);
  expect(sandbox.snapshot()).toEqual(saved);
  expect(sandbox.dead).toBe(false);
  sandbox.shutdown();
});

it('automatically rounds direct tick input to the f32 ABI', () => {
  const { host } = makeHost();
  const sandbox = createDirectSandbox({
    mode: 'direct',
    host,
    game: defineGame({ systems: [(ctx) => ctx.hud.set({ dt: ctx.dt })] }),
  });
  sandbox.init({ seed: 1n, fixedHz: 60, viewportWidth: 1, viewportHeight: 1, devMode: true });
  const input = createInputEncoder(1).encode({
    frame: 0,
    dt: 0.1,
    elapsed: 0.2,
    inputState: snapshot(),
    bodies: new Float32Array(),
    bodyCount: 0,
  });
  expect(sandbox.tick(input).hud).toBe(JSON.stringify({ dt: Math.fround(0.1) }));
  sandbox.shutdown();
});

it('defaults WASI clocks and decodes default stderr as UTF-8', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const now = vi.spyOn(performance, 'now').mockReturnValue(2.5);
  try {
    const wasi = minimalWasi();
    const monotonic = wasi['wasi:clocks/monotonic-clock'] as { now(): bigint };
    expect(monotonic.now()).toBe(2500000n);
    const factory = wasi['wasi:cli/stderr'] as { getStderr(): { write(bytes: Uint8Array): void } };
    factory.getStderr().write(new TextEncoder().encode('échec\n'));
    expect(error).toHaveBeenCalledExactlyOnceWith('[guest stderr] échec');
    const wall = wasi['wasi:clocks/wall-clock'] as {
      now(): { seconds: bigint; nanoseconds: number };
    };
    expect(wall.now().seconds).toBeGreaterThan(0n);
  } finally {
    error.mockRestore();
    now.mockRestore();
  }
});
