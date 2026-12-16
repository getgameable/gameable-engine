// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bindFeatures, createBadge, createEngine, resetGameFailure } from '@gameable/core';
import type { Engine } from '@gameable/core';
import {
  createEngineAdapter,
  createHostLoop,
  createEngineHost,
  createGameSlot,
} from '@gameable/wasm-host';
import { detectXrSupport, offerXrButton, xrBoot } from '@gameable/xr/support';
import { createWorldBridge } from '@gameable/world';
import { GameInstance } from './GameInstance';
import { runHost } from './runHost';
import type { GameBootContext } from './types';

const fake = vi.hoisted(() => ({
  order: [] as string[],
  show: vi.fn(),
  leave: vi.fn(),
  start: vi.fn(),
  frame: null as ((event: { frame: number }) => void) | null,
  startHandler: null as ((event: { reason: 'player' | 'capture' | 'playtest' }) => void) | null,
  lock: vi.fn(),
  addSplat: vi.fn(),
  engine: {} as Engine,
}));
vi.mock('@gameable/core', () => ({
  installGameRuntime: vi.fn(() => {
    fake.order.push('runtime');
    return vi.fn();
  }),
  createBadge: vi.fn(() => {
    fake.order.push('badge');
    return { dispose: vi.fn() };
  }),
  DIAGNOSTIC_EVENT: 'gameable:diagnostic',
  showGameFailure: fake.show,
  resetGameFailure: vi.fn(),
  isNetworkFailureText: (text: string) =>
    /GAMEABLE_ASSET_NETWORK|Failed to fetch|NetworkError|Load failed|ERR_INTERNET|ERR_NETWORK|network error/i.test(
      text,
    ),
  createEngine: vi.fn(() => {
    fake.order.push('engine');
    return Promise.resolve(fake.engine);
  }),
  resolveFeatures: vi.fn(() => {
    fake.order.push('features');
    return Promise.resolve([]);
  }),
  bindFeatures: vi.fn(() => {
    fake.order.push('bound');
    return Promise.resolve(new Map());
  }),
}));
vi.mock('@gameable/input', () => ({
  input: vi.fn(() => ({ service: { requestPointerLock: fake.lock } })),
}));
vi.mock('@gameable/audio', () => ({ audio: vi.fn() }));
vi.mock('@gameable/splat', () => ({ splat: vi.fn() }));
vi.mock('@gameable/net/page', () => ({ leaveRoom: fake.leave }));
vi.mock('@gameable/physics-jolt', () => ({ physics: vi.fn() }));
vi.mock('@gameable/world', () => ({
  world: vi.fn(),
  createWorldBridge: vi.fn(() => ({ handle: vi.fn() })),
}));
vi.mock('@gameable/xr/support', () => ({
  detectXrSupport: vi.fn(() => {
    fake.order.push('xr');
    return Promise.resolve({});
  }),
  xrBoot: vi.fn(() => ({ lighter: false, backend: () => 'auto' })),
  offerXrButton: vi.fn(),
  sessionStorageOrNull: vi.fn(),
}));
vi.mock('@gameable/wasm-host', () => ({
  createGameSlot: vi.fn(() => ({
    module: {},
    attach: () => {
      fake.order.push('attach');
    },
  })),
  createEngineAdapter: vi.fn(() => {
    fake.order.push('adapter');
    return { events: [], dispose: vi.fn() };
  }),
  createEngineHost: vi.fn(() => ({})),
  createHostLoop: vi.fn(() => {
    fake.order.push('loop');
    return {};
  }),

  makeSandbox: vi.fn(() => {
    fake.order.push('sandbox');
    return Promise.resolve({ mode: 'direct', shutdown: vi.fn() });
  }),

  onStart: vi.fn((fn: typeof fake.startHandler) => {
    fake.startHandler = fn;
    fake.order.push('startHandler');
    return vi.fn();
  }),
  startGame: fake.start,
  resetStart: vi.fn(),
}));

