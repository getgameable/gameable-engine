import type { GameDefinition, HostApi } from '@gameable/sdk';
import { createSandbox, type Sandbox, type WasmSandboxOptions } from '../sandbox';

// Keep literal Vite property accesses so the plugin can replace them in packaged code.
declare global {
  interface ImportMetaEnv {
    readonly GAMEABLE_MODE: 'direct' | 'wasm';
    readonly GAMEABLE_GUEST_URL: string;
  }
}

/**
 * Resolve the compiled guest relative to the page, including its memory-capped core loader.
 *
 * @param url Plugin-provided guest URL, or an explicit guest location.
 * @returns Loaders shared by the page sandbox and Play Solo.
 * @example
 * import { wasmGuest } from 'gameable/host';
 * const guest = wasmGuest('/guest/game.js');
 * console.log(guest.guestModuleUrl);
 */
export function wasmGuest(
  url = import.meta.env.GAMEABLE_GUEST_URL,
): Required<Pick<WasmSandboxOptions, 'guestModuleUrl' | 'getCoreBytes' | 'getCoreModule'>> {
  const base = new URL(url, location.href);
  return {
    guestModuleUrl: base.href,
    getCoreModule: (path) => WebAssembly.compileStreaming(fetch(new URL(path, base).href)),
    getCoreBytes: (path) =>
      fetch(new URL(path, base).href).then(async (r) => new Uint8Array(await r.arrayBuffer())),
  };
}

/**
 * Create the same guest in development and compiled builds.
 *
 * @param host Host services.
 * @param definition Game definition.
 * @param options Mode and guest URL overrides for embeddings without the Vite plugin.
 * @param options.mode Direct or compiled guest.
 * @param options.guestUrl Compiled guest location.
 * @returns The loaded sandbox.
 * @example
 * import { makeSandbox } from 'gameable/host';
 * const sandbox = await makeSandbox(host, game, { mode: 'direct' });
 */
export async function makeSandbox(
  host: HostApi,
  definition: GameDefinition,
  options: { mode?: 'direct' | 'wasm'; guestUrl?: string } = {},
): Promise<Sandbox> {
  return (options.mode ?? import.meta.env.GAMEABLE_MODE) === 'wasm'
    ? createSandbox({ mode: 'wasm', ...wasmGuest(options.guestUrl), host })
    : createSandbox({ mode: 'direct', game: definition, host });
}
