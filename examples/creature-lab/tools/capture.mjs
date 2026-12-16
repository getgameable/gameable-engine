// capture.mjs <out-folder> <url> [--size 768] [--w <width>] [--wait <ms>] [--frames <n>] [--every <steps>] [--timing]
//   [--hit small|big] [--before <steps>] [--hash]
// The creature lab in a headless browser with WebGPU on (Edge where installed, else Playwright's Chromium), the
// viewport at pixel ratio 1. Once the page has drawn (`window.__lab.ready`) and `wait` ms more: `--timing` waits for
// the page's timing sheet; then `still.png`; then, with `--frames n`, the page is stepped `every` frames of 1/60 s at a
// time (`__lab.step`) and each drawn frame saved as frame_0001.png ... (a clip at 60 / every frames a second);
// `--hit` hits the creature after `--before` steps (the ragdoll page, `&physics=1`). Writes result.json: the seconds,
// the page's problems and its state.
/* global window */
import fs from 'node:fs';
import path from 'node:path';

import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const outDir = args[0];
const url = args[1];
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const has = (name) => args.includes(name);
const size = Number(opt('--size', 768));
const width = Number(opt('--w', size));
const waitMs = Number(opt('--wait', 2500));
const frames = Number(opt('--frames', 0));
const every = Number(opt('--every', 2));
const hit = opt('--hit', null);
const before = Number(opt('--before', 30));
const flags = [
  '--enable-unsafe-webgpu',
  '--enable-gpu',
  '--ignore-gpu-blocklist',
  '--use-angle=d3d11',
  '--disable-gpu-vsync',
  '--disable-frame-rate-limit',
];

/** Edge where it is installed (it ships WebGPU), else Playwright's own Chromium. */
async function launch() {
  try {
    return await chromium.launch({ channel: 'msedge', headless: true, args: flags });
  } catch {
    return chromium.launch({ channel: 'chromium', headless: true, args: flags });
  }
}

fs.mkdirSync(outDir, { recursive: true });
const browser = await launch();
const page = await browser.newPage({
  viewport: { width: width + 40, height: size + 80 },
  deviceScaleFactor: 1,
});
const problems = [];
const logs = [];
page.on('pageerror', (e) => problems.push(String(e).slice(0, 400)));
page.on('console', (m) => {
  logs.push(`${m.type()}: ${m.text().slice(0, 400)}`);
  if (m.type() === 'error' && !m.text().includes('404')) problems.push(m.text().slice(0, 400));
});
const t0 = Date.now();
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page
  .waitForFunction(() => window.__lab && (window.__lab.ready || window.__lab.error), null, {
    timeout: 240000,
  })
  .catch((e) => problems.push('ready timed out: ' + String(e).slice(0, 200)));
const readySeconds = (Date.now() - t0) / 1000;
await page.waitForTimeout(waitMs);
const shot = (name) =>
  page.screenshot({ path: path.join(outDir, name), clip: { x: 0, y: 0, width, height: size } });
if (has('--timing')) {
  await page
    .waitForFunction(
      () => (window.__lab && window.__lab.timing) || (window.__lab && window.__lab.error),
      null,
      { timeout: 120000 },
    )
    .catch((e) => problems.push('timing timed out: ' + String(e).slice(0, 200)));
}
await shot('still.png');
for (let f = 1; f <= frames; f++) {
  if (hit && f === Math.max(1, Math.round(before / every))) {
    const said = await page.evaluate((strength) => window.__lab.hit(strength), hit);
    logs.push(`hit: ${String(said)}`);
  }
  await page.evaluate((n) => window.__lab.step(n), every);
  await shot(`frame_${String(f).padStart(4, '0')}.png`);
}
// `--hash`: the four point buffers' fingerprints as last drawn (WebGPU)
const hash = has('--hash')
  ? await page
      .evaluate(() => window.__lab.sinkHash())
      .catch((e) => ({ error: String(e).slice(0, 200) }))
  : undefined;
const state = await page.evaluate(() => window.__lab ?? null).catch(() => null);
const result = {
  url,
  readySeconds,
  seconds: (Date.now() - t0) / 1000,
  problems,
  hash,
  state,
  logs: logs.slice(-60),
};
fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify(result, null, 2));
console.log(
  JSON.stringify({
    readySeconds,
    problems,
    ready: state?.ready,
    error: state?.error,
    info: state?.info,
    timing: state?.timing,
    walker: state?.walker,
  }),
);
await browser.close();
