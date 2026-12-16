import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

// Keep source resolution in Vite's transform graph. SSR conditions also reach
// Node workers, whose native config imports must use built, executable exports.
const sourceAliases = readdirSync(new URL('./packages/', import.meta.url)).flatMap((dir) => {
  const root = new URL(`./packages/${dir}/`, import.meta.url);
  const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')) as {
    name: string;
    exports?: Record<string, string | { 'gameable-source'?: string }>;
  };
  return Object.entries(pkg.exports ?? {}).flatMap(([subpath, target]) => {
    const source = typeof target === 'object' ? target['gameable-source'] : undefined;
    if (!source) return [];
    const name = `${pkg.name}${subpath === '.' ? '' : subpath.slice(1)}`;
    return [
      {
        find: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
        replacement: fileURLToPath(new URL(source, root)),
      },
    ];
  });
});

export default defineConfig({
  // Exercise the dev-only direct reload services; production builds get false
  // from the Vite plugin and verify that the helper is absent from their output.
  define: { 'import.meta.env.GAMEABLE_DEV_RELOAD': 'true' },
  // Run packages straight from TypeScript source, exactly as `npm run dev` does.
  resolve: {
    alias: sourceAliases,
  },
  test: {
    include: [
      'packages/**/*.test.ts',
      'templates/**/*.test.ts',
      'examples/**/*.test.ts',
      'tests/**/*.test.ts',
      'deploy/game-api/**/*.integration.test.mjs',
      // The docs generator's own rules (tools/docs/llms/).
      'tools/docs/**/*.test.mjs',
      'tools/games/**/*.test.mjs',
      'tools/games/**/*.test.ts',
      // The publishing tools; a public checkout has none.
      'tools/public/**/*.test.mjs',
    ],
    // The explicit include overrides vitest's default exclude, so restate it:
    // synced copies under dist/ (cli wit, create-gameable templates) must not be collected.
    exclude: ['**/node_modules/**', '**/dist/**', '**/build/**', '**/.gameable/**'],
    environment: 'node',
    // Heap-growth tests collect before measuring; expose GC in forked workers.
    execArgv: ['--expose-gc'],
    globalSetup: ['./tools/testing/authoritySetup.ts'],
  },
});