const game = vi.fn(() => {
  fake.order.push('game');
  return Promise.resolve({ default: {} });
});
beforeEach(() => {
  vi.clearAllMocks();
  fake.order.length = 0;
  fake.frame = null;
  fake.startHandler = null;
  fake.start.mockResolvedValue(undefined);
  document.body.innerHTML = '<canvas id="canvas"></canvas><div id="hint"></div>';
  window.history.replaceState({}, '', '/?test=1&seed=42&level=second');
  fake.engine = {
    modules: { has: vi.fn(() => true) },
    scene: { add: vi.fn() },
    assets: { load: vi.fn(), entry: vi.fn() },
    get: vi.fn(() => ({ add: fake.addSplat, load: vi.fn() })),
    ctx: { caps: { webgpu: true } },
    events: {
      on: vi.fn((_name: string, fn: (event: { frame: number }) => void) => {
        fake.order.push('ready');
        fake.frame = fn;
        return vi.fn();
      }),
    },
    start: vi.fn(() => fake.order.push('engineStart')),
    stop: vi.fn(),
    dispose: vi.fn(),
  } as unknown as Engine;
});

describe('GameInstance.setupScene', () => {
  it.each([
    { title: 'explicitly empty', place: null, registered: true, expected: undefined },
    { title: 'default arena present', place: undefined, registered: true, expected: 'env.arena' },
    { title: 'default arena absent', place: undefined, registered: false, expected: undefined },
    { title: 'named place', place: 'env.custom', registered: false, expected: 'env.custom' },
  ])('handles a level with $title', async ({ place, registered, expected }) => {
    vi.mocked(fake.engine.assets.entry).mockImplementation((id) =>
      id === 'env.custom'
        ? { id, type: 'splat', src: 'place.spz', collider: { shape: 'mesh', src: 'place.bin' } }
        : id === 'env.arena' && registered
          ? { id, type: 'splat', src: 'arena.spz' }
          : undefined,
    );
    const context: GameBootContext = {
      canvas: document.querySelector('canvas')!,
      query: new URLSearchParams(),
      testMode: false,
      seed: 1,
      levelName: 'second',
      guest: true,
      online: false,
      predict: false,
      definition: {
        levels: { second: { format: 1, actors: [], ...(place === undefined ? {} : { place }) } },
      },
    };
    const collider = vi.fn();
    await new GameInstance().setupScene(context, fake.engine, { game: false, collider });
    expect(fake.engine.scene.add).toHaveBeenCalledOnce();
    if (expected === undefined) {
      expect(fake.engine.assets.load).not.toHaveBeenCalled();
      expect(fake.addSplat).not.toHaveBeenCalled();
      expect(collider).not.toHaveBeenCalled();
    } else {
      expect(fake.engine.assets.load).toHaveBeenCalledExactlyOnceWith(expected);
      expect(fake.addSplat).toHaveBeenCalledExactlyOnceWith(expected);
      expect(collider).toHaveBeenCalledExactlyOnceWith(
        fake.engine,
        expected === 'env.custom' ? 'place.bin' : undefined,
      );
    }
  });
});

