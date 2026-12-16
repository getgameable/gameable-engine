/* global document */
/** Capture the running dev template on desktop and phone. Start npm run dev first. */
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const output = fileURLToPath(new URL('../build/', import.meta.url));
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
    : {}),
  args: [
    '--no-sandbox',
    '--enable-unsafe-webgpu',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--enable-unsafe-swiftshader',
  ],
});
try {
  for (const phone of [false, true]) {
    const page = await browser.newPage({
      viewport: phone ? { width: 430, height: 932 } : { width: 1280, height: 800 },
      isMobile: phone,
      hasTouch: phone,
    });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(process.argv[2] ?? 'http://127.0.0.1:5194/');
    await page.locator('#play').waitFor({ timeout: 60000 });
    await page.locator('#play').click();
    await page.locator('.portrait').first().waitFor();
    await page.waitForFunction(() => !document.querySelector('.portrait')?.disabled);
    if (phone) await page.locator('.portrait').first().tap();
    else await page.locator('.portrait').first().click();
    await page.mouse.move(phone ? 220 : 640, phone ? 460 : 420);
    if (phone) await page.touchscreen.tap(220, 460);
    else await page.mouse.click(640, 420, { button: 'right' });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${output}strategy-${phone ? 'phone' : 'desktop'}.png` });
    console.log(
      JSON.stringify({
        device: phone ? 'phone' : 'desktop',
        errors,
        locked: await page.evaluate(() => document.pointerLockElement !== null),
        selected: await page.locator('.portrait.on').count(),
      }),
    );
    if (errors.length) throw new Error('Browser errors during capture');
    await page.close();
  }
} finally {
  await browser.close();
}
