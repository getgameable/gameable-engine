/**
 * The sandbox: one game module, in one of two modes, behind one interface.
 *
 * `mode: 'wasm'` loads a `jco transpile`d component. `mode: 'direct'` runs the
 * very same SDK runtime in the host's own realm, with no build step — that is
 * what `npm run dev` uses. The two must stay bit-identical; `tests/boundary/`
 * hashes both and fails if they drift.
 *
 * A guest trap **permanently poisons** a component instance: every later call
 * fails with `cannot enter component instance`. The sandbox therefore latches
 * `dead` on the first failure and stops calling in; the host's job is to build
 * a new sandbox, not to retry.
 */
import { createGuest } from '@gameable/sdk';
import { startGame } from './start';
import type {
  FrameOutput,
  GameDefinition,
  HostApi,
  HostFrameInput,
  HostGameConfig,
} from '@gameable/sdk';
const EMPTY_VEHICLES = new Float32Array(0);
import { quantizeInput } from './abi';
import { createGuestGuard, guestKinds, type GuestGuard } from './guest-kinds';
import { gameNamespace } from './guestExport';
import { hostBindings } from './host-bindings';
import { guestErrorMapper } from './guestSourceMap';
import { emptyOutput, toError } from './sandboxFailure';
import { limitMemory } from './limitMemory';
import { GuestMemory } from './guestMemory';
import { minimalWasi, type MinimalWasiOptions } from './wasi-stubs';

/** One loaded game module. */
export interface Sandbox {
  /** How this sandbox runs its guest. */
  readonly mode: 'direct' | 'wasm';
  /** Dev-only: publish reload services once the initial host output has been applied. */
  devReload?: (apply: (output: FrameOutput) => void) => void;
  /** Call once, before the first `tick`. */
  init(config: HostGameConfig): void;
  /** One fixed simulation step. */
  tick(input: HostFrameInput): FrameOutput;
  /** Release guest-side resources. No further calls follow. */
  shutdown(): void;
  /** Serialise the whole guest state. */
  snapshot(): Uint8Array;
  /** Restore a state produced by `snapshot` from the same build. */
  restore(state: Uint8Array): void;
  /**
   * True once the guest has trapped or failed. A dead sandbox returns a safe
   * empty frame forever; rebuild it.
   */
  readonly dead: boolean;
  /** Why the sandbox died, when it did. */
  readonly error: Error | null;
}

/** Run the game's TypeScript directly, in the host realm. */
export interface DirectSandboxOptions {
  mode: 'direct';
  /** The game's `defineGame` result. */
  game: GameDefinition;
  /** Host services the guest imports. */
  host: HostApi;
}

/**
 * The `instantiate` a `jco transpile --instantiation async` module exports.
 *
 * It resolves to the component's exports by name; the host reads only the
 * versioned `gameable:engine/game@0.2.0` one (see `gameNamespace`).
 */
export type Instantiate = (
  getCoreModule: (path: string) => Promise<WebAssembly.Module>,
  imports: Record<string, unknown>,
  instantiateCore: typeof WebAssembly.instantiate,
) => Promise<Record<string, unknown>>;

/** The `game` namespace the component exports. */
export interface GuestNamespace {
  init(config: HostGameConfig): void;
  tick(input: HostFrameInput): FrameOutput;
  shutdown(): void;
  snapshot(): Uint8Array;
  restore(state: Uint8Array): void;
}

/** Load a `jco transpile`d component. */
export interface WasmSandboxOptions {
  mode: 'wasm';
  /**
   * URL of the transpiled `game.js`; also locates lazy source maps when `instantiate` is given.
   * Dynamically imported, so bundlers see a runtime specifier.
   */
  guestModuleUrl?: string | URL;
  /**
   * The transpiled module's `instantiate`, when it is already imported. Pass jco's own
   * function, not a wrapper round it: what the game was compiled with is read from its
   * text (`guest-kinds.ts`), and a game whose lists cannot be read is handed only the
   * kinds of event and of asset the contract first had.
   */
  instantiate?: Instantiate;
  /** Compile one of the nine core wasm files by its relative path. */
  getCoreModule: (path: string) => Promise<WebAssembly.Module>;
  /** Raw core loader; required when memoryLimitBytes is set explicitly, so the cap is clamped before compilation. */
  getCoreBytes?: (path: string) => Promise<Uint8Array<ArrayBuffer>>;
  /** Host services the guest imports. */
  host: HostApi;
  /** Maximum total linear memory in bytes. Default 512 MiB. Null disables the cap for trusted guests; allocator failures are still checked after every call. */
  memoryLimitBytes?: number | null;
  /** WASI stub overrides. */
  wasi?: MinimalWasiOptions;
}

/** Either kind of sandbox. */
export type SandboxOptions = DirectSandboxOptions | WasmSandboxOptions;

/**
 * Wrap a guest namespace so a trap latches `dead` instead of cascading.
 *
 * @param guest The guest's five exports.
 * @param mode Which sandbox this is.
 * @param host Host services, used to log the failure.
 * @param guard For a compiled game: what leaves out the cases it was compiled without.
 * @param memory The component-wide linear-memory budget, absent in direct mode.
 * @param mapError Lazy compiled guest source position translator.
 * @returns The sandbox.
 */
