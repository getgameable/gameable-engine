/**
 * The guest runtime: the WIT `game` interface implemented over plain JS.
 *
 * One `createGuest` call is one game instance. The same runtime backs both
 * sandbox modes — `mode: 'wasm'` reaches it through
 * `packages/sdk/src/wit/entry.ts`, `mode: 'direct'` calls it in the host's own
 * realm — which is what makes the parity test meaningful: a divergence is a
 * bug, not a configuration difference.
 *
 * Tick order is fixed and documented, because determinism depends on it:
 *
 * 1. decode `frame-input` into preallocated storage, every player's input
 *    into its own slot; apply `player-joined` / `player-left` (on the
 *    authority, spawn or despawn `definition.player` for that player)
 * 2. ingest rigid-body transforms (stride 15) into `Transform` / `Velocity`,
 *    for the guest to read; the host already drew them, so they are not packed
 *    back out
 * 3. built-in look accumulator
 * 4. built-in velocity integration for body-less entities
 * 5. actor beginPlay, tick/clientTick, overlaps/hits, life spans and deferred destroys
 * 6. user `systems[]` that run in this role, in declaration order
 * 7. user `update()`
 * 8. guest-side actor attachment transforms and body teleports
 * 9. built-in camera rig
 * 10. pack `frame-output.transforms` (stride 12) and the command list
 *
 * The pieces are in `guest/`: the context (`context.ts`), the built-in systems
 * (`BuiltinSystems.ts`), `init` (`initGuest.ts`) and `tick` (`tickGuest.ts`).
 */
import { DEFAULT_MAX_ENTITIES, getMaxEntities } from './ecs';
import { createGuestParts, guard, initGuest, tickGuest } from './guest';
import { setLogSink, setRandomSource } from './preludeRuntime';
import { readSnapshot, writeSnapshot } from './save';
import {
  checkRealm,
  claimRealm,
  releaseRealm,
  requireRuntime,
  setActiveRuntime,
  type RuntimeState,
} from './state';
import type { GameDefinition } from './defineGame';
import type { FrameInput, FrameOutput, GameConfig, GuestExports, HostApi } from './types';
import { rehydrateReload } from './guest/devReload';

// Keep the literal Vite property accesses below: casts or optional chains around
// import.meta prevent the plugin's compile-time define from matching the flag.
declare global {
  interface ImportMetaEnv {
    DEV: boolean;
    GAMEABLE_DEV_RELOAD?: boolean;
  }
  interface ImportMeta {
    readonly env: ImportMetaEnv;
  }
}

/** A guest instance: the five WIT exports plus a liveness flag. */
export interface Guest extends GuestExports {
  /** True once the runtime has given up on user code. */
  readonly dead: boolean;
  /** The runtime, for tests and tooling. */
  readonly state: RuntimeState;
  /**
   * Restore an older build, migrating actor props by name and typeof.
   * Throws `snapshot-version-mismatch` when a kept prop changes type.
   * This overwrites the realm's shared stores, just like ordinary restore.
   *
   * @param state A snapshot from an older build of this game.
   * @example nextGuest.restoreAcrossBuild(oldGuest.snapshot());
   */
  restoreAcrossBuild(state: ArrayLike<number>): void;
  /**
   * Dev-only: rehydrate a freshly booted host through normal lifecycle commands.
   *
   * @example guest.rehydrateReload?.(saved, output => applyOutput(adapter, output));
   */
  rehydrateReload?: (state: Uint8Array, apply: (output: FrameOutput) => void) => () => void;
}

/**
 * Create a guest from a host and a game definition.
 *
 * @param host The host services, in guest-side JS shapes.
 * @param definition The result of `defineGame`.
 * @returns The five WIT exports, plus `dead` and `state`.
 *
 * @example
 * ```ts
 * import { createGuest } from 'gameable';
 * import { createMockHost, createFrameInput } from 'gameable/test';
 *
 * const guest = createGuest(createMockHost(), game);
 * guest.init({ seed: 1, fixedHz: 60, viewportWidth: 1, viewportHeight: 1, devMode: true });
 * const out = guest.tick(createFrameInput({ frame: 0 }));
 * ```
 */
export function createGuest(host: HostApi, definition: GameDefinition): Guest {
  const parts = createGuestParts(
    host,
    definition,
    definition.world?.maxEntities ?? DEFAULT_MAX_ENTITIES,
  );
  const { rt, ctx } = parts;

  const guestInit = (config: GameConfig): void => {
    initGuest(parts, config);
  };

  const guestTick = (frameInput: FrameInput): FrameOutput => tickGuest(parts, frameInput);

  const guestShutdown = (): void => {
    const previous = setActiveRuntime(rt);
    try {
      const shutdown = definition.shutdown;
      if (shutdown) guard(host, 'shutdown()', shutdown, ctx);
    } finally {
      setActiveRuntime(previous);
      setRandomSource(null);
      setLogSink(null);
      releaseRealm(rt);
    }
  };

  const guestSnapshot = (): Uint8Array => {
    checkRealm(rt);
    const previous = setActiveRuntime(rt);
    try {
      return writeSnapshot(rt, definition.snapshot?.());
    } finally {
      setActiveRuntime(previous);
    }
  };

  const guestRestore = (state: ArrayLike<number>, crossBuild = false): void => {
    const previous = setActiveRuntime(rt);
    try {
      // Restoring rewrites the component stores: this runtime owns them again.
      claimRealm(rt);
      const user = readSnapshot(rt, state);
      // `readSnapshot` resets the world, which drops every registered query.
      parts.builtins.forgetQuery();
      if (crossBuild) definition.restore?.(user, { crossBuild: true });
      else definition.restore?.(user);
      rt.dead = false;
      rt.failures = 0;
    } finally {
      setActiveRuntime(previous);
    }
  };

  const guest: Guest = {
    init: guestInit,
    tick: guestTick,
    shutdown: guestShutdown,
    snapshot: guestSnapshot,
    restore: guestRestore,
    restoreAcrossBuild: (state) => {
      guestRestore(state, true);
    },
    get dead() {
      return rt.dead;
    },
    state: rt,
  };
  if (
    typeof import.meta.env !== 'undefined' &&
    import.meta.env.DEV &&
    import.meta.env.GAMEABLE_DEV_RELOAD
  ) {
    guest.rehydrateReload = (bytes, apply) =>
      rehydrateReload(parts, bytes, guestRestore, guestSnapshot, apply);
  }
  return guest;
}

/**
 * The entity ceiling the built-in components are currently sized for.
 *
 * @returns The configured maximum.
 *
 * @example
 * ```ts
 * import { maxEntities } from 'gameable';
 *
 * console.log(maxEntities()); // 4096
 * ```
 */
export function maxEntities(): number {
  return getMaxEntities();
}

/**
 * The runtime the SDK facades are currently bound to.
 *
 * @returns The active runtime.
 * @throws When called outside `init`, a system, `update` or `shutdown`.
 */
export function activeRuntime(): RuntimeState {
  return requireRuntime();
}
