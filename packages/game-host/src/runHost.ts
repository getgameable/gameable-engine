import {
  bindFeatures,
  createBadge,
  createEngine,
  DIAGNOSTIC_EVENT,
  installGameRuntime,
  resolveFeatures,
} from '@gameable/core';
import { leaveRoom } from '@gameable/net/page';
import { input } from '@gameable/input';
import { physics } from '@gameable/physics-jolt';
import { featuresOf } from '@gameable/sdk';
import type { VfxSink } from '@gameable/wasm-host';
import { createWorldBridge, type WorldBridge } from '@gameable/world';
import { detectXrSupport, offerXrButton, sessionStorageOrNull, xrBoot } from '@gameable/xr/support';
import {
  createEngineAdapter,
  createEngineHost,
  createGameSlot,
  createHostLoop,
} from '@gameable/wasm-host';
import type { HostCharacters, Sandbox } from '@gameable/wasm-host';
import { onStart, resetStart, startGame } from '@gameable/wasm-host';
import { GameInstance } from './GameInstance';
import { makeSandbox } from '@gameable/wasm-host';
import type { GameBootContext, GameHostContext, RunHostOptions } from './types';

/**
 * Boot an engine-owned game page. GameInstance hooks customise choices without copying boot code.
 * A failed instance constructor emits GAMEABLE_INSTANCE_FALLBACK and uses the base instance.
 * Boot failures go to onFailure; a handled failure resolves to the instance for inspection.
 * Pass game: false (or return false from the loader) for a page without a guest.
 *
 * @param options Game definition loader, instance class and game-owned configuration.
 * @returns The selected instance after starting the engine or reporting a boot failure.
 * @example
 * import { runHost } from 'gameable/game-host';
 * void runHost({ game: () => import('./game'), manifest: () => manifest });
 */
