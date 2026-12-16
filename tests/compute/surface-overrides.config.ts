/** Small numerical compute suite; no character assets or other example servers needed. */
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: 'surface-overrides.spec.ts',
  // CPU shader compilation on a shared workspace can take over a minute.
  timeout: 180_000,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4189',
    channel: 'chromium',
    launchOptions: {
      args: [
        '--enable-unsafe-webgpu',
        '--no-sandbox',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
      ],
    },
  },
  webServer: {
    command: 'node tests/compute/surface-overrides-server.mjs',
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    url: 'http://127.0.0.1:4189/tests/compute/surface-overrides.html',
    reuseExistingServer: false,
  },
});
