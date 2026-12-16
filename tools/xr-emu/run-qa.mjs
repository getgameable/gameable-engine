/**
 * The QA pass of the published page on a phone: every state walked at a
 * phone's size and browser string, one picture per state, so each can be checked for: nothing off-screen, nothing
 * over her face, every button's state obvious, every error in plain words.
 *
 *   node run-qa.mjs <url> <out folder> --device pixel|iphone [--line "<what to say>"] [--browser chrome]
 *
 * The states, in order (each a numbered picture): 01 loading (the first screen, before she is drawn), 02 loaded,
 * 03 talking (a typed line, her reply playing), 04 typing (the typing field open), 05 the room press (the page
 * reloaded into the lighter path: the prompt to tap), 06 in the room before placing (the floor hint), 07 placed,
 * 08 walking (a floor tap, mid-walk), 09 after Exit (back on the page). Writes <out>/<device>-NN-<state>.png and
 * <out>/<device>.json (what each state showed: the words on screen, the buttons, anything off-screen). Emulation.
 */
/* global window, document, getComputedStyle */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { installEmulator, launch, opt, UA, visibleButtons } from './emulate.mjs';

const args = process.argv.slice(2);
const [url, out] = args;
if (!url || !out || url.startsWith('--')) {
  console.error('node run-qa.mjs <url> <out folder> --device pixel|iphone [--line "..."]');
  process.exit(1);
}
const device = opt(args, '--device', 'pixel');
const line = opt(args, '--line', 'In one short sentence, who are you?');
mkdirSync(out, { recursive: true });
// A Pixel (412 x 915 at 3x) and an iPhone (440 x 758 at 3x, Safari's string: the engine's phone rules read it).
const DEVICES = {
  pixel: { viewport: { width: 412, height: 915 }, scale: 3, ua: UA.phone },
  iphone: {
    viewport: { width: 440, height: 758 },
    scale: 3,
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1',
  },
};
const dev = DEVICES[device] ?? DEVICES.pixel;
const report = { url, device, viewport: dev.viewport, states: [] };
const browser = await launch(args);
const context = await browser.newContext({
  viewport: dev.viewport,
  deviceScaleFactor: dev.scale,
  isMobile: true,
  hasTouch: true,
  ignoreHTTPSErrors: true,
  userAgent: dev.ua,
  permissions: ['microphone'],
});
const page = await context.newPage();
const logs = [];
page.on('pageerror', (e) => logs.push(`pageerror: ${String(e)}`));
await installEmulator(page, 'phone');

/** What is on screen: the visible words (and whether any box runs past the screen's edges), the buttons, the errors. */
const onScreen = () =>
  page.evaluate(() => {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const words = [];
    const off = [];
    for (const el of document.querySelectorAll('button, p, b, span, div, input')) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
      const text = (el.children.length === 0 ? el.textContent : el.getAttribute('aria-label') ?? '')?.trim() ?? '';
      if (text) words.push(text.slice(0, 80));
      if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) off.push({ text: text.slice(0, 40), tag: el.tagName.toLowerCase(), cls: el.className, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] });
    }
    const fail = document.querySelector('.page-fail');
    return {
      words: [...new Set(words)],
      offScreen: off,
      error: fail && !fail.hidden ? fail.textContent : null,
      mic: document.querySelector('.page-mic')?.getAttribute('data-look') ?? null,
      hint: document.querySelector('.gameable-xr-hint:not([hidden])')?.textContent ?? null,
      chip: document.querySelector('.page-chip:not([hidden])')?.textContent ?? null,
      wait: document.querySelector('.page-wait:not([hidden])')?.textContent ?? null,
      prompt: document.querySelector('.page-enter')?.textContent ?? null,
    };
  });
let n = 0;
const shot = async (state, extra = {}) => {
  n += 1;
  const file = join(out, `${device}-${String(n).padStart(2, '0')}-${state}.png`);
  await page.screenshot({ path: file });
  const seen = await onScreen().catch((e) => ({ error: String(e) }));
  const entry = { n, state, file, ...seen, buttons: await visibleButtons(page).catch(() => null), ...extra };
  report.states.push(entry);
  console.log(`${String(n).padStart(2, '0')} ${state}: ${JSON.stringify({ words: entry.words, off: entry.offScreen, error: entry.error, mic: entry.mic, hint: entry.hint, chip: entry.chip, wait: entry.wait, prompt: entry.prompt })}`);
  return entry;
};