describe('runHost', () => {
  it('falls back after a constructor throws and reports an error diagnostic', async () => {
    class Broken extends GameInstance {
      constructor() {
        super();
        throw new Error('bad instance');
      }
    }
    const diagnostics: unknown[] = [];
    const listener = (event: Event): void => {
      diagnostics.push((event as CustomEvent).detail);
    };
    window.addEventListener('gameable:diagnostic', listener);
    const instance = await runHost({ game, instance: Broken });
    window.removeEventListener('gameable:diagnostic', listener);
    expect(instance.constructor).toBe(GameInstance);
    expect(fake.engine.start).toHaveBeenCalledOnce();
    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: 'GAMEABLE_INSTANCE_FALLBACK',
        severity: 'error',
        message: 'bad instance',
      }),
    ]);
  });

  it('uses the concrete base when no class is supplied and reports boot failures', async () => {
    const error = new Error('game missing');
    const instance = await runHost({ game: () => Promise.reject(error) });
    expect(instance.constructor).toBe(GameInstance);
    expect(fake.show).toHaveBeenCalledWith(error);
    expect(fake.leave).toHaveBeenCalledWith(null);
  });

  it('allows an instance to handle failure without the default card or room cleanup', async () => {
    const handled = vi.fn();
    class Custom extends GameInstance {
      override onFailure(error: unknown): 'handled' {
        handled(error);
        return 'handled';
      }
    }
    const error = new Error('handled');
    await runHost({ game: () => Promise.reject(error), instance: Custom });
    expect(handled).toHaveBeenCalledWith(error);
    expect(fake.show).not.toHaveBeenCalled();
    expect(fake.leave).not.toHaveBeenCalled();
  });

  it('orders hooks, publishes readiness after three frames, and skips pointer lock for capture', async () => {
    class Custom extends GameInstance {
      override inputOptions(context: Parameters<GameInstance['inputOptions']>[0]) {
        fake.order.push('input');
        expect(context.seed).toBe(42);
        expect(context.levelName).toBe('second');
        return super.inputOptions(context);
      }
      override physicsOptions() {
        fake.order.push('physics');
        return null;
      }
      override pageModules() {
        fake.order.push('modules');
        return [];
      }
      override setupScene(): Promise<void> {
        fake.order.push('scene');
        return Promise.resolve();
      }
      override bind() {
        fake.order.push('bind');
      }
      override installTestHooks() {
        fake.order.push('tests');
      }
      override onStart(reason: 'player' | 'capture' | 'playtest') {
        fake.order.push(reason);
        super.onStart(reason);
      }
    }
    const instance = await runHost({ game, instance: Custom, mode: 'direct' });
    expect(instance.engine).toBe(fake.engine);
    expect(fake.order).toEqual([
      'runtime',
      'badge',
      'game',
      'input',
      'physics',
      'modules',
      'features',
      'xr',
      'engine',
      'scene',
      'bound',
      'adapter',
      'bind',
      'sandbox',
      'loop',
      'attach',
      'startHandler',
      'tests',
      'ready',
      'engineStart',
    ]);
    fake.frame?.({ frame: 2 });
    expect((window as Window & { __AOS_READY__?: object }).__AOS_READY__).toBeUndefined();
    fake.frame?.({ frame: 3 });
    expect((window as Window & { __AOS_READY__?: object }).__AOS_READY__).toEqual({
      mode: 'direct',
      backend: 'webgpu',
      characters: 'off',
    });
    fake.startHandler?.({ reason: 'capture' });
    expect(fake.lock).not.toHaveBeenCalled();
    expect(document.getElementById('hint')?.classList.contains('hidden')).toBe(true);
    fake.startHandler?.({ reason: 'player' });
    expect(fake.lock).toHaveBeenCalledOnce();
  });

  it('leaves the booted engine on a scene failure', async () => {
    const error = new Error('place missing');
    class BrokenScene extends GameInstance {
      override setupScene(): Promise<void> {
        return Promise.reject(error);
      }
    }
    await runHost({ game, instance: BrokenScene });
    expect(fake.show).toHaveBeenCalledWith(error);
    expect(fake.leave).toHaveBeenCalledWith(fake.engine);
  });
  it('passes custom init data and binds page services after attachment but before start', async () => {
    class SavedGame extends GameInstance {
      override loopOptions(context: Parameters<GameInstance['loopOptions']>[0]): string {
        expect(context.engine).toBe(fake.engine);
        return JSON.stringify({ level: context.levelName, saved: { coins: 7 } });
      }
      override afterAttach(
        context: Parameters<GameInstance['afterAttach']>[0],
        sandbox: Parameters<GameInstance['afterAttach']>[1],
      ): void {
        expect(context.hero).toBeNull();
        expect(sandbox.mode).toBe('direct');
        expect(fake.order).toContain('attach');
        expect(fake.order).not.toContain('engineStart');
        fake.order.push('page');
      }
    }
    await runHost({ game, instance: SavedGame });
    expect(createHostLoop).toHaveBeenCalledWith(fake.engine, expect.anything(), expect.anything(), {
      seed: 42,
      options: '{"level":"second","saved":{"coins":7}}',
    });
    // Page services may start the game at once, so the host's start handler is registered first.
    expect(fake.order.indexOf('page')).toBeGreaterThan(fake.order.indexOf('startHandler'));
  });

  it('preserves default level options and omits options when no level is selected', async () => {
    await runHost({ game });
    expect(createHostLoop).toHaveBeenLastCalledWith(
      fake.engine,
      expect.anything(),
      expect.anything(),
      { seed: 42, options: '{"level":"second"}' },
    );
    window.history.replaceState({}, '', '/?test=1');
    await runHost({ game });
    expect(createHostLoop).toHaveBeenLastCalledWith(
      fake.engine,
      expect.anything(),
      expect.anything(),
      { seed: 0x5eed1234 },
    );
  });

  it('keeps the pointer free on player start and repeated canvas clicks when requested', async () => {
    class FreePointer extends GameInstance {
      override pointerLockOnStart(): boolean {
        return false;
      }
    }
    await runHost({ game, instance: FreePointer });
    document.querySelector('canvas')?.click();
    expect(fake.start).toHaveBeenCalledWith({ reason: 'player' });
    fake.startHandler?.({ reason: 'player' });
    document.querySelector('canvas')?.click();
    expect(fake.start).toHaveBeenCalledOnce();
    expect(fake.lock).not.toHaveBeenCalled();
    expect(document.getElementById('hint')?.classList.contains('hidden')).toBe(true);
  });

  it('reports page binding failures through the instance failure handler', async () => {
    const error = new Error('page binding failed');
    class BrokenPage extends GameInstance {
      override afterAttach(): void {
        throw error;
      }
    }
    await runHost({ game, instance: BrokenPage });
    expect(fake.show).toHaveBeenCalledWith(error);
    expect(fake.leave).toHaveBeenCalledWith(fake.engine);
    expect(fake.engine.start).not.toHaveBeenCalled();
  });
});

