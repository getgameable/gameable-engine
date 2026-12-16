import { afterEach, expect, it, vi } from 'vitest';
import type { EngineContext } from '@gameable/core';
import { loadJolt } from './jolt';
import { physics } from './module';

vi.mock('./jolt', () => ({ loadJolt: vi.fn() }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each(['reject', 'throw'])(
  'reports fatal physics and preserves a Jolt %s failure',
  async (mode) => {
    const cause = new Error('wasm unavailable');
    if (mode === 'reject') vi.mocked(loadJolt).mockRejectedValue(cause);
    else
      vi.mocked(loadJolt).mockImplementation(() => {
        throw cause;
      });
    const dispatch = vi.fn<(event: CustomEvent<unknown>) => boolean>(() => true);
    vi.stubGlobal('dispatchEvent', dispatch);
    await expect(physics().init({ events: {} } as EngineContext)).rejects.toBe(cause);
    expect(dispatch).toHaveBeenCalledOnce();
    expect(dispatch.mock.calls[0][0].detail).toEqual({
      code: 'GAMEABLE_PHYSICS_FAILED',
      severity: 'fatal',
      phase: 'physics',
      source: '@gameable/physics-jolt',
      message: 'The game could not start its physics: wasm unavailable',
    });
  },
);

it.each([
  new TypeError('Failed to fetch'),
  new WebAssembly.RuntimeError('Aborted(both async and sync fetching of the wasm failed)'),
  new Error('Jolt init failed', { cause: { code: 'GAMEABLE_ASSET_NETWORK' } }),
])(
  'reports a Jolt download failure as network and preserves the original rejection: %s',
  async (cause) => {
    vi.mocked(loadJolt).mockRejectedValue(cause);
    const dispatch = vi.fn<(event: CustomEvent<unknown>) => boolean>(() => true);
    vi.stubGlobal('dispatchEvent', dispatch);
    await expect(physics().init({ events: {} } as EngineContext)).rejects.toBe(cause);
    expect(dispatch.mock.calls[0][0].detail).toMatchObject({
      code: 'GAMEABLE_ASSET_NETWORK',
      severity: 'fatal',
      phase: 'physics',
    });
  },
);

it('keeps a wasm compile error as a physics failure', async () => {
  vi.mocked(loadJolt).mockRejectedValue(new WebAssembly.CompileError('expected magic word'));
  const dispatch = vi.fn<(event: CustomEvent<unknown>) => boolean>(() => true);
  vi.stubGlobal('dispatchEvent', dispatch);
  await expect(physics().init({ events: {} } as EngineContext)).rejects.toThrow(
    'expected magic word',
  );
  expect(dispatch.mock.calls[0][0].detail).toMatchObject({ code: 'GAMEABLE_PHYSICS_FAILED' });
});
