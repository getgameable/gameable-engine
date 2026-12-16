/**
 * Prove a page's phone camera view in emulation: Meta's emulation runtime with its synthetic room (a captured living
 * room drawn behind the page's see-through canvas stands in for the phone's camera) inside a headless browser, in a
 * phone-shaped window. View in your room, place, pinch and twist, leave.
 *
 *   node run-ar.mjs <url> <name> [--view <view>] [--out <folder>] [--hooks <expression>] [--ready <expression>]
 *
 * Writes <out>/<name>-*.png and <name>.json. Emulation, not a phone.
 */
/* global document, PointerEvent */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { hookExpressions, installEmulator, launch, openAndWait, opt, shotsFolder, UA, visibleButtons } from './emulate.mjs';

const args = process.argv.slice(2);
const [url, name] = args;
if (!url || !name || url.startsWith('--')) {
  console.error('node run-ar.mjs <url> <name> [--view <view>] [--out <folder>]');
  process.exit(1);
}
const startView = opt(args, '--view', '');
const shots = shotsFolder(args);
const { hooks, ready: readyExpr, state: stateExpr } = hookExpressions(args);
const presentingExpr = `${hooks}?.presenting?.() ?? null`;

const browser = await launch(args);
const context = await browser.newContext({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
  ignoreHTTPSErrors: true,
  userAgent: UA.phone,
});
const page = await context.newPage();
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${String(e)}`));
await installEmulator(page, 'phone');

const { ready, seconds } = await openAndWait(page, url, readyExpr);
const report = { url, device: 'emulated phone (camera view)', emulation: true, loadSeconds: seconds, ready };
report.flat = await page.evaluate(stateExpr);
report.buttons = await visibleButtons(page);
console.log('buttons shown:', JSON.stringify(report.buttons));
await page.screenshot({ path: join(shots, `${name}-flat.png`) });

report.entered = await page
  .evaluate(
    async ({ hooks, startView }) => {
      const h = eval(hooks);
      await h.enter('ar', startView || undefined);
      return true;
    },
    { hooks, startView },
  )
  .catch((e) => String(e));
await page.waitForTimeout(2500);
report.presentingBeforePlace = await page.evaluate(presentingExpr);
report.buttonsInRoom = await visibleButtons(page);
await page.screenshot({ path: join(shots, `${name}-room-before-place.png`) });
console.log('in the room:', JSON.stringify(report.presentingBeforePlace), JSON.stringify(report.buttonsInRoom));
// Tap: place at the pointed spot.
report.placed = await page.evaluate(`${hooks}.place()`).catch((e) => String(e));
await page.waitForTimeout(1500);
const samples = [];
for (let i = 0; i < 3; i++) {
  await page.waitForTimeout(1000);
  samples.push(await page.evaluate(presentingExpr));
}
report.presenting = samples;
console.log('placed:', JSON.stringify(report.placed), JSON.stringify(samples[samples.length - 1]));
await page.screenshot({ path: join(shots, `${name}-room-placed.png`) });
report.feet = await page.evaluate(`${hooks}?.feet?.() ?? null`).catch(() => null);
if (report.feet) console.log('feet (scene metres above the placed floor):', JSON.stringify(report.feet));
// Two fingers: pinch smaller and twist, on the page's overlay.
await page.evaluate(() => {
  const root = document.querySelector('.gameable-xr-overlay') ?? document.body;
  const fire = (type, id, x, y) =>
    root.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
  fire('pointerdown', 1, 150, 500);
  fire('pointerdown', 2, 260, 500);
  for (let i = 1; i <= 10; i++) {
    const t = i / 10;
    const r = 55 - 20 * t;
    const ang = 0.5 * t;
    fire('pointermove', 1, 205 - r * Math.cos(ang), 500 - r * Math.sin(ang));
    fire('pointermove', 2, 205 + r * Math.cos(ang), 500 + r * Math.sin(ang));
  }
  fire('pointerup', 1, 0, 0);
  fire('pointerup', 2, 0, 0);
});
await page.waitForTimeout(800);
report.afterPinch = await page.evaluate(presentingExpr);
await page.screenshot({ path: join(shots, `${name}-room-pinched.png`) });
await page.evaluate(`${hooks}.exit()`).catch(() => undefined);
await page.waitForTimeout(1500);
report.afterLeave = await page.evaluate(presentingExpr);
report.buttonsAfterLeave = await visibleButtons(page);
await page.screenshot({ path: join(shots, `${name}-after-leave.png`) });
console.log('after leave:', JSON.stringify(report.afterLeave), JSON.stringify(report.buttonsAfterLeave));
report.logs = [...new Set(logs)].slice(-40);
writeFileSync(join(shots, `${name}.json`), JSON.stringify(report, null, 2));
await browser.close();
console.log(`wrote ${join(shots, name)}-*.png`);
