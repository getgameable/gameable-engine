import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { build, createServer, type Plugin } from 'vite';
import type { HmrContext, ModuleNode, ViteDevServer } from 'vite';
import { directReloadBoundary } from './directReload';
import { gameable } from './plugin';

/** The fake project root, resolved the way the boundary resolves it on this OS. */
const APP = resolve('/app').split('\\').join('/');

function fixture() {
  const node = (url: string, file = `${APP}${url}`) =>
    ({
      url,
      file,
      importedModules: new Set(),
      importers: new Set(),
    }) as unknown as ModuleNode;
  const html = node('/index.html');
  const shell = node('/src/page.ts');
  const game = node('/src/rules/entry.ts');
  const helper = node('/src/rules/score.ts');
  const unused = node('/src/unused.ts');
  const dependency = node('/node_modules/library/index.js');
  const nestedDependency = node('/src/node_modules/private/index.ts');
  const outside = node('/shared/rules.ts');
  const indirect = node('/src/rules/indirect.ts');
  const connect = (from: ModuleNode, to: ModuleNode) => {
    from.importedModules.add(to);
    to.importers.add(from);
  };
  connect(html, shell);
  connect(shell, game);
  connect(game, helper);
  connect(helper, game); // Cycles must terminate.
  connect(game, dependency);
  connect(game, nestedDependency);
  connect(game, outside);
  connect(outside, indirect);
  connect(game, shell); // Shell remains excluded even if game accidentally reaches it.
  const nodes = [shell, game, helper, unused, dependency, nestedDependency, outside, indirect];
  let register!: (data: { url: string; shell: string }) => void;
  const server = {
    transformRequest: vi.fn(() => Promise.resolve({ code: '' })),
    config: { root: APP },
    moduleGraph: {
      getModuleByUrl: (url: string) => Promise.resolve(nodes.find((n) => n.url === url)),
      invalidateModule: vi.fn(),
    },
    ws: {
      on: vi.fn((_event: string, fn: typeof register) => {
        register = fn;
      }),
      send: vi.fn(),
    },
  } as unknown as ViteDevServer;
  const boundary = directReloadBoundary();
  boundary.register(server);
  const update = (module: ModuleNode) =>
    boundary.update({ file: module.file!, modules: [module], timestamp: 42, server } as HmrContext);
  return {
    shell,
    game,
    helper,
    unused,
    dependency,
    nestedDependency,
    outside,
    indirect,
    server,
    update,
    register: () => {
      register({ url: game.url, shell: shell.url });
    },
  };
}

describe('direct game HMR boundary', () => {
  it('a good edit of a game source is checked on the server, then reloads as usual', async () => {
    const f = fixture();
    f.register();
    expect(await f.update(f.helper)).toBeUndefined();
    expect(f.server.transformRequest).toHaveBeenCalledWith('/src/rules/score.ts');
    expect(f.server.ws.send).toHaveBeenCalledWith({
      type: 'custom',
      event: 'gameable:reload-ready',
      data: { url: f.game.url },
    });
  });

  it('a broken edit keeps the game running and tells the page why', async () => {
    const f = fixture();
    f.register();
    vi.mocked(f.server.transformRequest).mockRejectedValueOnce(
      new Error('Transform failed with 1 error:\n/app/src/rules/score.ts:3:12: Unexpected ";"'),
    );
    expect(await f.update(f.helper)).toEqual([]);
    expect(f.server.ws.send).toHaveBeenCalledWith({
      type: 'custom',
      event: 'gameable:reload-failed',
      data: { url: '/src/rules/entry.ts', message: 'Transform failed with 1 error:' },
    });
  });

  it('recognizes reachable src files even through an external intermediate module', async () => {
    const f = fixture();
    f.register();
    vi.mocked(f.server.transformRequest).mockRejectedValueOnce(new Error('broken'));
    expect(await f.update(f.indirect)).toEqual([]);
  });

  it('keeps normal HMR for the shell, unreachable sources, dependencies and external files', async () => {
    const f = fixture();
    f.register();
    for (const node of [f.shell, f.unused, f.dependency, f.nestedDependency, f.outside])
      expect(await f.update(node)).toBeUndefined();
    expect(f.server.ws.send).not.toHaveBeenCalled();
  });

  it('does not intercept sources before a direct guest registers', async () => {
    const f = fixture();
    expect(await f.update(f.game)).toBeUndefined();
    expect(f.server.ws.send).not.toHaveBeenCalled();
  });

  it.each([
    { command: 'build' as const, mode: 'direct' as const },
    { command: 'serve' as const, mode: 'wasm' as const },
  ])('does not run in $command/$mode', async ({ command, mode }) => {
    const plugin = gameable({ mode });
    plugin.config!({}, { command });
    expect(await plugin.handleHotUpdate!({} as HmrContext)).toBeUndefined();
    const on = vi.fn();
    plugin.configureServer!({ middlewares: { use: vi.fn() }, ws: { on } } as never);
    expect(on).not.toHaveBeenCalled();
    expect(plugin.resolveId!('virtual:gameable-direct-reload')).toBeUndefined();
    expect(plugin.load!('\0virtual:gameable-direct-reload')).toBeUndefined();
  });
});

