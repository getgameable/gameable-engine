import { fileURLToPath } from 'node:url';

import { defineConfig } from 'tsdown';

import sdkConfig from '../sdk/tsdown.config.ts';

import { ENTRIES, THIRD_PARTY } from './entries.mjs';

// Deterministic output names, so the exports map does not depend on platform.
const outExtensions = (): { js: string; dts: string } => ({ js: '.js', dts: '.d.ts' });

const entriesFor = (platform: 'browser' | 'node'): Record<string, string> =>
  Object.fromEntries(
    ENTRIES.filter((e) => e.platform === platform).map((e) => [e.file, `src/${e.file}.ts`]),
  );

const shared = {
  format: ['esm' as const],
  // Declarations come from tsc instead (scripts/build-types.mjs): bundling them
  // through rolldown-plugin-dts emits nothing for workspace sources, or runs
  // out of memory in eager mode.
  dts: false,
  outExtensions,
  deps: {
    // Bundle workspace sources except the SDK: its guest state must be shared
    // with consumers that also import @gameable/sdk, in both platform builds.
    alwaysBundle: [/^@gameable\/(?!sdk(?:\/|$))/],
    // Everything else is installed beside it: a dependency, a peer the app
    // owns (three) or an optional peer only some apps need (pg, colyseus,
    // jco...). `gameable:engine/*` exists only inside `jco componentize`.
    neverBundle: [/^@gameable\/sdk(?:\/|$)/, THIRD_PARTY],
  },
  // Bundle the workspace packages from their sources, so this build never
  // takes a stale `dist/` of theirs.
  inputOptions: { resolve: { conditionNames: ['gameable-source', 'import', 'default'] } },
  // three's addons have no side effects on import.
  treeshake: { moduleSideEffects: (id: string) => !/^three\/addons\//.test(id) },
};

export default defineConfig([
  // Native tooling imports the external SDK before any source transformer runs.
  // Emit its own package output even when only this config is built directly.
  ...sdkConfig.map((config) => ({
    ...config,
    cwd: fileURLToPath(new URL('../sdk/', import.meta.url)),
    dts: false,
    clean: false,
  })),
  {
    ...shared,
    entry: {
      ...entriesFor('browser'),
      // Solo boot only needs room cleanup. Keep it out of the shared page UI chunks.
      roomTeardown: '../net/src/page/leaveRoom.ts',
      clothWorker: '../character/src/cloth/clothWorker.ts',
      motionWorker: '../character/src/characters/motionWorker.ts',
      guestWorker: '../wasm-host/src/worker/guestWorker.ts',
    },
    platform: 'browser',
    treeshake: {
      // Honor the network page's side-effect-free modules when bundling its barrel.
      moduleSideEffects: (id: string) =>
        !/^three\/addons\//.test(id) && !/[\\/]net[\\/]src[\\/]page[\\/]/.test(id),
    },
  },
  // The node build only adds its files beside the browser build's.
  {
    ...shared,
    entry: {
      ...entriesFor('node'),
      'cli-bin': '../cli/src/bin.ts',
      authorityWorker: '../rooms/src/server/host/authorityWorker.ts',
    },
    platform: 'node',
    clean: false,
  },
]);
