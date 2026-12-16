import { afterEach, expect, it, vi } from 'vitest';
import type { HostApi } from '@gameable/sdk';
import { createSandbox } from '../sandbox';
import { makeSandbox, wasmGuest } from './sandbox';

vi.mock('../sandbox', () => ({ createSandbox: vi.fn() }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it('passes the exact definition and host to direct mode', async () => {
  const host = {} as HostApi;
  const definition = {};
  vi.stubEnv('GAMEABLE_MODE', 'wasm');
  await makeSandbox(host, definition, { mode: 'direct' });
  expect(createSandbox).toHaveBeenCalledWith({ mode: 'direct', host, game: definition });
});

it('uses the plugin mode and resolves compiled cores relative to the guest module', async () => {
  vi.stubGlobal('location', { href: 'https://game.example/play/' });
  vi.stubEnv('GAMEABLE_MODE', 'wasm');
  const fetchCore = vi.fn().mockResolvedValue(new Response(new Uint8Array([0, 97, 115, 109])));
  vi.stubGlobal('fetch', fetchCore);
  await makeSandbox({} as HostApi, {}, { guestUrl: './guest/game.js' });
  expect(createSandbox).toHaveBeenCalledWith(
    expect.objectContaining({
      mode: 'wasm',
      guestModuleUrl: 'https://game.example/play/guest/game.js',
    }),
  );
  const guest = wasmGuest('./guest/game.js');
  expect(await guest.getCoreBytes('core.wasm')).toEqual(new Uint8Array([0, 97, 115, 109]));
  expect(fetchCore).toHaveBeenCalledWith('https://game.example/play/guest/core.wasm');
});