describe('automatic game boundary registration', () => {
  it.each([
    { command: 'serve' as const, mode: 'direct' as const, injected: true },
    { command: 'build' as const, mode: 'direct' as const, injected: false },
    { command: 'serve' as const, mode: 'wasm' as const, injected: false },
  ])(
    '$command/$mode registers the boundary for game sources only: $injected',
    async ({ command, mode, injected }) => {
      const root = mkdtempSync(join(tmpdir(), 'gameable-boundary-'));
      mkdirSync(join(root, 'src'));
      writeFileSync(join(root, 'sdk.js'), 'export const defineGame = x => x;');
      writeFileSync(
        join(root, 'src/game.ts'),
        "import { defineGame as game } from 'gameable'; export default game({});",
      );
      writeFileSync(join(root, 'src/main.ts'), "import game from './game'; console.log(game);");
      writeFileSync(join(root, 'src/unrelated.ts'), "export const text = 'defineGame({})';");
      const plugin = gameable({ mode });
      const server = await createServer({
        root,
        configFile: false,
        plugins: [plugin as Plugin],
        resolve: { alias: { gameable: join(root, 'sdk.js') } },
        optimizeDeps: { noDiscovery: true },
        server: { middlewareMode: true, watch: null },
      });
      try {
        // Exercise the same production guard without running an unrelated bundle.
        const config = plugin.config!({}, { command }) as { define: Record<string, string> };
        expect(config.define['import.meta.env.GAMEABLE_DEV_RELOAD']).toBe(String(injected));
        const game = await server.transformRequest('/src/game.ts');
        expect(game?.code.includes('__gameableRegisterGame')).toBe(injected);
        for (const url of ['/src/main.ts', '/src/unrelated.ts']) {
          const result = await server.transformRequest(url);
          expect(result?.code).not.toContain('__gameableRegisterGame');
        }
        const on = vi.fn();
        plugin.configureServer!({ middlewares: { use: vi.fn() }, ws: { on } } as never);
        expect(on).toHaveBeenCalledTimes(injected ? 1 : 0);
      } finally {
        await server.close();
        rmSync(root, { recursive: true, force: true });
      }
    },
  );
});

describe('server-side evaluation', () => {
  it('never injects the reload hook into an SSR transform of the game module', async () => {
    const plugin = gameable({ mode: 'direct' });
    plugin.config!({}, { command: 'serve' });
    const transform = plugin.transform as unknown as {
      handler: (code: string, id: string, options?: { ssr?: boolean }) => Promise<unknown>;
    };
    const code = "import { defineGame } from 'gameable'; export default defineGame({});";
    expect(await transform.handler(code, '/app/src/game.ts', { ssr: true })).toBeUndefined();
  });
});

it('production build output has no reload-state code', async () => {
  const root = mkdtempSync(join(tmpdir(), 'gameable-production-reload-'));
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'index.html'), '<script type="module" src="/src/main.ts"></script>');
  writeFileSync(join(root, 'sdk.js'), 'export const defineGame = x => x;');
  writeFileSync(
    join(root, 'src/game.ts'),
    "import { defineGame } from 'gameable'; export default defineGame({});",
  );
  // Bundle the real sandbox too, so the dev-only runtime handoff is checked.
  writeFileSync(
    join(root, 'src/main.ts'),
    `import game from './game';
    import { createDirectSandbox } from ${JSON.stringify(resolve('packages/wasm-host/src/sandbox.ts'))};
    window.makeGame = host => createDirectSandbox({mode: 'direct', game, host});`,
  );
  try {
    const result = await build({
      root,
      configFile: false,
      logLevel: 'silent',
      plugins: [gameable({ mode: 'direct', runtime: false }) as Plugin],
      resolve: { conditions: ['gameable-source'], alias: { gameable: join(root, 'sdk.js') } },
      build: { write: false, minify: false },
    });
    const bundles = Array.isArray(result) ? result : [result];
    const output = bundles
      .flatMap((b) => ('output' in b ? b.output : []))
      .map((chunk) => (chunk.type === 'chunk' ? chunk.code : String(chunk.source)))
      .join('\n');
    expect(output.includes('createDirectSandbox')).toBe(true);
    expect(
      output.includes('Reload actor spawn limit'),
      'production includes the rehydration helper',
    ).toBe(false);
    expect(output.includes('gameable:reload:'), 'production includes gameable:reload:').toBe(false);
    expect(
      output.includes('gameable:direct-guest'),
      'production includes gameable:direct-guest',
    ).toBe(false);
    expect(output.includes('GAMEABLE_RELOADED'), 'production includes GAMEABLE_RELOADED').toBe(
      false,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60_000);