describe('menu and custom presentation hosts', () => {
  it('awaits choices and the manifest, uses custom adapter services, and attaches page UI before frames', async () => {
    const characters = {} as NonNullable<Parameters<GameInstance['adapterOptions']>[2]>;
    const hud = false as const;
    const manifest = { version: 1 as const, baseUrl: '/', assets: [] };
    class Menu extends GameInstance {
      override async prepare(): Promise<void> {
        await Promise.resolve();
        fake.order.push('prepared');
      }
      override features(): ReturnType<GameInstance['features']> {
        expect(fake.order).toContain('prepared');
        return {};
      }
      override setupScene(): Promise<void> {
        return Promise.resolve();
      }
      override adapterOptions() {
        return { characters, hud, placeholders: 'never' as const };
      }
      override bind(context: Parameters<GameInstance['bind']>[0]): void {
        expect(context.characters).toBe(characters);
      }
      override pointerLockOnStart(): boolean {
        return false;
      }
      override afterAttach(): void {
        expect(fake.order).toContain('attach');
        expect(fake.order).toContain('startHandler');
        expect(fake.order).not.toContain('engineStart');
        fake.order.push('page');
      }
    }
    vi.mocked(fake.engine.modules.has).mockReturnValue(false);
    await runHost({
      game,
      instance: Menu,
      canvasStart: false,
      seed: 123,
      seedFromQuery: false,
      levelFromQuery: false,
      xr: false,
      badge: false,
      manifest: async () => {
        await Promise.resolve();
        return manifest;
      },
    });
    expect(createEngine).toHaveBeenCalledWith(expect.objectContaining({ manifest }));
    expect(createEngineAdapter).toHaveBeenCalledWith(
      fake.engine,
      expect.objectContaining({ characters, hud, placeholders: 'never' }),
    );
    expect(createEngineHost).toHaveBeenCalledWith(fake.engine, expect.anything(), { seed: 123 });
    expect(createHostLoop).toHaveBeenCalledWith(fake.engine, expect.anything(), expect.anything(), {
      seed: 123,
    });
    expect(createWorldBridge).not.toHaveBeenCalled();
    expect(detectXrSupport).not.toHaveBeenCalled();
    document.querySelector('canvas')!.click();
    expect(fake.start).not.toHaveBeenCalled();
    fake.startHandler?.({ reason: 'player' });
    expect(fake.lock).not.toHaveBeenCalled();
    expect(fake.order).not.toContain('badge');
    expect(fake.order.indexOf('page')).toBeLessThan(fake.order.indexOf('engineStart'));
  });

  it('allows the query to override a game default seed', async () => {
    await runHost({ game, seed: 123 });
    expect(createEngineHost).toHaveBeenCalledWith(fake.engine, expect.anything(), { seed: 42 });
  });
});

