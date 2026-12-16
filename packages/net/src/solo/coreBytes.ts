/**
 * The raw-bytes loader Play Solo's capped guest needs, for a page that gives
 * only `getCoreModule` (the race template, and every game copied from it).
 */
import type { WasmGuest } from '../server/room/createEngineRoomGame.js';

/**
 * The guest with `getCoreBytes`: its own when it has one, otherwise a fetch of
 * each core file beside `guestModuleUrl`, where `jco transpile` writes them.
 * An explicit memory cap clamps those bytes before compiling, so without this a
 * page that gives only compiled modules cannot start Play Solo at all.
 *
 * @param guest The page's wasm guest.
 * @returns The same guest, with a bytes loader.
 *
 * @example
 * ```ts
 * const guest = withCoreBytes({ guestModuleUrl: '/guest/game.js', getCoreModule });
 * const bytes = await guest.getCoreBytes('game.core.wasm');
 * ```
 */
export function withCoreBytes(
  guest: WasmGuest,
): WasmGuest & Required<Pick<WasmGuest, 'getCoreBytes'>> {
  if (guest.getCoreBytes) return { ...guest, getCoreBytes: guest.getCoreBytes };
  const base = new URL(
    String(guest.guestModuleUrl),
    (globalThis as { location?: Location }).location?.href,
  );
  return {
    ...guest,
    getCoreBytes: async (path) => {
      const response = await fetch(new URL(path, base).href);
      if (!response.ok) throw new Error(`${path}: HTTP ${String(response.status)}`);
      return new Uint8Array(await response.arrayBuffer());
    },
  };
}
