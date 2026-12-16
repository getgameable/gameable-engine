import { defineConfig } from '@playwright/test';

/** Isolated Vite HMR regression; no built examples or WebGPU are needed. */
export default defineConfig({
  testDir: '.',
  testMatch: 'direct-reload.spec.ts',
  workers: 1,
  use: { browserName: 'chromium' },
});
