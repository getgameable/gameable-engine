import { describe, expect, it, vi } from 'vitest';

const initJolt = vi.hoisted(() => vi.fn());

vi.mock('jolt-physics/wasm', () => ({ default: initJolt }));

import { isJoltLoaded, loadJolt } from './jolt';

describe('loadJolt after a failed load', () => {
  it('does not poison the singleton: a later call with a correct url proceeds', async () => {
    const fakeModule = { destroy: () => undefined };
    initJolt
      .mockRejectedValueOnce(new Error('expected magic word 00 61 73 6d, found 3c 21 64 6f'))
      .mockResolvedValueOnce(fakeModule);

    await expect(loadJolt({ wasmUrl: 'bad' })).rejects.toThrow(/magic word/);
    expect(isJoltLoaded()).toBe(false);

    await expect(loadJolt({ wasmUrl: 'good' })).resolves.toBe(fakeModule);
    expect(isJoltLoaded()).toBe(true);
    expect(initJolt).toHaveBeenCalledTimes(2);

    // Once loaded, a different url is still refused.
    expect(() => loadJolt({ wasmUrl: 'other' })).toThrow(/refusing to load a second Jolt module/);
  });
});
