import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    aosrig: 'src/aosrig.ts',
    characters: 'src/characters.ts',
    features: 'src/features.ts',
    server: 'src/server/index.ts',
    clothWorker: 'src/cloth/clothWorker.ts',
    motionWorker: 'src/characters/motionWorker.ts',
  },
  format: ['esm'],
  dts: true,
  platform: 'browser',
  // Deterministic output names, so the exports map does not depend on platform.
  outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
});