// 01 loading: the first screen, a moment after the page opens (before she is drawn).
await page.goto(url, { waitUntil: 'commit' });
await page.waitForTimeout(700);
await shot('loading');
// 02 loaded.
await page.waitForFunction(() => window.__VISIT__?.readyMs || window.__VISIT__?.error, null, { timeout: 180_000 });
await page.waitForTimeout(2500);
await shot('loaded');
// 03 talking: a typed line (the microphone is the browser's fake device on a Pixel; an iPhone's string asks the same).
await page.evaluate((l) => window.__VISIT__.talk.ask(l), line);
let talked = false;
for (let i = 0; i < 160; i++) {
  await page.waitForTimeout(250);
  const m = await page.evaluate(() => window.__VISIT__?.talk?.measure?.() ?? null).catch(() => null);
  if (m?.state === 'speaking') {
    talked = true;
    await page.waitForTimeout(600);
    break;
  }
}
await shot('talking', { talked });
// 04 typing: the keyboard button opens the typing field.
await page.waitForFunction(() => (window.__VISIT__?.talk?.measure?.()?.state ?? 'idle') !== 'speaking', null, { timeout: 60_000 }).catch(() => undefined);
await page.click('.page-type').catch(() => undefined);
await page.waitForTimeout(500);
await shot('typing');
await page.keyboard.press('Escape').catch(() => undefined);
// 05 the room press: the first press reloads the page into the lighter path; after it, the prompt.
const room = await page.$('button[data-page="room"]');
if (room) {
  await Promise.all([page.waitForNavigation({ waitUntil: 'commit', timeout: 30_000 }).catch(() => undefined), room.click()]);
  await page.waitForFunction(() => window.__VISIT__?.readyMs || window.__VISIT__?.error, null, { timeout: 180_000 });
  await page.waitForTimeout(1500);
  await shot('room-press');
  // 06 in the room before placing: the prompt pressed (a tap anywhere), the phone pointed at the floor: the hint.
  await page.click('.page-enter').catch(async () => page.evaluate(() => window.__AOS_XR__?.enter?.('ar')));
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    const d = window.__XRDEVICE__;
    if (!d) return;
    const dx = 0 - d.position.x;
    const dy = 0 - d.position.y;
    const dz = -1.8 - d.position.z;
    const len = Math.hypot(dx, dy, dz);
    const yaw = Math.atan2(-dx, -dz);
    const pitch = Math.asin(dy / len);
    d.quaternion.set(Math.cos(yaw / 2) * Math.sin(pitch / 2), Math.sin(yaw / 2) * Math.cos(pitch / 2), -Math.sin(yaw / 2) * Math.sin(pitch / 2), Math.cos(yaw / 2) * Math.cos(pitch / 2));
  });
  await page.waitForTimeout(1200);
  await shot('before-placing', { presenting: await page.evaluate(() => window.__AOS_XR__?.presenting?.() ?? null).catch(() => null) });
  // 07 placed: the tap on the ring.
  const placed = await page.evaluate(() => window.__AOS_XR__?.tap?.()).catch((e) => String(e));
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    const d = window.__XRDEVICE__;
    if (!d) return;
    const dx = 0 - d.position.x;
    const dy = 1.0 - d.position.y;
    const dz = -1.8 - d.position.z;
    const len = Math.hypot(dx, dy, dz);
    const yaw = Math.atan2(-dx, -dz);
    const pitch = Math.asin(dy / len);
    d.quaternion.set(Math.cos(yaw / 2) * Math.sin(pitch / 2), Math.sin(yaw / 2) * Math.cos(pitch / 2), -Math.sin(yaw / 2) * Math.sin(pitch / 2), Math.cos(yaw / 2) * Math.cos(pitch / 2));
  });
  await page.waitForTimeout(1500);
  await shot('placed', { placed });
  // 08 walking: a tap on the floor ahead and to the side; the picture mid-walk.
  await page.evaluate(() => {
    const d = window.__XRDEVICE__;
    if (!d) return;
    const dx = 1.2 - d.position.x;
    const dy = 0 - d.position.y;
    const dz = -3.2 - d.position.z;
    const len = Math.hypot(dx, dy, dz);
    const yaw = Math.atan2(-dx, -dz);
    const pitch = Math.asin(dy / len);
    d.quaternion.set(Math.cos(yaw / 2) * Math.sin(pitch / 2), Math.sin(yaw / 2) * Math.cos(pitch / 2), -Math.sin(yaw / 2) * Math.sin(pitch / 2), Math.cos(yaw / 2) * Math.cos(pitch / 2));
  });
  await page.waitForTimeout(900);
  const sent = await page.evaluate(() => window.__AOS_XR__?.tap?.()).catch((e) => String(e));
  let walking = false;
  for (let i = 0; i < 16; i++) {
    await page.waitForTimeout(250);
    walking = (await page.evaluate(() => window.__AOS_XR__?.walking?.() ?? false).catch(() => false)) === true;
    if (walking) break;
  }
  await page.waitForTimeout(800);
  await shot('walking', { sent, walking });
  // 09 after Exit: the right button is the way out; the page comes back.
  await page.waitForTimeout(5000);
  // (The Exit button lives in the view's own layer, which the emulator does not click through: the page's exit hook
  // is the same press.)
  const exit = await page.$('button[data-page="leave"]');
  const left = page.waitForNavigation({ waitUntil: 'commit', timeout: 30_000 }).catch(() => undefined);
  const clicked = exit ? await exit.click({ timeout: 3000, force: true }).then(() => true, () => false) : false;
  if (!clicked) await page.evaluate(() => window.__AOS_XR__?.exit?.()).catch(() => undefined);
  await left;
  await page.waitForFunction(() => window.__VISIT__?.readyMs || window.__VISIT__?.error, null, { timeout: 180_000 }).catch(() => undefined);
  await page.waitForTimeout(2500);
  await shot('after-exit', { exitButton: exit !== null });
} else {
  report.noRoomButton = true;
  console.log('no room button on this page');
}
report.logs = [...new Set(logs)].slice(-20);
writeFileSync(join(out, `${device}.json`), JSON.stringify(report, null, 2));
await context.close();
await browser.close();
console.log(`wrote ${join(out, device)}.json and ${String(n)} pictures`);
