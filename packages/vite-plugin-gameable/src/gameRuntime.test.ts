import { expect, it } from 'vitest';
import { gameable } from './plugin';
import { GAME_RUNTIME, RESOLVED_GAME_RUNTIME, gameRuntimeSource } from './gameRuntime';

it('injects first in head, preserves attributes, and never injects twice', () => {
  const hook = gameable().transformIndexHtml!;
  expect(hook.order).toBe('pre');
  const html =
    '<html><head lang="en"><script type="module" src="/src/main.ts"></script></head></html>';
  const result = hook.handler(html);
  expect(result).toBe(
    `<html><head lang="en">\n<script type="module">import '${GAME_RUNTIME}';</script>\n<script type="module" src="/src/main.ts"></script></head></html>`,
  );
  expect(hook.handler(result)).toBe(result);
});

it('injects before the first script without a head and supports opting out', () => {
  const html = '<div></div><script src="main.js"></script>';
  expect(gameable().transformIndexHtml!.handler(html)).toBe(
    `<div></div>\n<script type="module">import '${GAME_RUNTIME}';</script>\n<script src="main.js"></script>`,
  );
  expect(gameable({ runtime: false }).transformIndexHtml!.handler(html)).toBe(html);
});

function context(found: string[]) {
  const warnings: string[] = [];
  return {
    warnings,
    resolve: (source: string) => Promise.resolve(found.includes(source) ? { id: source } : null),
    warn: (message: string) => {
      warnings.push(message);
    },
  };
}

it.each(['serve', 'build'] as const)('resolves and loads the runtime in %s', async (command) => {
  const plugin = gameable();
  plugin.config?.({}, { command });
  expect(plugin.resolveId?.(GAME_RUNTIME)).toBe(RESOLVED_GAME_RUNTIME);
  const ctx = context(['gameable/core', '@gameable/core']);
  expect(await plugin.load?.call(ctx, RESOLVED_GAME_RUNTIME)).toBe(
    "import { installGameRuntime } from 'gameable/core';\ninstallGameRuntime();\n",
  );
  expect(ctx.warnings).toEqual([]);
});

it('falls back to @gameable/core, and to an empty module with a warning when neither resolves', async () => {
  expect(await gameRuntimeSource(context(['@gameable/core']), '/g/index.html')).toContain(
    "from '@gameable/core'",
  );
  const none = context([]);
  expect(await gameRuntimeSource(none, '/g/index.html')).toBe('export {};\n');
  expect(none.warnings).toHaveLength(1);
});

it.each([true, false])(
  'executes the runtime before the page module in a production bundle (head: %s)',
  async (head) => {
    const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { runInNewContext } = await import('node:vm');
    const { build } = await import('vite');
    const root = mkdtempSync(join(tmpdir(), 'gameable-runtime-'));
    try {
      writeFileSync(
        join(root, 'index.html'),
        head
          ? '<html><head><script type="module" src="./main.js"></script></head></html>'
          : '<script type="module" src="./main.js"></script>',
      );
      writeFileSync(
        join(root, 'core.js'),
        'export function installGameRuntime() { globalThis.order.push("runtime"); }',
      );
      writeFileSync(join(root, 'main.js'), 'globalThis.order.push("game");');
      const result = await build({
        root,
        configFile: false,
        logLevel: 'silent',
        plugins: [gameable({ mode: 'direct', check: 'off' })],
        resolve: { alias: { 'gameable/core': join(root, 'core.js') } },
        build: { write: false, minify: false, modulePreload: false },
      });
      const bundles = Array.isArray(result) ? result : [result];
      const chunks = bundles
        .flatMap((bundle) => ('output' in bundle ? bundle.output : []))
        .filter((chunk) => chunk.type === 'chunk');
      expect(chunks).toHaveLength(1);
      const order: string[] = [];
      runInNewContext(chunks[0].code, { order });
      expect(order).toEqual(['runtime', 'game']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);
