/**
 * Prove a page's headset view in emulation (Meta's emulation runtime inside a headless browser): the buttons on a
 * Quest, Enter VR, both eyes drawn, the head turned, the panel pointed at and pressed (the view switched), a walk
 * on the left stick and a turn on the right (the following views' comfort), Leave, the page back as it was.
 *
 *   node run-vr.mjs <url> <name> [--device quest2|quest3] [--view <view>] [--out <folder>] [--press <KeyCode>]
 *                   [--sticks-first] [--hooks <expression>] [--ready <expression>] [--no-xr] [--browser msedge|chrome]
 *
 * `--sticks-first` walks and turns right after entering, before the still shots: for a game where standing still
 * is fatal (the first-person template's enemies reach the player in a few seconds).
 *
 * Writes <out>/<name>-*.png and <name>.json (what the page reported). Emulation, not a device: the frames a second
 * are this computer's, drawn through software where the headless browser has no GPU.
 */
/* global window, KeyboardEvent, setTimeout */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  gpuName,
  hookExpressions,
  installEmulator,
  launch,
  openAndWait,
  opt,
  pressPanel,
  pushStick,
  shotsFolder,
  turnHead,
  UA,
  visibleButtons,
} from './emulate.mjs';

const args = process.argv.slice(2);
const [url, name] = args;
if (!url || !name || url.startsWith('--')) {
  console.error('node run-vr.mjs <url> <name> [--device quest2|quest3] [--view <view>] [--out <folder>] [--no-xr]');
  process.exit(1);
}
const device = opt(args, '--device', 'quest2');
const noXr = args.includes('--no-xr');
const startView = opt(args, '--view', '');
const shots = shotsFolder(args);
const { hooks, ready: readyExpr, state: stateExpr } = hookExpressions(args);
const presentingExpr = `${hooks}?.presenting?.() ?? null`;

const browser = await launch(args);
const context = await browser.newContext({
  viewport: { width: 1600, height: 800 },
  deviceScaleFactor: 1,
  ignoreHTTPSErrors: true,
  userAgent: noXr ? UA.laptop : (UA[device] ?? UA.quest2),
});
const page = await context.newPage();
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${String(e)}`));
if (!noXr) await installEmulator(page, device);

const { ready, seconds } = await openAndWait(page, url, readyExpr);
const report = { url, device: noXr ? 'laptop (no headset)' : device, emulation: !noXr, loadSeconds: seconds, ready };
report.flat = await page.evaluate(stateExpr);
report.gpu = await gpuName(page);
console.log('gpu:', report.gpu);
report.buttons = await visibleButtons(page);
await page.screenshot({ path: join(shots, `${name}-flat.png`) });
console.log('buttons shown:', JSON.stringify(report.buttons));

if (!noXr) {
  report.entered = await page
    .evaluate(
      async ({ hooks, startView }) => {
        const h = eval(hooks);
        await h.enter('vr', startView || undefined);
        return true;
      },
      { hooks, startView },
    )
    .catch((e) => String(e));
  await page.waitForTimeout(2500);
  // A key the page should see once inside (the action template: Enter chooses the hero and play begins).
  const pressCode = opt(args, '--press', '');
  if (pressCode) {
    await page.evaluate((code) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
      setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true })), 120);
    }, pressCode);
    await page.waitForTimeout(Number(opt(args, '--press-wait', '4000')));
  }
  // The sticks: a second of walking on the left (the game's W), a flick of the right (a 30-degree step).
  const sticks = async () => {
    await pushStick(page, 'left', 0, -1, 1200, async () => {
      await page.screenshot({ path: join(shots, `${name}-vr-walking.png`) });
    });
    await page.screenshot({ path: join(shots, `${name}-vr-after-walk.png`) });
    report.afterWalk = await page.evaluate(presentingExpr);
    await pushStick(page, 'right', 1, 0, 300);
    await page.screenshot({ path: join(shots, `${name}-vr-after-turn.png`) });
    report.afterTurn = await page.evaluate(presentingExpr);
  };
  const sticksFirst = args.includes('--sticks-first');
  if (sticksFirst) await sticks();
  const samples = [];
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(1000);
    samples.push(await page.evaluate(presentingExpr));
  }
  report.presenting = samples;
  console.log('presenting:', JSON.stringify(samples[samples.length - 1]));
  await page.screenshot({ path: join(shots, `${name}-vr-both-eyes.png`) });
  // The head turned 35 degrees to the left: the scene stays, the view turns with the head.
  await turnHead(page, 35);
  await page.screenshot({ path: join(shots, `${name}-vr-head-turned.png`) });
  await turnHead(page, 0);
  report.buttonsWhilePresenting = await visibleButtons(page);
  if (!sticksFirst) await sticks();
  // The in-headset panel: its buttons, the first view switch pointed at and pressed.
  report.panel = await page.evaluate(`${hooks}.panel()`);
  console.log('panel:', JSON.stringify(report.panel.map((b) => b.label)));
  const viewButton = report.panel.find((b) => b.id.startsWith('view-'));
  if (viewButton) {
    await pressPanel(page, hooks, new RegExp(`^${viewButton.label}$`), { aimOnly: true });
    await page.screenshot({ path: join(shots, `${name}-vr-panel-hover.png`) });
    await pressPanel(page, hooks, new RegExp(`^${viewButton.label}$`));
    await page.waitForTimeout(1200);
    report.afterViewPress = await page.evaluate(presentingExpr);
    report.panelAfterViewPress = (await page.evaluate(`${hooks}.panel()`)).map((b) => b.label);
    console.log('after the view press:', JSON.stringify(report.afterViewPress), JSON.stringify(report.panelAfterViewPress));
    await page.screenshot({ path: join(shots, `${name}-vr-panel-pressed.png`) });
  }
  // Leave through the panel's own button.
  report.aimedLeave = await pressPanel(page, hooks, /^Leave$/);
  await page.waitForTimeout(800);
  report.leftThroughPanel = (await page.evaluate(presentingExpr))?.mode === null;
  console.log('left through the panel:', report.leftThroughPanel);
  await page.evaluate(`${hooks}.exit()`).catch(() => undefined);
  await page.waitForTimeout(1500);
  report.afterLeave = await page.evaluate(presentingExpr);
  report.buttonsAfterLeave = await visibleButtons(page);
  await page.screenshot({ path: join(shots, `${name}-after-leave.png`) });
  console.log('after leave:', JSON.stringify(report.afterLeave), JSON.stringify(report.buttonsAfterLeave));
}
report.logs = [...new Set(logs)].slice(-40);
writeFileSync(join(shots, `${name}.json`), JSON.stringify(report, null, 2));
await browser.close();
console.log(`wrote ${join(shots, name)}-*.png`);