function wrap(
  guest: GuestNamespace,
  mode: 'direct' | 'wasm',
  host: HostApi,
  guard: GuestGuard | null = null,
  memory: GuestMemory | null = null,
  mapError?: (text: string) => Promise<string>,
): Sandbox {
  // Direct mode calls the guest in this realm, so nothing rounds the f32
  // fields of `frame-input` for it. Do it here, or the two modes drift.
  const quantize = mode === 'direct';
  let dead = false;
  let error: Error | null = null;
  const fallback = emptyOutput();

  /**
   * Latch the sandbox dead.
   *
   * @param err The thrown value.
   * @param what The call that failed.
   * @returns The error, already logged.
   */
  function die(err: unknown, what: string): Error {
    const wrapped = toError(err, what);
    if (!dead) {
      dead = true;
      error = wrapped;
      const text = `${mode} sandbox is dead: ${wrapped.stack ?? wrapped.message}`;
      host.log('error', text);
      if (mapError)
        void mapError(text).then((mapped) => {
          if (mapped !== text) {
            wrapped.stack = mapped;
            host.log('error', mapped);
          }
        });
    }
    return wrapped;
  }

  return {
    mode,
    get dead() {
      return dead;
    },
    get error() {
      return error;
    },
    init(config: HostGameConfig): void {
      if (dead) throw error ?? new Error('sandbox is dead');
      try {
        memory?.check();
        guest.init(config);
        memory?.check();
      } catch (err) {
        throw die(err, 'init');
      }
    },
    tick(input: HostFrameInput): FrameOutput {
      if (dead) return fallback;
      try {
        input.vehicles ??= EMPTY_VEHICLES;
        if (guard !== null) guard.input(input);
        memory?.check();
        const output = guest.tick(quantize ? quantizeInput(input) : input);
        memory?.check();
        return output;
      } catch (err) {
        die(err, 'tick');
        return fallback;
      }
    },
    shutdown(): void {
      if (dead) return;
      try {
        memory?.check();
        guest.shutdown();
        memory?.check();
      } catch (err) {
        die(err, 'shutdown');
      }
    },
    snapshot(): Uint8Array {
      if (dead) throw error ?? new Error('sandbox is dead');
      try {
        memory?.check();
        const state = guest.snapshot();
        memory?.check();
        return state;
      } catch (err) {
        throw die(err, 'snapshot');
      }
    },
    restore(state: Uint8Array): void {
      if (dead) throw error ?? new Error('sandbox is dead');
      try {
        memory?.check();
        guest.restore(state);
        memory?.check();
      } catch (err) {
        throw die(err, 'restore');
      }
    },
  };
}

/**
 * Build a direct-mode sandbox, synchronously.
 *
 * @param options The game definition and host services.
 * @returns A sandbox running the SDK runtime in this realm.
 *
 * @example
 * ```ts
 * import { createDirectSandbox } from 'gameable/host';
 *
 * const sandbox = createDirectSandbox({ mode: 'direct', game, host });
 * ```
 */
export function createDirectSandbox(options: DirectSandboxOptions): Sandbox {
  const guest = createGuest(options.host, options.game);
  const sandbox = wrap(guest, 'direct', options.host);
  // Vite removes this entire branch from production bundles. The reload client
  // is injected only by the dev/direct plugin; no storage or reload policy lives here.
  if (
    typeof import.meta.env !== 'undefined' &&
    import.meta.env.DEV &&
    import.meta.env.GAMEABLE_DEV_RELOAD &&
    typeof window !== 'undefined'
  ) {
    sandbox.devReload = (apply) => {
      const page = globalThis as {
        __gameable?: {
          started?: boolean;
          pause?: {
            reasons(): readonly string[];
            push(reason: string): void;
            pop(reason: string): void;
          };
        };
      };
      window.dispatchEvent(
        new CustomEvent('gameable:direct-guest', {
          detail: {
            snapshot: () => {
              const metadata = new TextEncoder().encode(
                JSON.stringify({
                  started: page.__gameable?.started ?? guest.state.started,
                  pauses: page.__gameable?.pause?.reasons() ?? guest.state.pauseReasons,
                }),
              );
              const state = guest.snapshot();
              const bytes = new Uint8Array(4 + metadata.length + state.length);
              new DataView(bytes.buffer).setUint32(0, metadata.length, true);
              bytes.set(metadata, 4);
              bytes.set(state, 4 + metadata.length);
              return bytes;
            },
            restore: (state: Uint8Array) => {
              if (state.length < 4) throw new Error('Invalid reload state');
              const length = new DataView(
                state.buffer,
                state.byteOffset,
                state.byteLength,
              ).getUint32(0, true);
              if (length > state.length - 4) throw new Error('Invalid reload state');
              const saved = JSON.parse(new TextDecoder().decode(state.subarray(4, 4 + length))) as {
                started: boolean;
                pauses: string[];
              };
              if (
                typeof saved.started !== 'boolean' ||
                !Array.isArray(saved.pauses) ||
                !saved.pauses.every((reason) => typeof reason === 'string')
              )
                throw new Error('Invalid reload state');
              if (!guest.rehydrateReload) throw new Error('Reload helper unavailable');
              const freshStarted = guest.state.started;
              const freshReasons = [...(page.__gameable?.pause?.reasons() ?? [])];
              const rollback = guest.rehydrateReload(state.subarray(4 + length), apply);
              guest.state.started = saved.started;
              guest.state.pauseReasons.splice(0, guest.state.pauseReasons.length, ...saved.pauses);
              const resume = () => {
                const pause = page.__gameable?.pause;
                if (!pause) return;
                for (const reason of [...pause.reasons()]) pause.pop(reason);
                for (const reason of saved.pauses) pause.push(reason);
              };
              try {
                const playing = saved.started ? startGame({ reason: 'playtest' }) : undefined;
                resume();
                if (playing)
                  return playing.then(resume).catch((error: unknown) => {
                    rollback();
                    guest.state.started = freshStarted;
                    const pause = page.__gameable?.pause;
                    if (pause) {
                      for (const reason of [...pause.reasons()]) pause.pop(reason);
                      for (const reason of freshReasons) pause.push(reason);
                    }
                    throw error;
                  });
              } catch (error) {
                rollback();
                throw error;
              }
            },
            // Rehydration itself rolls the guest back before propagating an error.
            restart: () => {},
          },
        }),
      );
    };
  }
  return sandbox;
}

