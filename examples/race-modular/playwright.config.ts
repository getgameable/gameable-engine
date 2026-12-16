import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  testDir: '.',
  testMatch: 'parity.spec.ts',
  timeout: 60_000,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4196',
    viewport: { width: 1280, height: 720 },
    reducedMotion: 'reduce',
    channel: 'chromium',
    launchOptions: { args: ['--enable-unsafe-webgpu', '--no-sandbox'] },
  },
  webServer: {
    command:
      'npx vite --config examples/race-modular/vite.config.ts --host 127.0.0.1 --port 4196 --strictPort',
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    url: 'http://127.0.0.1:4196/examples/race-modular/visual/index.html',
    reuseExistingServer: false,
  },
});
