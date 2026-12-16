import { afterEach, describe, expect, it, vi } from 'vitest';

import { withCoreBytes } from './coreBytes.js';

const getCoreModule = (): Promise<WebAssembly.Module> => Promise.reject(new Error('unused'));

describe('withCoreBytes', () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the page's own bytes loader", () => {
    const getCoreBytes = vi.fn<(path: string) => Promise<Uint8Array<ArrayBuffer>>>();
    const guest = withCoreBytes({
      guestModuleUrl: 'https://a.example/g/game.js',
      getCoreModule,
      getCoreBytes,
    });
    expect(guest.getCoreBytes).toBe(getCoreBytes);
  });

  it('fetches each core file beside the guest module when the page gives only compiled modules', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(new Uint8Array([0, 97, 115, 109])));
    vi.stubGlobal('fetch', fetchImpl);
    const guest = withCoreBytes({
      guestModuleUrl: 'https://a.example/play/abc/guest/game.js',
      getCoreModule,
    });
    expect([...(await guest.getCoreBytes('game.core.wasm'))]).toEqual([0, 97, 115, 109]);
    expect(fetchImpl).toHaveBeenCalledWith('https://a.example/play/abc/guest/game.core.wasm');
  });

  it('fails loudly on a missing core file', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(new Response('no', { status: 404 })),
    );
    const guest = withCoreBytes({
      guestModuleUrl: 'https://a.example/guest/game.js',
      getCoreModule,
    });
    await expect(guest.getCoreBytes('game.core.wasm')).rejects.toThrow('game.core.wasm: HTTP 404');
  });
});