it('routes page errors only when opted in', async () => {
  const add = vi.spyOn(window, 'addEventListener').mockImplementation(() => {});
  try {
    await runHost({ game });
    expect(add.mock.calls.some(([type]) => type === 'error')).toBe(false);
    expect(add.mock.calls.some(([type]) => type === 'unhandledrejection')).toBe(false);
    await runHost({ game, capturePageErrors: true });
    const error = new Error('page crashed');
    const handleError = add.mock.calls.find(([type]) => type === 'error')?.[1];
    const handleRejection = add.mock.calls.find(([type]) => type === 'unhandledrejection')?.[1];
    if (typeof handleError !== 'function' || typeof handleRejection !== 'function')
      throw new Error('Missing page error handlers');
    handleError.call(window, new ErrorEvent('error', { error }));
    expect(fake.show).toHaveBeenCalledWith(error);
    const rejection = new Event('unhandledrejection');
    Object.defineProperty(rejection, 'reason', { value: error });
    handleRejection.call(window, rejection);
    expect(fake.show).toHaveBeenCalledTimes(2);
  } finally {
    add.mockRestore();
  }
});

describe('prepared rendering and readiness', () => {
  it('waits for presentation readiness and preserves a custom readiness shape', async () => {
    let drawn = false;
    class Presentation extends GameInstance {
      override readiness(): { characters?: string } | null {
        return drawn ? {} : null;
      }
    }
    delete (window as Window & { __AOS_READY__?: unknown }).__AOS_READY__;
    await runHost({ game, instance: Presentation });
    fake.frame?.({ frame: 3 });
    expect((window as Window & { __AOS_READY__?: unknown }).__AOS_READY__).toBeUndefined();
    drawn = true;
    fake.frame?.({ frame: 8 });
    expect((window as Window & { __AOS_READY__?: unknown }).__AOS_READY__).toEqual({
      mode: 'direct',
      backend: 'webgpu',
    });
  });

  it('uses prepared manifests and renderer/XR options while retaining shared defaults', async () => {
    const manifest = { version: 1, assets: [] };
    class Prepared extends GameInstance {
      private prepared = false;
      override async prepare(): Promise<void> {
        await Promise.resolve();
        this.prepared = true;
      }
      override manifestOptions() {
        expect(this.prepared).toBe(true);
        return manifest;
      }
      override engineOptions() {
        return { xr: true, renderer: { antialias: false } };
      }
    }
    await runHost({ game, instance: Prepared, xr: false });
    expect(createEngine).toHaveBeenCalledWith(
      expect.objectContaining({
        manifest,
        xr: true,
        renderer: { backend: 'auto', antialias: false },
      }),
    );
  });

  it('makes bound feature services available to presentation and test hooks', async () => {
    const service = { stats: 7 };
    vi.mocked(bindFeatures).mockResolvedValueOnce(new Map([['effects', service]]));
    class Presentation extends GameInstance {
      override bind(context: Parameters<GameInstance['bind']>[0]): void {
        expect(context.boundFeatures.get('effects')).toBe(service);
      }
      override installTestHooks(context: Parameters<GameInstance['installTestHooks']>[0]): void {
        expect(context.boundFeatures.get('effects')).toBe(service);
      }
    }
    await runHost({ game, instance: Presentation });
    expect(fake.engine.start).toHaveBeenCalledOnce();
  });
});

it('creates headset modules from prepared choices on the shared lighter path', async () => {
  let prepared = false;
  const bind = vi.fn();
  vi.mocked(xrBoot).mockReturnValueOnce({ lighter: true, backend: () => 'auto' } as ReturnType<
    typeof xrBoot
  >);
  class HeadsetGame extends GameInstance {
    override async prepare(): Promise<void> {
      await Promise.resolve();
      prepared = true;
    }
    override async headset(): Promise<import('./types').HostXr> {
      await Promise.resolve();
      expect(prepared).toBe(true);
      return { modules: [], bind };
    }
  }
  await runHost({ game, instance: HeadsetGame });
  expect(bind).toHaveBeenCalledOnce();
  expect(createEngine).toHaveBeenCalledWith(expect.objectContaining({ xr: true }));
});