/**
 * Build a sandbox in either mode.
 *
 * @param options Direct or wasm configuration.
 * @returns The sandbox, once the component (if any) is instantiated.
 *
 * @example
 * ```ts
 * import { createSandbox } from 'gameable/host';
 *
 * const sandbox = await createSandbox({
 *   mode: 'wasm',
 *   guestModuleUrl: new URL('./guest/game.js', import.meta.url),
 *   getCoreModule: (p) => fetch(new URL(p, base)).then((r) => WebAssembly.compileStreaming(r)),
 *   getCoreBytes: (p) => fetch(new URL(p, base)).then(async (r) => new Uint8Array(await r.arrayBuffer())),
 *   host,
 * });
 * ```
 */
export async function createSandbox(options: SandboxOptions): Promise<Sandbox> {
  if (options.mode === 'direct') return createDirectSandbox(options);

  if (!options.instantiate && !options.guestModuleUrl)
    throw new Error('createSandbox({ mode: "wasm" }) needs guestModuleUrl or instantiate');
  const limit =
    options.memoryLimitBytes === undefined ? 512 * 1024 * 1024 : options.memoryLimitBytes;
  // An explicit cap must hold inside a call that never returns, so it needs the raw bytes to
  // clamp. A compiled-only loader on the default cap (trusted in-repo pages) is checked after calls.
  if (typeof options.memoryLimitBytes === 'number' && options.getCoreBytes === undefined)
    throw new Error(
      'An explicit guest memory limit requires getCoreBytes to clamp core memories before compilation; compiled-only getCoreModule runs only on the default cap (checked after calls) or with memoryLimitBytes: null',
    );
  const memory = new GuestMemory(limit);

  let instantiate = options.instantiate;
  if (!instantiate) {
    const mod = (await import(/* @vite-ignore */ String(options.guestModuleUrl))) as {
      instantiate?: Instantiate;
    };
    if (!mod.instantiate) {
      throw new Error(
        `${String(options.guestModuleUrl)} has no "instantiate" export; transpile with --instantiation async`,
      );
    }
    instantiate = mod.instantiate;
  }

  // A compiled game is never handed a case it was compiled without (a kind of event or of
  // asset added to the contract since): what it has is read from its own module's text.
  const host = options.host;
  const mapError = guestErrorMapper(options.guestModuleUrl);
  const guard = createGuestGuard(
    guestKinds(Function.prototype.toString.call(instantiate)),
    (line) => {
      host.log('warn', line);
    },
  );
  const bindings = hostBindings(host);
  const log = bindings['gameable:engine/env'].log;
  bindings['gameable:engine/env'].log = (level, message) => {
    if (level === 'error' && /out of memory|allocation failed/i.test(message))
      memory.failed(message);
    log(level, message);
    if (level === 'error' || level === 'warn')
      void mapError(message).then((mapped) => {
        if (mapped !== message) log(level, mapped);
      });
  };
  const describe = bindings['gameable:engine/assets'].describe;
  bindings['gameable:engine/assets'].describe = (id) => guard.asset(describe(id));
  const imports: Record<string, unknown> = { ...minimalWasi(options.wasi), ...bindings };
  const loadBytes = options.getCoreBytes;
  const getCore =
    loadBytes === undefined
      ? options.getCoreModule
      : async (path: string) =>
          WebAssembly.compile(
            limit === null ? await loadBytes(path) : limitMemory(await loadBytes(path), limit),
          );
  const root = await instantiate(getCore, imports, memory.instantiate);
  return wrap(gameNamespace(root), 'wasm', host, guard, memory, mapError);
}
