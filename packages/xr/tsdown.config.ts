import { defineConfig } from 'tsdown';
export default defineConfig({
  entry: ['src/index.ts', 'src/support.ts'],
  format: ['esm'],
  dts: true,
  deps: { neverBundle: [/^@gameable\//, /^three/] },
  outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
});
