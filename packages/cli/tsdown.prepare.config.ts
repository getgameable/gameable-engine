import { defineConfig } from 'tsdown';

// Checkout-linked games load Node tooling before the browser packages are built.
// Archives use tsdown.config.ts and retain their independent dependencies.
export default defineConfig({
  entry: ['src/index.ts', 'src/bin.ts', 'src/lib/guestBuild.ts'],
  format: ['esm'],
  dts: false,
  platform: 'node',
  clean: false,
  deps: { alwaysBundle: [/^@gameable\//] },
  inputOptions: { resolve: { conditionNames: ['gameable-source', 'import', 'default'] } },
  outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
});
