import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    headless: 'src/headless.ts',
    server: 'src/server/index.ts',
  },
  format: ['esm'],
  dts: true,
  platform: 'browser',
  // Sibling workspace packages and three stay external: the app brings them.
  deps: { neverBundle: [/^@gameable\//, /^three($|\/)/] },
  // Deterministic output names, so the exports map does not depend on platform.
  outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
});
