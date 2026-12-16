import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { conditions: ['gameable-source'] },
  ssr: { resolve: { conditions: ['gameable-source'] } },
  test: { root: import.meta.dirname, include: ['tests/**/*.test.ts'], environment: 'node' },
});
