import { defineConfig } from 'vite';

// Inside this repository the packages resolve to their TypeScript sources instead of a build.
export default defineConfig({
  resolve: { conditions: ['gameable-source'] },
  server: { port: 5611 },
  preview: { port: 4611 },
  build: { target: 'esnext' },
});
