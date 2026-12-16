import { defineConfig } from 'tsdown';
export default defineConfig({
  entry: ['src/index.ts', 'src/settings.ts'],
  format: ['esm'],
  dts: true,
  platform: 'browser',
  outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
});