it('awaits asynchronous binding before creating and attaching the guest', async () => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  class AsyncBinding extends GameInstance {
    override async bind(): Promise<void> {
      fake.order.push('binding');
      await pending;
      fake.order.push('boundAsync');
    }
  }
  const boot = runHost({ game, instance: AsyncBinding });
  await vi.waitFor(() => {
    expect(fake.order).toContain('binding');
  });
  expect(fake.order).not.toContain('sandbox');
  expect(fake.engine.start).not.toHaveBeenCalled();
  release();
  await boot;
  expect(fake.order.indexOf('boundAsync')).toBeLessThan(fake.order.indexOf('sandbox'));
  expect(fake.order.indexOf('boundAsync')).toBeLessThan(fake.order.indexOf('attach'));
  expect(fake.engine.start).toHaveBeenCalledOnce();
});

it('routes a rejected asynchronous binding through failure handling', async () => {
  const error = new Error('binding failed');
  class FailedBinding extends GameInstance {
    override bind(): Promise<void> {
      return Promise.reject(error);
    }
  }
  await runHost({ game, instance: FailedBinding });
  expect(fake.show).toHaveBeenCalledWith(error);
  expect(fake.order).not.toContain('sandbox');
  expect(fake.engine.start).not.toHaveBeenCalled();
});

describe('engine pages without a guest', () => {
  it('shares preparation, runtime, binding, start and readiness without loading a guest', async () => {
    const online = vi.fn();
    const afterAttach = vi.fn();
    class Page extends GameInstance {
      override async prepare(context: GameBootContext): Promise<void> {
        expect(context.guest).toBe(false);
        expect(context.definition).toEqual({});
        await Promise.resolve();
        fake.order.push('preparedPage');
      }
      override bind(): void {
        fake.order.push('boundPage');
      }
      override afterAttach = afterAttach;
    }
    delete (window as Window & { __AOS_READY__?: unknown }).__AOS_READY__;
    const instance = await runHost({ game: false, instance: Page, online, mode: 'wasm' });
    expect(instance.engine).toBe(fake.engine);
    expect(fake.order).toContain('runtime');
    expect(fake.order).toContain('preparedPage');
    expect(fake.order).toContain('boundPage');
    expect(fake.order).not.toContain('game');
    expect(fake.order).not.toContain('features');
    expect(fake.order).not.toContain('sandbox');
    expect(createGameSlot).not.toHaveBeenCalled();
    expect(createEngineHost).not.toHaveBeenCalled();
    expect(createHostLoop).not.toHaveBeenCalled();
    expect(online).not.toHaveBeenCalled();
    expect(afterAttach).not.toHaveBeenCalled();
    expect(fake.engine.assets.load).not.toHaveBeenCalled();
    expect(fake.engine.start).toHaveBeenCalledOnce();
    fake.frame?.({ frame: 2 });
    expect((window as Window & { __AOS_READY__?: unknown }).__AOS_READY__).toBeUndefined();
    fake.frame?.({ frame: 3 });
    expect((window as Window & { __AOS_READY__?: unknown }).__AOS_READY__).toEqual({
      mode: 'page',
      backend: 'webgpu',
      characters: 'off',
    });
    fake.startHandler?.({ reason: 'capture' });
    expect(fake.lock).not.toHaveBeenCalled();
  });

  it('lets a lazy page choice skip the definition and guest', async () => {
    const choose = vi.fn(async () => {
      await Promise.resolve();
      return false as const;
    });
    await runHost({ game: choose });
    expect(choose).toHaveBeenCalledOnce();
    expect(fake.order).not.toContain('sandbox');
    expect(fake.engine.start).toHaveBeenCalledOnce();
  });

  it('routes page preparation failures through the same failure policy', async () => {
    const error = new Error('page inputs unavailable');
    class BrokenPage extends GameInstance {
      override prepare(): Promise<void> {
        return Promise.reject(error);
      }
    }
    await runHost({ game: false, instance: BrokenPage });
    expect(fake.show).toHaveBeenCalledWith(error);
    expect(fake.leave).toHaveBeenCalledWith(null);
    expect(createEngine).not.toHaveBeenCalled();
    expect(fake.order).not.toContain('sandbox');
  });
});

