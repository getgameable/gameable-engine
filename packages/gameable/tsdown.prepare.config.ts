import { fileURLToPath } from 'node:url';

import { defineConfig } from 'tsdown';

import sdkConfig from '../sdk/tsdown.config.ts';

import { THIRD_PARTY } from './entries.mjs';

// What `npm install` builds (the `prepare` script): only the Node tooling a
// game's own config and scripts load natively, outside any bundler, so the
// `gameable-source` condition cannot reach them — `gameable/vite` from
// vite.config.ts, the `gameable` command, and a relay script's
// `gameable/conversation/relay`. The full build is `npm run build`.
export default defineConfig([
  // npm install must leave the external SDK executable by native Node too.
  ...sdkConfig.map((config) => ({
    ...config,
    cwd: fileURLToPath(new URL('../sdk/', import.meta.url)),
    dts: false,
    clean: false,
  })),
  {
    entry: {
      vite: 'src/vite.ts',
      cli: 'src/cli.ts',
      'cli-guest-build': 'src/cli-guest-build.ts',
      'cli-bin': '../cli/src/bin.ts',
      'conversation-relay': 'src/conversation-relay.ts',
    },
    format: ['esm'],
    dts: false,
    platform: 'node',
    clean: false,
    outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
    deps: {
      // Match the full build: tooling must use the installed SDK's guest state.
      alwaysBundle: [/^@gameable\/(?!sdk(?:\/|$))/],
      neverBundle: [/^@gameable\/sdk(?:\/|$)/, THIRD_PARTY],
    },
    inputOptions: { resolve: { conditionNames: ['gameable-source', 'import', 'default'] } },
    logLevel: 'warn',
  },
]);