export async function runHost(options: RunHostOptions): Promise<GameInstance> {
  const disposeRuntime = installGameRuntime();
  let instance: GameInstance;
  try {
    instance =
      options.instance instanceof GameInstance
        ? options.instance
        : options.instance
          ? new options.instance()
          : new GameInstance();
  } catch (error) {
    window.dispatchEvent(
      new CustomEvent(DIAGNOSTIC_EVENT, {
        detail: {
          code: 'GAMEABLE_INSTANCE_FALLBACK',
          severity: 'error',
          message: error instanceof Error ? error.message : String(error),
          source: '@gameable/game-host',
          phase: 'boot',
        },
      }),
    );
    instance = new GameInstance();
  }
  instance.use(resetStart);
  instance.use(disposeRuntime);
  const fail = (error: unknown): void => {
    instance.onFailure(error);
  };
  if (options.capturePageErrors) {
    const error = (event: ErrorEvent): void => {
      fail(event.error ?? event.message);
    };
    const rejection = (event: PromiseRejectionEvent): void => {
      fail(event.reason);
    };
    window.addEventListener('error', error);
    window.addEventListener('unhandledrejection', rejection);
    instance.use(() => {
      window.removeEventListener('error', error);
      window.removeEventListener('unhandledrejection', rejection);
    });
  }
  try {
    if (options.badge !== false) {
      const badge = createBadge({ corner: 'bottom-right' });
      instance.use(() => {
        badge.dispose();
      });
    }
    const canvas = options.canvas ?? (document.getElementById('canvas') as HTMLCanvasElement);
    const query = new URLSearchParams(location.search);
    const game = options.game === false ? false : await options.game();
    const definition = game === false ? {} : game.default;
    const features = featuresOf(definition);
    const online = Object.hasOwn(features, 'multiplayer');
    const context: GameBootContext = {
      canvas,
      query,
      definition,
      guest: game !== false,
      testMode: query.get('test') === '1',
      seed: Number(
        (options.seedFromQuery === false ? null : query.get('seed')) ?? options.seed ?? 0x5eed1234,
      ),
      levelName: options.levelFromQuery === false ? '' : (query.get('level') ?? ''),
      online,
      predict: online && features.multiplayer.predict === true,
    };
    await instance.prepare(context);
    const { seed, predict } = context;
    const inputModule = input(instance.inputOptions(context));
    const physicsOptions = !online || predict ? instance.physicsOptions(context) : null;
    const modules = [
      ...(physicsOptions === null ? [] : [physics(physicsOptions)]),
      inputModule,
      ...instance.pageModules(context),
    ];
    const slot = game === false ? null : createGameSlot();
    const onlineBoot = online ? await options.online?.() : undefined;
    if (online && !onlineBoot) throw new Error('Multiplayer requires a runHost online loader.');
    const room = await onlineBoot?.chooseOnlineRoom(definition, seed, (message) => {
      console.warn(message);
      const warning = document.getElementById('warn');
      if (warning) {
        warning.textContent = message;
        warning.classList.add('visible');
      }
    });
    const loaded =
      game === false
        ? []
        : await resolveFeatures(features, instance.features(context, room?.multiplayer, options));
    const support = options.xr === false ? undefined : await detectXrSupport();
    const boot = support
      ? xrBoot(support, { search: location.search, storage: sessionStorageOrNull() })
      : undefined;
    const headset =
      boot?.lighter && support
        ? await instance.headset(context, { support, boot, inputModule }, options)
        : undefined;
    if (boot && !headset) {
      const button = offerXrButton(boot);
      if (button) {
        const row = button.parentElement;
        instance.use(() => {
          button.remove();
          if (row?.childElementCount === 0) row.remove();
        });
      }
    }
    const engineOptions = instance.engineOptions(context);
    const engine = await createEngine({
      canvas,
      manifest: await instance.manifestOptions(context, options),
      modules: [
        ...modules,
        ...loaded.flatMap((feature) => feature.modules),
        ...(slot ? [slot.module] : []),
        ...(headset?.modules ?? []),
      ],
      fixedHz: 60,
      ...engineOptions,
      renderer: { backend: boot?.backend('auto') ?? 'auto', ...engineOptions.renderer },
      ...(boot?.lighter ? { xr: true } : {}),
      debug: options.debug ?? import.meta.env.DEV,
    });
    instance.engine = engine;
    instance.use(() => engine.dispose());
    instance.use(() => {
      leaveRoom(engine, 'left');
    });
    await instance.setupScene(context, engine, options);
    const bound = await bindFeatures(loaded, engine);
    const featureCharacters = bound.get('characters') as HostCharacters | undefined;
    let adapterCreated = false;
    instance.use(() => {
      if (!adapterCreated) featureCharacters?.dispose();
    });
    const customAdapter = instance.adapterOptions(context, engine, featureCharacters);
    const characters = customAdapter.characters ?? featureCharacters;
    const vfx = bound.get('vfx') as VfxSink | undefined;
    let worldBridge: WorldBridge | null = null;
    const adapter = createEngineAdapter(engine, {
      modules,
      characters,
      vfx,
      thing: (command) => worldBridge?.handle(command),
      ...customAdapter,
    });
    adapterCreated = true;
    let attached = false;
    instance.use(() => {
      if (!attached) adapter.dispose();
    });
    const ownedSlot = slot
      ? {
          module: slot.module,
          async attach(...args: Parameters<typeof slot.attach>): Promise<void> {
            await slot.attach(...args);
            attached = true;
          },
        }
      : null;
    const hostContext: GameHostContext = {
      ...context,
      engine,
      adapter,
      characters,
      boundFeatures: bound,
      hero: null,
    };
    await instance.bind(hostContext);
    headset?.bind(engine, adapter, () => instance.hero(hostContext));
    if (engine.modules.has('world'))
      worldBridge = createWorldBridge({ world: engine.get('world'), events: adapter.events });
    let sandbox: Sandbox | null = null;
    if (game !== false && ownedSlot) {
      const host = createEngineHost(engine, adapter, { seed });
      sandbox = await makeSandbox(host, definition, {
        mode: options.mode,
        guestUrl: options.guestUrl,
      });
      const ownedSandbox = sandbox;
      instance.use(() => {
        if (!attached) ownedSandbox.shutdown();
      });
      const hero =
        onlineBoot && room
          ? await onlineBoot.attachOnline(room, {
              engine,
              adapter,
              sandbox,
              slot: ownedSlot,
              definition,
              seed,
              predict,
              fail,
            })
          : null;
      hostContext.hero = hero;
      if (hero === null) {
        const loopOptions = instance.loopOptions(hostContext);
        await ownedSlot.attach(
          createHostLoop(engine, sandbox, adapter, {
            seed,
            ...(loopOptions === undefined ? {} : { options: loopOptions }),
          }),
          engine.ctx,
        );
      }
    }
    const pointerLockOnStart = instance.pointerLockOnStart(context);
    let played = false;
    instance.use(
      onStart(({ reason }) => {
        played = true;
        if (reason === 'player' && pointerLockOnStart) inputModule.service?.requestPointerLock();
        instance.onStart(reason);
      }),
    );
    if (options.canvasStart !== false) {
      const click = (): void => {
        if (played) {
          if (pointerLockOnStart) inputModule.service?.requestPointerLock();
        } else void startGame({ reason: 'player' }).catch(fail);
      };
      canvas.addEventListener('click', click);
      instance.use(() => {
        canvas.removeEventListener('click', click);
      });
    }
    if (sandbox) instance.afterAttach(hostContext, sandbox);
    if (context.testMode) instance.installTestHooks(hostContext);
    const offReady = engine.events.on('engine:frame', ({ frame }) => {
      const labels = instance.readiness(hostContext, frame);
      if (labels === null) return;
      Object.assign(window, {
        __AOS_READY__: {
          mode: sandbox?.mode ?? 'page',
          backend: engine.ctx.caps.webgpu ? 'webgpu' : 'webgl',
          ...labels,
        },
      });
      offReady();
    });
    instance.use(offReady);
    engine.start();
  } catch (error) {
    fail(error);
  }
  return instance;
}