describe('legacy load callbacks', () => {
  it('retains network classification and the original load message', () => {
    const message = 'character char.visit did not load (TypeError: Failed to fetch)';
    new GameInstance().onLoadFailure(message);
    expect(fake.show).toHaveBeenCalledWith(
      expect.objectContaining({ message, code: 'GAMEABLE_ASSET_NETWORK' }),
    );
  });

  it('preserves the failure override and does not label malformed assets as network errors', () => {
    const handled = vi.fn();
    class Page extends GameInstance {
      override onFailure(error: unknown): 'handled' {
        handled(error);
        return 'handled';
      }
    }
    new Page().onLoadFailure('invalid character descriptor: missing skeleton');
    const error = handled.mock.calls[0]?.[0] as Error & { code?: string };
    expect(error.message).toBe('invalid character descriptor: missing skeleton');
    expect(error.code).toBeUndefined();
    expect(fake.show).not.toHaveBeenCalled();
  });
});

it('releases host listeners, adapter and sandbox through the engine slot, once per session', async () => {
  const { makeSandbox, onStart } = await import('@gameable/wasm-host');
  const remove = vi.spyOn(window, 'removeEventListener');
  const canvas = document.querySelector('canvas')!;
  const removeClick = vi.spyOn(canvas, 'removeEventListener');
  const row = document.createElement('div');
  const button = document.createElement('button');
  row.append(button);
  document.body.append(row);
  vi.mocked(offerXrButton).mockReturnValueOnce(button);
  const instance = await runHost({ game, capturePageErrors: true });
  const offStart = vi.mocked(onStart).mock.results.at(-1)!.value as ReturnType<typeof onStart>;
  const sandbox = await (vi.mocked(makeSandbox).mock.results.at(-1)!.value as ReturnType<
    typeof makeSandbox
  >);
  const adapter = vi.mocked(createEngineAdapter).mock.results.at(-1)!.value as ReturnType<
    typeof createEngineAdapter
  >;
  // A successful attachment transfers these resources to the engine's game slot.
  vi.mocked(fake.engine.dispose).mockImplementation(() => {
    sandbox.shutdown();
    adapter.dispose();
    return Promise.resolve();
  });
  await instance.dispose();
  await instance.dispose();
  expect(fake.engine.stop).toHaveBeenCalledOnce();
  expect(fake.engine.dispose).toHaveBeenCalledOnce();
  expect(sandbox.shutdown).toHaveBeenCalledOnce();
  expect(adapter.dispose).toHaveBeenCalledOnce();
  expect(fake.leave).toHaveBeenCalledWith(fake.engine, 'left');
  expect(offStart).toHaveBeenCalledOnce();
  const badge = vi.mocked(createBadge).mock.results.at(-1)!.value as ReturnType<typeof createBadge>;
  expect(badge.dispose).toHaveBeenCalledOnce();
  expect(row.isConnected).toBe(false);
  expect(remove).toHaveBeenCalledWith('error', expect.any(Function));
  expect(remove).toHaveBeenCalledWith('unhandledrejection', expect.any(Function));
  expect(removeClick).toHaveBeenCalledWith('click', expect.any(Function));
  expect(instance.engine).toBeNull();
  remove.mockRestore();
});

it('cleans partial binding and pre-engine resources after failure, despite a broken cleanup', async () => {
  const order: string[] = [];
  const error = new Error('bind failed');
  class Broken extends GameInstance {
    override async prepare(): Promise<void> {
      await Promise.resolve();
      this.use(async () => {
        await Promise.resolve();
        order.push('room');
      });
      this.use(() => {
        order.push('broken');
        throw new Error('cleanup');
      });
    }
    override bind(): void {
      throw error;
    }
  }
  const instance = await runHost({ game, instance: Broken });
  const adapter = vi.mocked(createEngineAdapter).mock.results.at(-1)!.value as ReturnType<
    typeof createEngineAdapter
  >;
  expect(fake.show).toHaveBeenCalledWith(error);
  await expect(instance.dispose()).rejects.toThrow('Game session cleanup failed');
  expect(adapter.dispose).toHaveBeenCalledOnce();
  expect(fake.engine.dispose).toHaveBeenCalledOnce();
  expect(order).toEqual(['broken', 'room']);
  expect(instance.engine).toBeNull();
});

