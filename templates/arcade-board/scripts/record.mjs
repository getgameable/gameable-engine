/** Capture the real page through the engine start contract. Needs a dev server. */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
/* global window */
import { chromium } from 'playwright-core';

const [out = '/tmp/arcade-board/capture', base = 'http://127.0.0.1:5183/'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu'] });
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: out },
  });
  const page = await context.newPage();
  await page.goto(base);
  await page.getByRole('button', { name: 'Play · any key' }).waitFor();
  await page.evaluate(async () => {
    await window.__gameable.startGame({ reason: 'capture' });
  });
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(3000);
  await page.keyboard.up('ArrowRight');
  await page.screenshot({ path: join(out, 'board.png') });
  await context.close();
} finally {
  await browser.close();
}
