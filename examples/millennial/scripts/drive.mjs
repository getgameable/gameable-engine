#!/usr/bin/env node
/* global window */
/**
 * Drive the game in a real browser (headless Edge with WebGPU) and keep what it shows: screenshots, a video, the
 * timings, the frame rate, every page error. One plan file says what to do:
 *
 *   node scripts/drive.mjs <out folder> <plan.json>
 *
 * plan: { url, viewport: [w, h], mobile, touch, throttleMbit, video, steps: [...] } where a step is one of
 *   { wait: ms } | { waitFor: "js expression", timeout } | { key: "KeyE" } | { down: "KeyW" } | { up: "KeyW" }
 *   { hold: "KeyW", ms } | { tell: "jump:s3" } | { shot: "name" } | { strip: "name", seconds, fps }
 *   { eval: "js", as: "name" } | { tap: [x, y] } | { swipe: [x1, y1, x2, y2, ms] } | { click: "#selector" }
 *   { walk: [[x, z], ...], by: "touch" | "keys", hurry } walks Saskia there as a player would: by the left thumb stick
 *     (touch) or W A S D (keys), against where the camera looks; { tapEl: "#use" } taps a button.
 * The page's own test hooks are `window.__M2__` (main.ts).
 */
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const [out, planPath] = process.argv.slice(2);
const plan = JSON.parse(readFileSync(planPath, 'utf8'));
mkdirSync(out, { recursive: true });
const base = plan.base ?? process.env.M2_BASE ?? 'http://127.0.0.1:5191/';
const [w, h] = plan.viewport ?? [1440, 900];
const browser = await chromium.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: plan.headless ?? true,
  args: ['--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'],
});
const context = await browser.newContext({
  viewport: { width: w, height: h },
  deviceScaleFactor: plan.dpr ?? 1,
  isMobile: plan.mobile ?? false,
  hasTouch: plan.touch ?? plan.mobile ?? false,
  userAgent: plan.mobile
    ? 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36'
    : undefined,
  recordVideo: plan.video ? { dir: out, size: { width: w, height: h } } : undefined,
});
const page = await context.newPage();
const result = { plan: planPath, problems: [], marks: {}, values: {} };
page.on('response', (r) => {
  if (r.status() >= 400) result.problems.push(`http ${r.status()}: ${r.url().slice(0, 200)}`);
});
page.on('pageerror', (e) => result.problems.push(`pageerror: ${String(e).slice(0, 400)}`));
page.on('console', (m) => {
  if (m.type() === 'error' || (m.type() === 'warning' && !m.text().includes('[millennial]'))) result.problems.push(`console ${m.type()}: ${m.text().slice(0, 400)}`);
});
if (plan.throttleMbit) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 20,
    downloadThroughput: (plan.throttleMbit * 1e6) / 8,
    uploadThroughput: (plan.throttleMbit * 1e6) / 8,
  });
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
}
const t0 = Date.now();
await page.goto(base + (plan.url ?? '?test=1'), { waitUntil: 'commit' });
result.marks.commit = Date.now() - t0;
// The loading screen's first frame: when the title is painted.
await page.waitForSelector('#loading h1', { timeout: 30000 });
result.marks.loadingScreen = Date.now() - t0;
/** Where Saskia stands and where the camera looks from (its yaw: atan2 of the camera's offset behind her). */
const where = () =>
  page.evaluate(() => {
    const p = window.__M2__.pos('saskia');
    return { x: p[0], z: p[2], yaw: window.__M2__.camYaw(), frozen: window.__M2__.view()?.frozen ?? false };
  });
