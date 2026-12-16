/**
 * Shared setup for the boundary tests: build the fixture, instantiate the real
 * component, and hand back a sandbox in either mode.
 *
 * Everything here is deliberately lazy. The root `npm test` picks these files
 * up through `tests/**` and must not pay for a 2 MiB componentize run, so
 * nothing is imported or built until a test that needs it actually runs.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

import type { Sandbox } from '@gameable/wasm-host';
import type { HostApi } from '@gameable/sdk';

/** True when the slow boundary tests are enabled. */
export const BOUNDARY_ENABLED = process.env.GAMEABLE_BOUNDARY === '1';

/** Where a built fixture is. */
export interface BuiltFixture {
  /** The transpiled guest directory. */
  guestDir: string;
  /** The module with the `instantiate` export. */
  guestEntry: string;
}

/** Build helpers, imported lazily so a skipped run never loads jco. */
async function buildModule(): Promise<{
  buildTinyGame: (options?: {
    force?: boolean;
    quiet?: boolean;
    game?: string;
    wit?: string;
    out?: string;
  }) => {
    built: boolean;
    guestEntry: string;
    guestDir: string;
  };
  BUILD: string;
  ROOT: string;
  GUEST_DIR: string;
  GUEST_ENTRY: string;
}> {
  const url = new URL('../../fixtures/tiny-game/scripts/build.mjs', import.meta.url);
  return (await import(url.href)) as Awaited<ReturnType<typeof buildModule>>;
}

/**
 * Build the fixture when it is stale.
 *
 * @param game A module of `fixtures/tiny-game/src/`, without `.ts`; default the fixture itself.
 * @returns The transpiled guest directory and entry module path.
 */
export async function ensureFixtureBuilt(game = 'game'): Promise<BuiltFixture> {
  const mod = await buildModule();
  const result = mod.buildTinyGame({ quiet: true, game });
  return { guestDir: result.guestDir, guestEntry: result.guestEntry };
}

/**
 * What the contract's lists did not have yet when the older fixture is compiled: the two
 * kinds of world event a thing in pieces brought, and the cutscene event before them.
 */
export const NOT_YET = {
  /** Cases of `world-event-kind`. */
  worldEventKinds: ['broken', 'mended'],
  /** Cases of the `event` variant. */
  events: ['cutscene-event'],
} as const;

/**
 * Take cases out of one `enum` or `variant` of a WIT file, with the comments over them.
 *
 * @param text The file.
 * @param head The block's first line, without its brace: `enum world-event-kind`.
 * @param cases The cases to take out, by name.
 * @returns The file without them.
 * @throws {Error} When the block or one of the cases is not there: the contract changed shape.
 */
function withoutCases(text: string, head: string, cases: readonly string[]): string {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.trim() === `${head} {`);
  if (start < 0) throw new Error(`older fixture: the contract has no "${head}"`);
  const out = lines.slice(0, start + 1);
  const left = new Set(cases);
  let held: string[] = [];
  let at = start + 1;
  for (; at < lines.length && lines[at].trim() !== '}'; at += 1) {
    const line = lines[at];
    if (line.trim().startsWith('///')) {
      held.push(line);
      continue;
    }
    const name = /^\s*([a-z0-9-]+)/.exec(line)?.[1] ?? '';
    if (!left.delete(name)) out.push(...held, line);
    held = [];
  }
  if (left.size > 0) throw new Error(`older fixture: "${head}" has no ${[...left].join(', ')}`);
  return [...out, ...lines.slice(at)].join('\n');
}

/**
 * The kinds of event each side brought to the contract's `event` list: ours on our own line
 * (cutscenes, made worlds, the movement system), the team's with rooms (0.2.0). The two were joined
 * with ours first; a kind crosses to a game by its name, so the order binds no compiled game.
 */
export const SIDES = {
  ours: ['cutscene-event', 'world-event', 'motion-event'],
  theirs: ['player-joined', 'player-left', 'message', 'exchange-result', 'game-data'],
} as const;

/**
 * Build the fixture against a copy of the contract without some of its cases: the same game,
 * compiled as a game that never had them. The copy is made from the WIT of today, so it
 * follows the contract in everything else.
 *
 * @param name The build's own name: it goes to `build/<name>/`, its contract to `build/<name>-wit/`.
 * @param without The cases to leave out: kinds of `event`, and cases of `world-event-kind`.
 * @param without.events Cases of the `event` variant.
 * @param without.worldEventKinds Cases of the `world-event-kind` enum.
 * @returns The transpiled guest directory and entry module path.
 */
