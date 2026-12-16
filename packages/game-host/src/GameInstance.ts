/* Default hooks accept context for overrides; the base does not need every argument. */
/* eslint @typescript-eslint/no-unused-vars: ["error", { "argsIgnorePattern": "^_" }] */
import { audio } from '@gameable/audio';
import {
  isNetworkFailureText,
  showGameFailure,
  type Engine,
  type EngineModule,
  type CreateEngineOptions,
} from '@gameable/core';
import type { InputModule, InputOptions } from '@gameable/input';
import { leaveRoom } from '@gameable/net/page';
import type { PhysicsOptions } from '@gameable/physics-jolt';
import { splat } from '@gameable/splat';
import { world } from '@gameable/world';
import { DirectionalLight, HemisphereLight } from 'three/webgpu';
import type {
  EngineAdapterOptions,
  HostCharacters,
  Sandbox,
  StartOptions,
} from '@gameable/wasm-host';
import type { FeatureTable } from '@gameable/core';
import type { XrSupport, XrBoot } from '@gameable/xr/support';
import type { PageRoomOptions } from '@gameable/net/page';
import type { GameBootContext, GameHostContext, RunHostOptions } from './types';

/**
 * Game customisation hooks for the packaged host. Override choices, scene setup and callbacks;
 * the engine retains boot, start and failure handling. Constructed once per runHost call.
 *
 * @example
 * import { GameInstance, runHost } from 'gameable/game-host';
 * class MyGame extends GameInstance {
 *   override onStart(reason: 'player' | 'capture' | 'playtest'): void { super.onStart(reason); }
 * }
 * void runHost({ game: () => import('./game'), instance: MyGame });
 */
export class GameInstance {
  private cleanups: (() => void | Promise<void>)[] = [];
  private finish!: () => void;
  private disposal: Promise<void> | undefined;

  /**
   * Resolves when this session asks to return to its menu.
   *
   * @example const done = new GameInstance().left;
   */
  readonly left = new Promise<void>((resolve) => {
    this.finish = resolve;
  });

  /**
   * End this session. runSessions awaits disposal before opening the next menu.
   *
   * @example new GameInstance().leave();
   */
  leave(): void {
    this.finish();
  }

  /**
   * Own a resource from a hook, including resources acquired before engine creation.
   * Cleanup runs once, in reverse order, and awaits asynchronous releases.
   *
   * @param cleanup Release the resource.
   * @example new GameInstance().use(() => console.log('released'));
   */
  use(cleanup: () => void | Promise<void>): void {
    if (this.disposal) throw new Error('The game session is already disposed.');
    this.cleanups.push(cleanup);
  }

  /**
   * Stop and release this host, including partially booted resources. All cleanup
   * runs even if one release fails. Repeated calls share the same completion.
   *
   * @returns Completion of teardown.
   * @example await new GameInstance().dispose();
   */
  dispose(): Promise<void> {
    this.leave();
    this.disposal ??= Promise.resolve().then(async () => {
      const errors: unknown[] = [];
      try {
        this.engine?.stop();
      } catch (error) {
        errors.push(error);
      }
      while (this.cleanups.length) {
        try {
          const cleanup = this.cleanups.pop();
          if (cleanup) await cleanup();
        } catch (error) {
          errors.push(error);
        }
      }
      this.engine = null;
      if (errors.length) throw new AggregateError(errors, 'Game session cleanup failed');
    });
    return this.disposal;
  }

  /** Booted engine, also available to failure overrides after engine creation. */
  engine: Engine | null = null;

  /**
   * Await game-owned page choices before creating modules or resolving features.
   *
   * @param _context Parsed page choices.
   * @returns Completion of preparation.
   */
  prepare(_context: GameBootContext): Promise<void> {
    return Promise.resolve();
  }

  /**
   * Resolve a manifest after prepare has chosen the game's assets.
   *
   * @param context Parsed page choices.
   * @param options Host configuration.
   * @returns The configured manifest, or none for an empty registry.
   */
  manifestOptions(
    context: GameBootContext,
    options: RunHostOptions,
  ): CreateEngineOptions['manifest'] | Promise<CreateEngineOptions['manifest']> {
    return options.manifest?.(context);
  }