let cdp = null;
const touch = async (type, points) => {
  cdp ??= await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
};
/** Until the play is free: go on from a card, answer a choice (the preferred words, else the first), wait out lines. */
const settle = async (prefer = [], by = 'keys', max = 90) => {
  const t0 = Date.now();
  while (Date.now() - t0 < max * 1000) {
    const v = await page.evaluate(() => window.__M2__.view());
    if (!v || v.ending) return v;
    if (v.card) {
      await page.waitForTimeout(900);
      if (by === 'touch') await page.tap('#card');
      else await page.keyboard.press('KeyE');
      await page.waitForTimeout(400);
      continue;
    }
    if (v.proof) {
      await page.waitForTimeout(1200);
      const n = prefer.includes('wrong-proof') && !result.values.wrongProofDone ? 1 : 2;
      result.values.wrongProofDone = true;
      if (by === 'touch') await page.tap(`#proof .option:nth-child(${n})`);
      else await page.keyboard.press(`Digit${n}`);
      await page.waitForTimeout(600);
      continue;
    }
    if (v.choices) {
      await page.waitForTimeout(1100);
      let n = 1;
      for (const p of prefer) {
        const hit = v.choices.items.find((c) => c.text.includes(p) || c.intent === p);
        if (hit) { n = hit.n; break; }
      }
      result.values.answers = [...(result.values.answers ?? []), v.choices.items.find((c) => c.n === n)?.text];
      if (by === 'touch') await page.tap(`#choices .choice:nth-child(${n})`);
      else await page.keyboard.press(`Digit${n}`);
      await page.waitForTimeout(600);
      continue;
    }
    if (!v.frozen) return v;
    await page.waitForTimeout(250);
  }
  return null;
};
/** Walk to each point: the stick (or the keys) pushed toward it, against the camera's yaw, re-aimed five times a second. */
const walk = async (points, by, hurry, prefer = []) => {
  const stick = { x: w * 0.2, y: h * 0.72 };
  let down = false;
  const held = new Set();
  const press = async (keys) => {
    for (const k of held) if (!keys.includes(k)) { await page.keyboard.up(k); held.delete(k); }
    for (const k of keys) if (!held.has(k)) { await page.keyboard.down(k); held.add(k); }
  };
  if (hurry && by === 'keys') await page.keyboard.down('ShiftLeft');
  if (hurry && by === 'touch') await page.tap('#hurry');
  let stop = false;
  for (const [tx, tz] of points) {
    if (stop) break;
    let best = Infinity;
    let since = Date.now();
    for (let i = 0; i < 900; i++) {
      const s = await where();
      const dx = tx - s.x;
      const dz = tz - s.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.4) break;
      // Held before she moves (a card closing): wait; held after (a conversation began): the walk is over.
      if (s.frozen) {
        // A card, a conversation or a choice holds her: go on from it or answer it, then walk on.
        if (down) { await touch('touchEnd', []); down = false; }
        await press([]);
        await settle(prefer, by);
        continue;
      }
      if (dist < best - 0.05) { best = dist; since = Date.now(); }
      if (Date.now() - since > 5000) break;
      const mx = (dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw)) / dist;
      const my = (-dx * Math.sin(s.yaw) - dz * Math.cos(s.yaw)) / dist;
      if (by === 'touch') {
        if (!down) { await touch('touchStart', [{ x: stick.x, y: stick.y, id: 1 }]); down = true; }
        await touch('touchMove', [{ x: stick.x + mx * 70, y: stick.y - my * 70, id: 1 }]);
      } else {
        const keys = [];
        if (my > 0.38) keys.push('KeyW');
        if (my < -0.38) keys.push('KeyS');
        if (mx > 0.38) keys.push('KeyD');
        if (mx < -0.38) keys.push('KeyA');
        await press(keys);
      }
      await page.waitForTimeout(150);
    }
  }
  if (down) await touch('touchEnd', []);
  await press([]);
  if (hurry && by === 'keys') await page.keyboard.up('ShiftLeft');
  if (hurry && by === 'touch') await page.tap('#hurry');
};
const step = async (s) => {
  if (s.wait) await page.waitForTimeout(s.wait);
  else if (s.waitFor) {
    await page.waitForFunction(s.waitFor, null, { timeout: s.timeout ?? 120000, polling: 100 });
    result.marks[s.as ?? s.waitFor.slice(0, 40)] = Date.now() - t0;
  } else if (s.key) await page.keyboard.press(s.key);
  else if (s.down) await page.keyboard.down(s.down);
  else if (s.up) await page.keyboard.up(s.up);
  else if (s.hold) {
    await page.keyboard.down(s.hold);
    await page.waitForTimeout(s.ms ?? 1000);
    await page.keyboard.up(s.hold);
  } else if (s.tell) await page.evaluate((t) => window.__M2__?.tell(t), s.tell);
  else if (s.shot) await page.screenshot({ path: join(out, `${s.shot}.png`) });
  else if (s.strip) {
    const n = Math.round((s.seconds ?? 3) * (s.fps ?? 10));
    for (let i = 0; i < n; i++) {
      const t = Date.now();
      await page.screenshot({ path: join(out, `${s.strip}_${String(i).padStart(3, '0')}.jpg`), type: 'jpeg', quality: 70 });
      const left = 1000 / (s.fps ?? 10) - (Date.now() - t);
      if (left > 0) await page.waitForTimeout(left);
    }
  } else if (s.eval) result.values[s.as ?? `v${Object.keys(result.values).length}`] = await page.evaluate(s.eval);
  else if (s.tap) await page.touchscreen.tap(s.tap[0], s.tap[1]);
  else if (s.click) await page.click(s.click);
  else if (s.walk) await walk(s.walk, s.by ?? 'keys', s.hurry, s.prefer ?? []);
  else if (s.settle) await settle(s.settle.prefer ?? [], s.settle.by ?? 'keys', s.settle.max ?? 90);
  else if (s.use) {
    // What E (or the Use button) would do here, kept for the run's record.
    const at = await page.evaluate(() => ({ prompt: window.__M2__.view()?.prompt, pos: window.__M2__.pos('saskia').map((n) => Math.round(n * 10) / 10), notebook: window.__M2__.view()?.notebook.length }));
    result.values.uses = [...(result.values.uses ?? []), at];
    if (s.use === 'touch') await page.tap('#use');
    else await page.keyboard.press('KeyE');
  }
  else if (s.tapEl) await page.tap(s.tapEl);
  else if (s.swipe) {
    const [x1, y1, x2, y2, ms] = s.swipe;
    const cdp = await context.newCDPSession(page);
    const steps = Math.max(2, Math.round((ms ?? 600) / 33));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x1, y: y1 }] });
    for (let i = 1; i <= steps; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x1 + ((x2 - x1) * i) / steps, y: y1 + ((y2 - y1) * i) / steps }] });
      await page.waitForTimeout(33);
    }
    if (!s.keep) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
};
try {
  for (const s of plan.steps ?? []) await step(s);
} catch (e) {
  result.problems.push(`driver: ${String(e).slice(0, 400)}`);
  await page.screenshot({ path: join(out, 'failed.png') }).catch(() => undefined);
}
result.values.report = await page.evaluate(() => {
  const r = window.__M2__?.report;
  return r ? JSON.parse(JSON.stringify(r)) : null;
}).catch(() => null);
result.values.error = await page.evaluate(() => window.__AOS_ERROR__ ?? null).catch(() => null);
const video = page.video();
await context.close();
if (video) result.video = await video.path();
await browser.close();
writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 1));
console.log(JSON.stringify({ marks: result.marks, problems: result.problems.slice(0, 8), values: Object.keys(result.values), video: result.video ?? null }));
