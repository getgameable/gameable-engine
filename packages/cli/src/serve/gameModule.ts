/**
 * Load a trusted local game's `src/game.ts` on Node through the game's own Vite (its
 * config, so its `gameable()` plugin's resolve conditions apply), plus the
 * physics options the page uses, from `src/physicsOptions.ts`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  assertDefinitionSettings,
  definitionSettings,
  parseSettings,
  type PlayerSettings,
} from '@gameable/presentation/settings';
import { pathToFileURL } from 'node:url';

import type { GameDefinition } from '@gameable/sdk';

import { resolvePackageFile } from '../lib/paths.js';

/**
 * Jolt's options as plain data: what `physics()` takes on the page, minus the
 * page-only `wasmUrl`. Kept loose on purpose, so `game.json` can carry it.
 */
export type PhysicsData = Readonly<Record<string, unknown>>;

/** A game's definition and its physics options, loaded on this host. */
export interface GameModule {
  readonly definition: GameDefinition;
  /** Validated authored root settings.json, when present. */
  readonly settings?: PlayerSettings;
  readonly physics: PhysicsData;
  /** Where the physics options came from, for the log line. */
  readonly physicsFrom: string;
}

/** The part of Vite this file uses. */
export interface ViteServer {
  ssrLoadModule(url: string): Promise<Record<string, unknown>>;
  close(): Promise<void>;
}

/** The convention: one module the page and every host import. */
export const PHYSICS_OPTIONS_FILE = 'src/physicsOptions.ts';

/**
 * A Vite server for the game, in middleware mode: a module graph on this
 * host, so the game and the engine packages it is handed to share one copy
 * of each package (two copies of the SDK would mean two sets of component
 * stores).
 *
 * @param gameDir The game's directory.
 * @returns The server; `close()` it when done.
 * @throws {Error} When Vite is not installed in the game.
 */
export async function openGameVite(gameDir: string): Promise<ViteServer> {
  const vitePath = resolvePackageFile(gameDir, 'vite', 'dist/node/index.js');
  if (vitePath === undefined)
    throw new Error(`vite is not installed in ${gameDir}; run npm install`);
  const vite = (await import(pathToFileURL(vitePath).href)) as {
    createServer(config: object): Promise<ViteServer>;
    defaultServerConditions: readonly string[];
  };
  return vite.createServer({
    root: gameDir,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [sourceConditionsOnServer(vite.defaultServerConditions)],
  });
}

/**
 * The game's `gameable()` plugin sets `resolve.conditions`, which Vite applies to
 * the page only. Running the game on this host is the server environment, so
 * hand it the same `gameable-source` condition when the page has it.
 *
 * @param serverDefaults Vite's own server conditions, kept after ours.
 * @returns A Vite plugin, run after the game's own.
 */
function sourceConditionsOnServer(serverDefaults: readonly string[]): object {
  return {
    name: 'gameable-serve:server-conditions',
    enforce: 'post',
    config(config: { resolve?: { conditions?: unknown } }) {
      const page = config.resolve?.conditions;
      if (!Array.isArray(page) || !page.includes('gameable-source')) return undefined;
      return { ssr: { resolve: { conditions: ['gameable-source', ...serverDefaults] } } };
    },
  };
}

/**
 * Executes authored code on the host. Never use this for caller-supplied sources;
 * `bundle --untrusted` reads settings data and validates inside the wasm guest.
 *
 * @param server The game's Vite server.
 * @param gameDir The game's directory.
 * @returns The definition and physics options.
 * @throws {Error} When `src/game.ts` has no default export, or the physics module no `PHYSICS_OPTIONS`.
 */
export async function readGameModule(server: ViteServer, gameDir: string): Promise<GameModule> {
  const game = await server.ssrLoadModule('/src/game.ts');
  const definition = game.default as GameDefinition | undefined;
  if (definition === undefined || typeof definition !== 'object') {
    throw new Error(
      `${gameDir}/src/game.ts has no default export (export default defineGame({...}))`,
    );
  }
  const authoredPath = join(gameDir, 'settings.json');
  const settings = existsSync(authoredPath)
    ? parseSettings(JSON.parse(readFileSync(authoredPath, 'utf8')))
    : undefined;
  if (settings) assertDefinitionSettings(settings, definition);
  let physics: PhysicsData;
  let physicsFrom: string;
  if (existsSync(`${gameDir}/${PHYSICS_OPTIONS_FILE}`)) {
    const module = await server.ssrLoadModule(`/${PHYSICS_OPTIONS_FILE}`);
    const options = module.PHYSICS_OPTIONS;
    if (options === undefined)
      throw new Error(`${PHYSICS_OPTIONS_FILE} does not export PHYSICS_OPTIONS`);
    physics = plain(options);
    // Reuse the same closed physics schema as the portable player.
    physics = definitionSettings(definition, physics).physics;
    if (settings && !samePhysics(settings.physics, physics))
      throw new Error('Host/guest settings mismatch: physicsOptions.ts and settings.physics');
    physicsFrom = PHYSICS_OPTIONS_FILE;
  } else if (settings) {
    physics = settings.physics;
    physicsFrom = 'settings.json';
  } else {
    const gravity = definition.world?.gravity;
    physics =
      gravity === undefined
        ? {}
        : { gravity: typeof gravity === 'number' ? [0, gravity, 0] : gravity };
    physicsFrom = gravity === undefined ? 'physics-jolt defaults' : 'world.gravity in src/game.ts';
    physics = definitionSettings(definition, physics).physics;
  }
  return { definition, settings, physics, physicsFrom };
}

/**
 * @param gameDir The game's directory.
 * @returns The definition and physics options, Vite closed again.
 */
export async function loadGameModule(gameDir: string): Promise<GameModule> {
  const server = await openGameVite(gameDir);
  try {
    return await readGameModule(server, gameDir);
  } finally {
    await server.close();
  }
}

/**
 * @param options The module's export.
 * @returns A JSON copy without `wasmUrl` (where Jolt's wasm lives is the host's business).
 */
function plain(options: unknown): PhysicsData {
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw new Error('Invalid physics options');
  const copy = { ...(options as Record<string, unknown>) };
  delete copy.wasmUrl;
  return copy;
}

/**
 * Compare validated physics independently of object key order.
 *
 * @param a First physics document.
 * @param b Second physics document.
 * @returns Whether the documents agree.
 */
function samePhysics(a: unknown, b: unknown): boolean {
  return JSON.stringify(a, sorted) === JSON.stringify(b, sorted);
}
/**
 * Sort object fields for a stable JSON comparison.
 *
 * @param _key JSON property name.
 * @param value Property value.
 * @returns The same data with sorted object keys.
 */
function sorted(_key: string, value: unknown): unknown {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
    : value;
}