  /**
   * Renderer and frame-clock choices after preparation and XR selection.
   *
   * @param _context Parsed page choices.
   * @returns Overrides merged with the shared XR and renderer defaults.
   */
  engineOptions(_context: GameBootContext): Pick<CreateEngineOptions, 'renderer' | 'xr'> {
    return {};
  }

  /**
   * Create headset modules on the shared lighter path, using prepared page choices.
   *
   * @param _context Parsed page choices.
   * @param inputs Shared XR decision and input module.
   * @param inputs.support Detected XR capabilities.
   * @param inputs.boot Shared XR entry decision.
   * @param inputs.inputModule Page input module.
   * @param options Host configuration.
   * @returns Headset modules and binding, or none to offer the shared entry button.
   */
  headset(
    _context: GameBootContext,
    inputs: { support: XrSupport; boot: XrBoot; inputModule: InputModule },
    options: RunHostOptions,
  ): Promise<import('./types').HostXr | undefined> {
    return options.xr ? options.xr(inputs) : Promise.resolve(undefined);
  }

  /**
   * Decide when the host publishes readiness and which optional labels it includes.
   *
   * @param context Running page services.
   * @param frame Rendered frame number.
   * @returns Labels when ready, or null to keep waiting.
   */
  readiness(context: GameHostContext, frame: number): { characters?: string } | null {
    return frame < 3 ? null : { characters: this.readyCharacters(context) };
  }

  /**
   * Feature providers, optionally using choices made during prepare.
   *
   * @param context Parsed page choices.
   * @param multiplayer Chosen room options.
   * @param options Host configuration.
   * @returns Providers for the definition's features.
   */
  features(
    context: GameBootContext,
    multiplayer: PageRoomOptions | undefined,
    options: RunHostOptions,
  ): FeatureTable {
    return options.features?.(context, multiplayer) ?? {};
  }

  /**
   * Custom HUD, character bridge and presentation policy for the host adapter.
   *
   * @param _context Parsed page choices.
   * @param _engine Booted engine.
   * @param _characters Feature-provided characters.
   * @returns Adapter customisations; the host supplies modules and the world bridge.
   */
  adapterOptions(
    _context: GameBootContext,
    _engine: Engine,
    _characters: HostCharacters | undefined,
  ): Omit<EngineAdapterOptions, 'modules' | 'thing'> {
    return {};
  }

  /**
   * Input choices. Capture and test pages do not require pointer lock.
   *
   * @param context Parsed page choices.
   * @returns Input options.
   */
  inputOptions(context: GameBootContext): InputOptions {
    return {
      pointerLock: !context.testMode,
      target: context.canvas,
      touch: { sticks: 'both' },
      overlay: true,
    };
  }

  /**
   * Physics choices; null omits physics. A non-predicting room client always omits it.
   *
   * @param _context Parsed page choices.
   * @returns Physics options, supplied by a game's instance.
   */
  physicsOptions(_context: GameBootContext): PhysicsOptions | null {
    return null;
  }

  /**
   * Page modules following physics and input. Override to add or configure modules.
   *
   * @param _context Parsed page choices.
   * @returns Audio, splats and made-world support by default.
   */
  pageModules(_context: GameBootContext): EngineModule[] {
    return [audio(), splat(), world()];
  }

  /**
   * Load the start level's place or a made world, with the pilot's fallback lights.
   * Guest-free pages have no default arena; override to supply their scene.
   *
   * @param context Parsed page choices.
   * @param engine Booted engine.
   * @param options Game-owned asset and collider configuration.
   * @returns Completion of scene loading.
   */
  async setupScene(
    context: GameBootContext,
    engine: Engine,
    options: RunHostOptions,
  ): Promise<void> {
    if (options.worldUrl) {
      await engine.get('world').load(options.worldUrl);
      return;
    }
    if (!context.guest) return;
    this.setupLights(context, engine);
    const start = context.levelName || context.definition.startLevel || 'main';
    const level =
      context.definition.levels?.[start] ??
      (start === 'main' ? context.definition.level : undefined);
    let place = level?.place;
    if (place === undefined && engine.assets.entry('env.arena')) place = 'env.arena';
    if (place == null) return;
    await engine.assets.load(place);
    engine.get('splat').add(place);
    if ((!context.online || context.predict) && engine.modules.has('physics'))
      await options.collider?.(
        engine,
        place === 'env.arena' ? undefined : engine.assets.entry(place)?.collider?.src,
      );
  }

