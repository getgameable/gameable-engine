/**
 * Clean stills of the character for a designer's mockups: the page's picture alone, no controls, no badge, no rings,
 * no words (`--controls` keeps them: a proof of the built page). A phone's size at 3x or a computer's or a headset's
 * flat page at 1x.
 *
 *   node run-stills.mjs <url> <out.png> --kind flat|phone|room|computer|headset [--aside 0.6] [--settle 4] [--controls]
 *
 * `flat`: the ordinary page on a laptop string at a phone's size, framed by the page's own `view` (passed in the
 * url); `phone`: the page as a Pixel opens it (412 x 915 at 3x, the phone's browser string, a room view on
 * offer); `room`: the phone's room view in the emulator's living room, she placed 1.8 m ahead, the phone a little to
 * the side (`--aside` metres); `computer`: the page in a laptop's browser, 1440 x 900; `headset`: the flat page as a
 * headset's browser shows it, 1920 x 1080. Waits `--settle` seconds for her idle to settle before the picture.
 */
/* global window, document */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

import { installEmulator, launch, openAndWait, opt, UA } from './emulate.mjs';

const args = process.argv.slice(2);
const [url, out] = args;
if (!url || !out || url.startsWith('--')) {
  console.error('node run-stills.mjs <url> <out.png> --kind flat|phone|room|computer|headset [--aside 0.6] [--settle 4]');
  process.exit(1);
}
const kind = opt(args, '--kind', 'flat');
const aside = Number(opt(args, '--aside', '0.6'));
const settle = Number(opt(args, '--settle', '4'));
mkdirSync(dirname(out), { recursive: true });
const phone = kind === 'flat' || kind === 'phone' || kind === 'room';
const viewport =
  kind === 'flat'
    ? { width: 414, height: 896 }
    : kind === 'phone' || kind === 'room'
      ? { width: 412, height: 915 }
      : kind === 'computer'
        ? { width: 1440, height: 900 }
        : { width: 1920, height: 1080 };
const browser = await launch(args);
const context = await browser.newContext({
  viewport,
  deviceScaleFactor: phone ? 3 : 1,
  isMobile: kind === 'room' || kind === 'phone',
  hasTouch: kind === 'room' || kind === 'phone',
  ignoreHTTPSErrors: true,
  userAgent: kind === 'room' || kind === 'phone' ? UA.phone : kind === 'headset' ? UA.quest3 : UA.laptop,
});
const page = await context.newPage();
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${String(e)}`));
if (kind === 'phone') await installEmulator(page, 'phone');
if (kind === 'room') {
  await installEmulator(page, 'phone');
  await page.addInitScript(() => {
    try {
      window.sessionStorage.setItem('gameable-xr-entry', 'ar');
    } catch {
      // no storage
    }
  });
}
if (kind === 'headset') await installEmulator(page, 'quest3');
const { ready, seconds } = await openAndWait(page, url, 'window.__VISIT__?.readyMs || window.__VISIT__?.error');
console.log('ready', ready, 'after', seconds, 's');
if (kind === 'room') {
  await page.evaluate('window.__AOS_XR__.enter("ar")');
  await page.waitForTimeout(2500);
  // The phone aimed at the floor 1.8 m ahead; the tap places her there; then the phone steps a little to the side
  // and looks at her middle, level.
  const aim = (from, to) =>
    page.evaluate(
      ({ from, to }) => {
        const d = window.__XRDEVICE__;
        if (from) d.position.set(from[0], from[1], from[2]);
        const dx = to[0] - d.position.x;
        const dy = to[1] - d.position.y;
        const dz = to[2] - d.position.z;
        const len = Math.hypot(dx, dy, dz);
        const yaw = Math.atan2(-dx, -dz);
        const pitch = Math.asin(dy / len);
        const sy = Math.sin(yaw / 2);
        const cy = Math.cos(yaw / 2);
        const sx = Math.sin(pitch / 2);
        const cx = Math.cos(pitch / 2);
        d.quaternion.set(cy * sx, sy * cx, -sy * sx, cy * cx);
      },
      { from, to },
    );
  await aim(null, [0, 0, -1.8]);
  await page.waitForTimeout(1200);
  const placed = await page.evaluate('window.__AOS_XR__.tap()');
  console.log('placed', placed);
  await page.waitForTimeout(800);
  await aim([aside, 1.3, 0.3], [0, 0.95, -1.8]);
  await page.evaluate('window.__AOS_XR__.hideRings?.()');
}
// The picture alone: every control, card, note and the badge hidden (the canvas and the runtime's container stay);
// `--controls` keeps them all (a proof of a built look).
if (!args.includes('--controls')) {
  await page.addStyleTag({
    content:
      'button, .who, .chat, .actions, .gm-pill, .gameable-xr-overlay, .gameable-xr-hint, .gameable-xr-row, ' +
      '.gameable-xr-note, .gameable-xr-caption, #status, .backdrop-words, .page { display: none !important; }',
  });
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('body *')) {
      if (el.children.length === 0 && /Made with Gameable|Ready\. Press/i.test(el.textContent ?? '')) {
        let node = el;
        for (let i = 0; i < 4 && node.parentElement && node.parentElement !== document.body; i += 1) node = node.parentElement;
        node.style.display = 'none';
      }
    }
    for (const el of document.querySelectorAll('[class*="gameable-xr"], [class*="badge"], [class*="readout"]')) el.style.display = 'none';
  });
}
await page.waitForTimeout(settle * 1000);
await page.screenshot({ path: out, omitBackground: false });
console.log('wrote', out, JSON.stringify(viewport), phone ? 'at 3x' : 'at 1x');
const errors = logs.filter((l) => l.startsWith('pageerror'));
if (errors.length) console.log('page errors:', errors.slice(0, 3));
await browser.close();
