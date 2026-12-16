import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { createServer, type Plugin } from 'vite';
import { gameable } from '../../packages/vite-plugin-gameable/src/plugin';

test('editing src/game.ts with a syntax error keeps the page alive', async ({ page }) => {
  const root = mkdtempSync(join(tmpdir(), 'gameable-live-reload-'));
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'index.html'), '<script type="module" src="/src/main.ts"></script>');
  writeFileSync(join(root, 'sdk.js'), 'export const defineGame = value => value;');
  const source =
    "import { defineGame } from 'gameable'; export default defineGame({ version: 1 });";
  const game = join(root, 'src/game.ts');
  writeFileSync(game, source);
  writeFileSync(
    join(root, 'src/main.ts'),
    `
    import game from './game';
    const boots = Number(sessionStorage.getItem('boots') ?? 0) + 1;
    sessionStorage.setItem('boots', String(boots));
    document.body.dataset.boots = String(boots);
    document.body.dataset.version = String(game.version);
    let frames = 0;
    setInterval(() => { document.body.dataset.frames = String(++frames); }, 10);
    window.addEventListener('gameable:diagnostic', event => {
      document.body.dataset.diagnostic = JSON.stringify(event.detail);
    });
  `,
  );
  const server = await createServer({
    root,
    configFile: false,
    plugins: [gameable({ mode: 'direct' }) as Plugin],
    resolve: { alias: { gameable: join(root, 'sdk.js') } },
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0 },
  });
  try {
    // Wait for the actual browser registration before editing the source.
    const registered = new Promise<void>((resolve) =>
      server.ws.on('gameable:guest', () => resolve()),
    );
    await server.listen();
    await page.goto(server.resolvedUrls!.local[0]);
    await registered;
    await expect(page.locator('body')).toHaveAttribute('data-boots', '1');
    writeFileSync(game, `${source}\nexport const broken = ;`);
    await expect(page.locator('body')).toHaveAttribute(
      'data-diagnostic',
      /GAMEABLE_RELOAD_KEPT_OLD_CODE/,
    );
    const before = Number(await page.locator('body').getAttribute('data-frames'));
    await expect
      .poll(async () => Number(await page.locator('body').getAttribute('data-frames')))
      .toBeGreaterThan(before);
    await expect(page.locator('body')).toHaveAttribute('data-boots', '1');
    await expect(page.locator('body')).toHaveAttribute('data-version', '1');
    writeFileSync(game, source.replace('version: 1', 'version: 2'));
    await expect(page.locator('body')).toHaveAttribute('data-boots', '2');
    await expect(page.locator('body')).toHaveAttribute('data-version', '2');
  } finally {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('a good edit keeps guest position and score across a full reload', async ({ page }) => {
  test.setTimeout(120_000);
  const root = mkdtempSync(join(tmpdir(), 'gameable-kept-state-'));
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'index.html'), '<script type="module" src="/src/main.ts"></script>');
  const path = (relative: string) => fileURLToPath(new URL(`../../${relative}`, import.meta.url));
  const source = `
    import { defineGame, prefab, Transform } from 'gameable';
    export const version = 1;
    export let score = 0;
    export const position = () => Transform.x[1];
    export const move = () => { Transform.x[1] = 12; score = 42; };
    export default defineGame({
      spawns: [{prefab: prefab({ asset: 'target' }), position: [0, 0, 0]}],
      snapshot: () => ({score}),
      restore: state => { score = state.score; },
    });
  `;
  const gameFile = join(root, 'src/game.ts');
  writeFileSync(gameFile, source);
  writeFileSync(
    join(root, 'src/main.ts'),
    `
    import game, { version, score, position, move } from './game';
    import { createDirectSandbox } from ${JSON.stringify(path('packages/wasm-host/src/sandbox.ts'))};
    import { createMockHost } from ${JSON.stringify(path('packages/test-harness/src/mock-host.ts'))};
    import { createFrameInput, createGameConfig } from ${JSON.stringify(path('packages/test-harness/src/frame-input.ts'))};
    window.addEventListener('gameable:diagnostic', e => { document.body.dataset.diagnostic = e.detail.code; });
    const sandbox = createDirectSandbox({mode: 'direct', game, host: createMockHost()});
    sandbox.init(createGameConfig());
    sandbox.tick(createFrameInput());
    window.move = move;
    setInterval(() => {
      document.body.dataset.position = String(position());
      document.body.dataset.score = String(score);
      document.body.dataset.version = String(version);
    }, 10);
  `,
  );
  const server = await createServer({
    root,
    configFile: false,
    plugins: [gameable({ mode: 'direct' }) as Plugin],
    resolve: {
      conditions: ['gameable-source'],
      alias: { gameable: path('packages/sdk/src/index.ts') },
    },
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, fs: { allow: [root, path('')] } },
  });
  try {
    const registered = new Promise<void>((resolve) =>
      server.ws.on('gameable:guest', () => resolve()),
    );
    await server.listen();
    await page.goto(server.resolvedUrls!.local[0]);
    await registered;
    await expect(page.locator('body')).toHaveAttribute('data-version', '1');
    await page.evaluate(() => (window as unknown as { move(): void }).move());
    await expect(page.locator('body')).toHaveAttribute('data-score', '42');
    await expect(page.locator('body')).toHaveAttribute('data-position', '12');
    writeFileSync(gameFile, source.replace('version = 1', 'version = 2'));
    await expect(page.locator('body')).toHaveAttribute('data-version', '2');
    await expect(page.locator('body')).toHaveAttribute('data-score', '42');
    await expect(page.locator('body')).toHaveAttribute('data-position', '12');
    await expect(page.locator('body')).toHaveAttribute('data-diagnostic', 'GAMEABLE_RELOADED');
  } finally {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  }
});
