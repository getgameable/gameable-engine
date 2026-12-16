// clip.mjs <out dir> <name> [--url http://127.0.0.1:5420/] [--query "?character=Ari"] [--seconds 10] [--w 1280] [--h 720]
// A short recording of the relight lab in motion: the key light turning round the character, then a
// lamp carried past. One .mp4 in <out dir>, named <name>.mp4 (ffmpeg on the path cuts the loading off the front).
/* global window */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const outDir = args[0];
const name = args[1];
const opt = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : fallback;
};
const base = opt('--url', 'http://127.0.0.1:5420/');
const query = opt('--query', '?character=Ari&place=manor&shadows=soft');
const seconds = Number(opt('--seconds', 10));
const width = Number(opt('--w', 1280));
const height = Number(opt('--h', 720));
const setup = opt('--setup', '');
const flags = [
  '--enable-unsafe-webgpu',
  '--enable-gpu',
  '--ignore-gpu-blocklist',
  '--use-angle=d3d11',
];
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: flags });
const warm = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
// Warm the dev server's transforms first, so the recording does not start on a loading page.
await warm.goto(base + query, { waitUntil: 'domcontentloaded' });
await warm.waitForFunction(() => window.__lab && (window.__lab.ready || window.__lab.error), null, {
  timeout: 240000,
});
await warm.close();

const began = Date.now();
const context = await browser.newContext({
  viewport: { width, height },
  deviceScaleFactor: 1,
  recordVideo: { dir: outDir, size: { width, height } },
});
const page = await context.newPage();
await page.goto(base + query, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__lab && (window.__lab.ready || window.__lab.error), null, {
  timeout: 240000,
});
if (setup) await page.evaluate(setup);
await page.waitForTimeout(500);
const lead = (Date.now() - began) / 1000;
await page.evaluate((s) => window.__lab.motion(s), seconds);
await page.waitForTimeout(seconds * 1000 + 500);
const fps = await page.evaluate(() => window.__lab.fps);
const video = page.video();
await context.close();
const from = await video.path();
// The recording starts with the page loading: cut to the motion (ffmpeg on the path).
const to = path.join(outDir, `${name}.mp4`);
execFileSync('ffmpeg', [
  '-y',
  '-loglevel',
  'error',
  '-ss',
  lead.toFixed(2),
  '-i',
  from,
  '-c:v',
  'libx264',
  '-crf',
  '18',
  '-pix_fmt',
  'yuv420p',
  to,
]);
fs.rmSync(from);
console.log(JSON.stringify({ file: to, fps }));
await browser.close();
