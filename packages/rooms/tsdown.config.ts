import { defineConfig } from 'tsdown';
export default defineConfig({
  entry: {
    // authorityWorkerUrl resolves this beside the published server/index.js.
    'server/authorityWorker': 'src/server/host/authorityWorker.ts',
    ...Object.fromEntries(
      [
        'src/features.ts',
        'src/index.ts',
        'src/server/index.ts',
        'src/client/index.ts',
        'src/server/testing/index.ts',
      ].map((path) => [path.replace(/^src\//, '').replace(/\.ts$/, ''), path]),
    ),
  },
  format: ['esm'],
  // Published packages start the emitted worker, never the source-mode compiler.
  define: { __GAMEABLE_ROOMS_BUILT__: 'true' },
  dts: true,
  deps: { neverBundle: [/^@gameable\//, /^@colyseus\//, 'express'] },
  outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
});
