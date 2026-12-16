import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/index.ts', 'src/features.ts'],
  format: ['esm'],
  dts: true,
  platform: 'browser',
  // Sibling workspace packages stay external.
  deps: { neverBundle: [/^@gameable\//, /^three/] },
  // Deterministic output names, so the exports map does not depend on platform.
  outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
});
