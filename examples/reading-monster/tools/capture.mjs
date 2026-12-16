// capture.mjs <out-folder> <url> [--size 720] [--w 1280] [--every 2] [--max 1200] [--after 1.2]
// The page in a headless browser with WebGPU on (Edge where installed, else Playwright's Chromium), pixel ratio 1.
// Once drawn (`window.__lab.ready`), the page is stepped `every` frames of 1/60 s at a time (`__lab.step`) and each
// drawn frame saved as frame_00001.png ... (a clip at 60 / every frames a second) until the show has said its line
// and `after` seconds more (or `max` frames). Writes frames.json (per frame: seconds into the show, what he is doing,
// what his drawn face shows, where he is) and result.json (the page's problems, its state).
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
const size = Number(opt('--size', 720));
const width = Number(opt('--w', 1280));
const every = Number(opt('--every', 2));
const max = Number(opt('--max', 1200));
const after = Number(opt('--after', 1.2));
const flags = [
  '--enable-unsafe-webgpu',
  '--enable-gpu',
  '--ignore-gpu-blocklist',
  '--use-angle=d3d11',
  '--mute-audio',
];

async function launch() {
  try {
    return await chromium.launch({ channel: 'msedge', headless: true, args: flags });
  } catch {
    return chromium.launch({ channel: 'chromium', headless: true, args: flags });
  }
}

fs.mkdirSync(outDir, { recursive: true });
const browser = await launch();
const page = await browser.newPage({ viewport: { width, height: size }, deviceScaleFactor: 1 });
const problems = [];
page.on('pageerror', (e) => problems.push(String(e).slice(0, 400)));
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('404')) problems.push(m.text().slice(0, 400));
});
const t0 = Date.now();
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page
  .waitForFunction(() => window.__lab && (window.__lab.ready || window.__lab.error), null, {
    timeout: 300000,
  })
  .catch((e) => problems.push('ready timed out: ' + String(e).slice(0, 200)));
const readySeconds = (Date.now() - t0) / 1000;
const shot = (name) =>
  page.screenshot({ path: path.join(outDir, name), clip: { x: 0, y: 0, width, height: size } });
const log = [];
for (let f = 1; f <= max; f++) {
  await page.evaluate((n) => window.__lab.step(n), every);
  await shot(`frame_${String(f).padStart(5, '0')}.png`);
  const s = await page.evaluate(() => ({
    t: window.__lab.showAt,
    phase: window.__lab.phase ?? null,
    face: window.__lab.face ?? null,
    walker: window.__lab.walker ?? null,
    talkAt: window.__lab.talkAt,
    lineSeconds: window.__lab.lineSeconds,
  }));
  log.push({ frame: f, ...s });
  if (s.talkAt > 0 && s.t > s.talkAt + s.lineSeconds + after) break;
}
fs.writeFileSync(path.join(outDir, 'frames.json'), JSON.stringify(log));
const state = await page.evaluate(() => window.__lab ?? null).catch(() => null);
fs.writeFileSync(
  path.join(outDir, 'result.json'),
  JSON.stringify(
    { url, readySeconds, seconds: (Date.now() - t0) / 1000, frames: log.length, problems, state },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({
    readySeconds,
    frames: log.length,
    problems,
    talkAt: state?.talkAt,
    error: state?.error,
  }),
);
await browser.close();