export async function ensureFixtureBuiltWithout(
  name: string,
  without: { events?: readonly string[]; worldEventKinds?: readonly string[] },
): Promise<BuiltFixture> {
  const mod = await buildModule();
  const wit = `${mod.BUILD}/${name}-wit`;
  mkdirSync(wit, { recursive: true });
  for (const file of ['game.wit', 'host.wit', 'types.wit', 'world.wit']) {
    let text = readFileSync(`${mod.ROOT}/wit/${file}`, 'utf8');
    if (file === 'types.wit') {
      if (without.worldEventKinds !== undefined && without.worldEventKinds.length > 0) {
        text = withoutCases(text, 'enum world-event-kind', without.worldEventKinds);
      }
      if (without.events !== undefined && without.events.length > 0) {
        text = withoutCases(text, 'variant event', without.events);
      }
    }
    // Written only when it changed, so the build stays cached.
    const to = `${wit}/${file}`;
    if (!existsSync(to) || readFileSync(to, 'utf8') !== text) writeFileSync(to, text, 'utf8');
  }
  const result = mod.buildTinyGame({ quiet: true, wit, out: `${mod.BUILD}/${name}` });
  return { guestDir: result.guestDir, guestEntry: result.guestEntry };
}

/**
 * Build the fixture as a game compiled before the contract's lists grew: the same game,
 * compiled against a copy of the WIT without the cases in {@link NOT_YET}.
 *
 * @returns The transpiled guest directory and entry module path.
 */
export async function ensureOlderFixtureBuilt(): Promise<BuiltFixture> {
  return ensureFixtureBuiltWithout('older', NOT_YET);
}

/** A compiled-module cache, so 300 parity frames do not recompile core wasm. */
const coreCache = new Map<string, Promise<WebAssembly.Module>>();

/**
 * Load the game definition the fixture exports.
 *
 * @param game A module of `fixtures/tiny-game/src/`, without `.ts`; default the fixture itself.
 * @returns The `defineGame` result.
 */
export async function loadGameDefinition(
  game = 'game',
): Promise<import('@gameable/sdk').GameDefinition> {
  const url = new URL(`../../fixtures/tiny-game/src/${game}.ts`, import.meta.url);
  const mod = (await import(url.href)) as { default: import('@gameable/sdk').GameDefinition };
  return mod.default;
}

/**
 * Instantiate the real component.
 *
 * @param host Host services the guest imports.
 * @param game A module of `fixtures/tiny-game/src/`, without `.ts` (default the fixture
 *   itself), or a fixture built some other way (`ensureOlderFixtureBuilt`).
 * @returns A wasm-mode sandbox.
 */
export async function createWasmSandbox(
  host: HostApi,
  game: string | BuiltFixture = 'game',
): Promise<Sandbox> {
  const { createSandbox } = await import('@gameable/wasm-host');
  const { guestDir, guestEntry } = typeof game === 'string' ? await ensureFixtureBuilt(game) : game;

  const getCoreModule = (path: string): Promise<WebAssembly.Module> => {
    const key = `${guestDir}/${path}`;
    let pending = coreCache.get(key);
    if (!pending) {
      pending = readFile(key).then((bytes) => WebAssembly.compile(bytes));
      coreCache.set(key, pending);
    }
    return pending;
  };

  return createSandbox({
    mode: 'wasm',
    guestModuleUrl: pathToFileURL(guestEntry).href,
    getCoreModule,
    getCoreBytes: (path: string) =>
      readFile(`${guestDir}/${path}`).then((bytes) => new Uint8Array(bytes)),
    host,
    // Guest stderr only carries QuickJS trap messages; surface them as-is.
    wasi: {
      stderr: (bytes: Uint8Array) => {
        const text = new TextDecoder().decode(bytes).replace(/\n$/, '');
        if (text.length > 0) host.log('error', `guest stderr: ${text}`);
      },
    },
  });
}

/**
 * Build a direct-mode sandbox over the same fixture.
 *
 * @param host Host services the guest imports.
 * @param module A module of `fixtures/tiny-game/src/`, without `.ts`; default the fixture itself.
 * @returns A direct-mode sandbox.
 */
export async function createDirect(host: HostApi, module = 'game'): Promise<Sandbox> {
  const { createDirectSandbox } = await import('@gameable/wasm-host');
  const game = await loadGameDefinition(module);
  return createDirectSandbox({ mode: 'direct', game, host });
}

/** The manifest both modes resolve against, so asset handles match. */
export const FIXTURE_ASSETS = ['arena', 'enemy-capsule', 'shot'];

/**
 * A mock host wired the way both boundary tests want it: a scripted hitscan
 * that always hits enemy body 2, and a fixed manifest.
 *
 * @returns The mock host.
 */
export async function createBoundaryHost(): Promise<import('@gameable/test-harness').MockHost> {
  const { createMockHost } = await import('@gameable/test-harness');
  return createMockHost({
    seed: 0xa05e,
    nowMs: () => 0,
    assets: FIXTURE_ASSETS,
    raycast: (origin, direction) => ({
      body: 2,
      entity: 2,
      point: { x: origin.x + direction.x, y: origin.y + direction.y, z: origin.z + direction.z },
      normal: { x: 0, y: 0, z: 1 },
      distance: 6,
    }),
  });
}
