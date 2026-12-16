import { describe, expect, it, vi } from 'vitest';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
import { GAME_EXPORT } from './guestExport';
import { createSandbox, type GuestNamespace, type Instantiate } from './sandbox';
import { emptyOutput } from './sandboxFailure';

const PAGE = 65536;
const MEMORY = Uint8Array.from([
  0, 97, 115, 109, 1, 0, 0, 0, 5, 3, 1, 0, 1, 7, 10, 1, 6, 109, 101, 109, 111, 114, 121, 2, 0,
]);

/**
 * Load an actual core memory behind a controllable guest namespace.
 *
 * @param grow Number of pages allocated each tick.
 * @param hard Whether to use raw bytes (hard maximum) or explicitly trusted compiled-only loading.
 * @param failInit Throw from init instead of running.
 * @returns The sandbox and its captured log.
 */
async function load(grow: number, hard: boolean, failInit = false) {
  const host = createMockHost();
  const log = vi.spyOn(host, 'log');
  const tick = vi.fn();
  const instantiate: Instantiate = async (getCore, _imports, instantiateCore) => {
    const instance = await instantiateCore(await getCore('game.core.wasm'));
    const memory = instance.exports.memory as WebAssembly.Memory;
    const guest: GuestNamespace = {
      init: () => {
        if (failInit) throw new Error('hostile init');
      },
      tick: () => {
        tick();
        memory.grow(grow);
        return emptyOutput();
      },
      snapshot: () => new Uint8Array(),
      restore: () => undefined,
      shutdown: () => undefined,
    };
    return { [GAME_EXPORT]: guest };
  };
  const sandbox = await createSandbox({
    mode: 'wasm',
    host,
    instantiate,
    memoryLimitBytes: hard ? 2 * PAGE : null,
    getCoreModule: () =>
      hard
        ? Promise.reject(new Error('bounded guest must load bytes'))
        : WebAssembly.compile(MEMORY),
    ...(hard ? { getCoreBytes: () => Promise.resolve(MEMORY) } : {}),
  });
  return { sandbox, log, tick };
}

describe('sandbox memory containment', () => {
  it('kills a growing guest, logs once, drops its output and leaves a second guest running', async () => {
    const bad = await load(2, true);
    const good = await load(0, true);
    bad.sandbox.init(createGameConfig());
    good.sandbox.init(createGameConfig());
    bad.sandbox.tick(createFrameInput());
    expect(bad.sandbox.dead).toBe(true);
    expect(bad.sandbox.error?.message).toMatch(/memory|grow/i);
    bad.sandbox.tick(createFrameInput());
    expect(bad.tick).toHaveBeenCalledTimes(1);
    expect(bad.log).toHaveBeenCalledTimes(1);
    good.sandbox.tick(createFrameInput());
    expect(good.sandbox.dead).toBe(false);
    expect(good.tick).toHaveBeenCalledTimes(1);
  });

  it('contains repeated large allocations with the raw-byte hard maximum', async () => {
    const { sandbox } = await load(1, true);
    sandbox.init(createGameConfig());
    sandbox.tick(createFrameInput());
    expect(sandbox.dead).toBe(false);
    sandbox.tick(createFrameInput());
    expect(sandbox.dead).toBe(true);
  });

  it('reports an init exception and latches the guest dead', async () => {
    const { sandbox, log, tick } = await load(0, true, true);
    expect(() => {
      sandbox.init(createGameConfig());
    }).toThrow('hostile init');
    sandbox.tick(createFrameInput());
    expect(tick).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
  });
});

it('latches a caught runtime allocator error and discards the failed frame', async () => {
  const host = createMockHost();
  const sandbox = await createSandbox({
    mode: 'wasm',
    host,
    memoryLimitBytes: null,
    getCoreModule: () => WebAssembly.compile(MEMORY),
    instantiate: (_getCore, imports) =>
      Promise.resolve({
        [GAME_EXPORT]: {
          init: () => undefined,
          tick: () => {
            (imports['gameable:engine/env'] as { log(level: string, message: string): void }).log(
              'error',
              'system[0] threw: InternalError: out of memory',
            );
            return emptyOutput();
          },
          snapshot: () => new Uint8Array(),
          restore: () => undefined,
          shutdown: () => undefined,
        },
      }),
  });
  sandbox.init(createGameConfig());
  sandbox.tick(createFrameInput());
  expect(sandbox.dead).toBe(true);
  expect(sandbox.error?.message).toContain('memory allocation failed');
});

it('rejects compiled-only loaders with an explicit memory cap', async () => {
  await expect(
    createSandbox({
      mode: 'wasm',
      host: createMockHost(),
      memoryLimitBytes: 2 * PAGE,
      instantiate: () => Promise.reject(new Error('must reject before instantiate')),
      getCoreModule: () => WebAssembly.compile(MEMORY),
    }),
  ).rejects.toThrow(/requires getCoreBytes/);
});

it('keeps compiled-only trusted pages on the default cap, checked after calls', async () => {
  let instantiated = false;
  await createSandbox({
    mode: 'wasm',
    host: createMockHost(),
    instantiate: () => {
      instantiated = true;
      return Promise.reject(new Error('stop after the loader check'));
    },
    getCoreModule: () => WebAssembly.compile(MEMORY),
  }).catch((error: unknown) => {
    expect(String(error)).toContain('stop after the loader check');
  });
  expect(instantiated).toBe(true);
});

it('allows compiled-only trusted guests only when the memory cap is explicitly disabled', async () => {
  const { sandbox, tick } = await load(4, false);
  sandbox.init(createGameConfig());
  sandbox.tick(createFrameInput());
  expect(sandbox.dead).toBe(false);
  expect(tick).toHaveBeenCalledTimes(1);
});