  /**
   * Fallback place lights; override when a game supplies a lighting block.
   *
   * @param _context Parsed page choices.
   * @param engine Booted engine.
   */
  setupLights(_context: GameBootContext, engine: Engine): void {
    const sky = new HemisphereLight(0xbfd4ff, 0x30302c, 1.4);
    const sun = new DirectionalLight(0xfff3e0, 2.1);
    sun.position.set(6, 12, 4);
    engine.scene.add(sky, sun);
  }

  /**
   * Bind scene services once features and the adapter are available.
   * Async binding completes before guest attachment.
   *
   * @param _context Running page services.
   */
  bind(_context: GameHostContext): void | Promise<void> {}

  /**
   * Install game-specific browser test hooks, only in test mode.
   *
   * @param _context Running page services.
   */
  installTestHooks(_context: GameHostContext): void {}

  /**
   * Init options for the local guest, after online attachment has been considered.
   *
   * @param context Running page services.
   * @returns Serialized guest options, or undefined for the guest defaults.
   */
  loopOptions(context: GameHostContext): string | undefined {
    return context.levelName ? JSON.stringify({ level: context.levelName }) : undefined;
  }

  /**
   * Bind page UI and persistence after the guest has initialized and the host's start handler is registered
   * (so a page may start the game at once), before engine.start().
   *
   * @param _context Running page services, including the online hero when present.
   * @param _sandbox Loaded guest, available for liveness checks.
   */
  afterAttach(_context: GameHostContext, _sandbox: Sandbox): void {}

  /**
   * Whether player starts and later canvas clicks request pointer lock.
   * Capture and playtest starts never request it.
   *
   * @param _context Parsed page choices.
   * @returns True by default; false keeps a page's pointer free for UI or side views.
   */
  pointerLockOnStart(_context: GameBootContext): boolean {
    return true;
  }

  /**
   * Play callback; pointer-lock policy remains in the engine host.
   *
   * @param _reason Why Play started.
   */
  onStart(_reason: Required<StartOptions>['reason']): void {
    document.getElementById('hint')?.classList.add('hidden');
  }

  /**
   * Hero entity for XR follow views; templates can use their character roster.
   *
   * @param _context Running page services.
   * @returns No hero by default.
   */
  hero(_context: GameHostContext): number {
    return 0;
  }

  /**
   * Character readiness label. Override for alternate character representations.
   *
   * @param context Running page services.
   * @returns Label published to capture and playtest.
   */
  readyCharacters(context: GameHostContext): string {
    return context.characters ? 'on' : 'off';
  }

  /**
   * Route a legacy load callback's text through the host failure policy. Character
   * bridges expose strings, so recognise browser network messages before the
   * structured error reaches the engine failure card. Other load errors remain crashes.
   *
   * @param message The loader's original failure message.
   * @returns The failure hook's handled result.
   * @example
   * import { GameInstance } from 'gameable/game-host';
   * const page = new GameInstance();
   * page.onLoadFailure('TypeError: Failed to fetch');
   */
  onLoadFailure(message: string): 'handled' {
    const error = new Error(message);
    if (isNetworkFailureText(message)) Object.assign(error, { code: 'GAMEABLE_ASSET_NETWORK' });
    return this.onFailure(error);
  }

  /**
   * Report a failed boot or dead online loop and leave its seat. Return handled in an override
   * to replace this policy. Page errors are routed here only with capturePageErrors.
   *
   * @param error Failure to show.
   * @returns Handled, after the default failure card and room cleanup.
   */
  onFailure(error: unknown): 'handled' {
    let cause = error;
    for (let depth = 0; depth < 5 && cause instanceof Error; depth += 1) {
      if ('code' in cause && cause.code === 'GAMEABLE_ASSET_NETWORK') break;
      if (isNetworkFailureText(cause.message)) {
        error = Object.assign(
          new Error('The game could not finish downloading.', { cause: error }),
          {
            code: 'GAMEABLE_ASSET_NETWORK',
          },
        );
        break;
      }
      cause = cause.cause;
    }
    showGameFailure(error);
    leaveRoom(this.engine);
    return 'handled';
  }
}
