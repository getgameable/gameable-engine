import type { CreateEngineOptions, Engine, EngineModule, FeatureTable } from '@gameable/core';
import type { GameDefinition } from '@gameable/sdk';
import type { InputModule } from '@gameable/input';
import type { ChosenRoom, PageRoomOptions } from '@gameable/net/page';
import type { InPageAuthority } from '@gameable/net/solo';
import type { XrBoot, XrSupport } from '@gameable/xr/support';
import type { HostCharacters } from '@gameable/wasm-host';
import type { EngineAdapterHandle, GameSlot } from '@gameable/wasm-host';
import type { Sandbox } from '@gameable/wasm-host';
import type { GameInstance } from './GameInstance';

/**
 * Parsed page choices and game definition available to boot hooks.
 *
 * @example
 * import type { GameBootContext } from 'gameable/game-host';
 * function seedOf(context: GameBootContext) { return context.seed; }
 */
export interface GameBootContext {
  canvas: HTMLCanvasElement;
  query: URLSearchParams;
  testMode: boolean;
  seed: number;
  levelName: string;
  /** Whether this page has a guest. False supplies an empty definition to page hooks. */
  guest: boolean;
  definition: GameDefinition;
  online: boolean;
  predict: boolean;
}

/**
 * Running page services passed to test and binding hooks.
 *
 * @example
 * import type { GameHostContext } from 'gameable/game-host';
 * function engineOf(context: GameHostContext) { return context.engine; }
 */
export interface GameHostContext extends GameBootContext {
  engine: Engine;
  adapter: EngineAdapterHandle;
  characters: HostCharacters | undefined;
  hero: (() => number) | null;
  /** Services returned by feature binding, keyed by their declared name. */
  boundFeatures: ReadonlyMap<string, unknown>;
}

/**
 * Lazy multiplayer integration; the page owns room selection and client attachment.
 *
 * @example
 * import type { HostOnline } from 'gameable/game-host';
 * const load: () => Promise<HostOnline> = () => import('./online');
 */
export interface HostOnline {
  chooseOnlineRoom(
    definition: GameDefinition,
    seed: number,
    warn: (message: string) => void,
  ): Promise<ChosenRoom<InPageAuthority>>;
  attachOnline(
    room: ChosenRoom<InPageAuthority>,
    parts: {
      engine: Engine;
      adapter: EngineAdapterHandle;
      sandbox: Sandbox;
      slot: GameSlot;
      definition: GameDefinition;
      seed: number;
      predict: boolean;
      fail: (error: unknown) => void;
    },
  ): Promise<() => number>;
}

/**
 * Headset modules loaded only when the shared XR gate chooses the lighter path.
 *
 * @example
 * import type { HostXr } from 'gameable/game-host';
 * const headset: HostXr = { modules: [], bind() {} };
 */
export interface HostXr {
  modules: EngineModule[];
  bind(engine: Engine, adapter: EngineAdapterHandle, hero: () => number): void;
}

/**
 * Game-owned data and optional lazy integrations for the engine-owned page.
 *
 * @example
 * import { runHost, type RunHostOptions } from 'gameable/game-host';
 * const options: RunHostOptions = { game: () => import('./game') };
 * void runHost(options);
 */
export interface RunHostOptions {
  /**
   * Game loader, or false for an engine page without a guest. A loader may also
   * return false after resolving page inputs. Page mode skips features, online,
   * the game slot, sandbox and host loop; definition is an empty declaration in hooks.
   *
   * @example
   * import { runHost } from 'gameable/game-host';
   * void runHost({ game: false });
   */
  game: false | (() => Promise<{ default: GameDefinition } | false>);
  /** Class to construct, or a fresh instance carrying this session's menu choices. */
  instance?: (new () => GameInstance) | GameInstance;
  canvas?: HTMLCanvasElement;
  manifest?: (
    context: GameBootContext,
  ) => CreateEngineOptions['manifest'] | Promise<CreateEngineOptions['manifest']>;
  features?: (context: GameBootContext, multiplayer?: PageRoomOptions) => FeatureTable;
  collider?: (engine: Engine, source?: string) => Promise<void>;
  worldUrl?: string;
  online?: () => Promise<HostOnline>;
  xr?:
    | false
    | ((inputs: { support: XrSupport; boot: XrBoot; inputModule: InputModule }) => Promise<HostXr>);
  mode?: 'direct' | 'wasm';
  guestUrl?: string;
  debug?: boolean;
  /** Route uncaught page errors and rejections to onFailure; defaults to false. */
  capturePageErrors?: boolean;
  /** Default guest seed; a seed query still overrides it unless seedFromQuery is false. */
  seed?: number;
  /** Fixed-seed games can retain their seed even when a query supplies another. */
  seedFromQuery?: boolean;
  /** Allow level selection through the page query; defaults to true. */
  levelFromQuery?: boolean;
  /** Omit the engine badge for pages that did not offer one. */
  badge?: boolean;
  /** Disable canvas Play for games with a dedicated menu or keyboard start. */
  canvasStart?: boolean;
}
