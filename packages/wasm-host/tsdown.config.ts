import { defineConfig } from 'tsdown';

// Deterministic output names, so the exports map does not depend on platform.
const outExtensions = (): { js: string; dts: string } => ({ js: '.js', dts: '.d.ts' });

export default defineConfig([
  {
    entry: {
      index: 'src/index.ts',
      guestWorker: 'src/worker/guestWorker.ts',
      // Share the Play singleton with the host entry.
      'testing/index': 'src/testing/index.ts',
    },
    format: ['esm'],
    dts: true,
    platform: 'browser',
    outExtensions,
  },
  {
    // The room server's entry runs on Node (`gameable serve`), never in a page.
    entry: { 'server/index': 'src/server/index.ts' },
    format: ['esm'],
    dts: true,
    platform: 'node',
    // The browser build above owns dist/: this one only adds its files.
    clean: false,
    outExtensions,
  },
]);