it('shuts down a sandbox if online attachment fails before the slot owns it', async () => {
  const { makeSandbox } = await import('@gameable/wasm-host');
  const { default: definition } = await game();
  const instance = await runHost({
    game: () =>
      Promise.resolve({
        default: { ...definition, features: { multiplayer: { maxPlayers: 2 } } },
      }),
    online: () =>
      Promise.resolve({
        chooseOnlineRoom: vi.fn().mockResolvedValue({}),
        attachOnline: vi.fn().mockRejectedValue(new Error('join failed')),
      }),
  });
  const sandbox = await (vi.mocked(makeSandbox).mock.results.at(-1)!.value as ReturnType<
    typeof makeSandbox
  >);
  await instance.dispose();
  expect(sandbox.shutdown).toHaveBeenCalledOnce();
  const adapter = vi.mocked(createEngineAdapter).mock.results.at(-1)!.value as ReturnType<
    typeof createEngineAdapter
  >;
  expect(adapter.dispose).toHaveBeenCalledOnce();
});

it('runs several sessions, awaits disposal before the menu and replaces disposed canvases', async () => {
  const { runSessions } = await import('./runSessions');
  const first = new GameInstance();
  const second = new GameInstance();
  let release!: () => void;
  first.use(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  const canvases: Element[] = [];
  const menu = vi.fn((previous: GameInstance | undefined) => {
    canvases.push(document.querySelector('canvas')!);
    if (!previous) return Promise.resolve({ game, instance: first });
    expect(previous.engine).toBeNull();
    if (previous === first) return Promise.resolve({ game, instance: second });
    return Promise.resolve(false as const);
  });
  const running = runSessions({ menu });
  await vi.waitFor(() => {
    expect(fake.engine.start).toHaveBeenCalledTimes(1);
  });
  first.leave();
  await vi.waitFor(() => {
    expect(release).toBeTypeOf('function');
  });
  expect(menu).toHaveBeenCalledTimes(1);
  release();
  await vi.waitFor(() => {
    expect(fake.engine.start).toHaveBeenCalledTimes(2);
  });
  expect(canvases[1]).not.toBe(canvases[0]);
  second.leave();
  await running;
  expect(menu).toHaveBeenCalledTimes(3);
  expect(fake.engine.dispose).toHaveBeenCalledTimes(2);
});

it('keeps a failed session recoverable and can boot again after Back to menu', async () => {
  const { runSessions } = await import('./runSessions');
  const first = new GameInstance();
  const second = new GameInstance();
  const menu = vi
    .fn()
    .mockResolvedValueOnce({ game: () => Promise.reject(new Error('offline')), instance: first })
    .mockResolvedValueOnce({ game, instance: second })
    .mockResolvedValueOnce(false);
  const running = runSessions({ menu });
  await vi.waitFor(() => {
    expect(fake.show).toHaveBeenCalled();
  });
  // The core card may also appear asynchronously from a loader diagnostic.
  const card = document.createElement('div');
  card.id = 'error';
  card.className = 'gm-game-failure visible';
  card.textContent = 'Lost the connection';
  document.body.append(card);
  await vi.waitFor(() => {
    expect(card.querySelector('button')?.textContent).toBe('Back to menu');
  });
  expect(menu).toHaveBeenCalledTimes(1);
  card.querySelector('button')!.click();
  await vi.waitFor(() => {
    expect(fake.engine.start).toHaveBeenCalledOnce();
  });
  // The engine runtime owns clearing the card (core's resetGameFailure, stubbed here).
  expect(resetGameFailure).toHaveBeenCalled();
  second.leave();
  await running;
  expect(menu).toHaveBeenCalledTimes(3);
});

it('classifies a browser download failure wrapped by a Play Solo boot error', () => {
  const error = new Error('Play Solo could not start', { cause: new TypeError('Failed to fetch') });
  new GameInstance().onFailure(error);
  expect(fake.show).toHaveBeenCalledWith(
    expect.objectContaining({ code: 'GAMEABLE_ASSET_NETWORK', cause: error }),
  );
});
