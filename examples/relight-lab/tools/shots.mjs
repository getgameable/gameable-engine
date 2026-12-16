// shots.mjs <shots.json> <out dir> [--url http://127.0.0.1:5420/] [--w 900] [--h 1100] [--only <name>]
// A list of pictures of the relight lab, in one headless browser with WebGPU on. `shots.json` is
// `{ "query": "?character=Ari", "shots": [{ "name": "...", "query"?: "...", "run": "<script run on the page>",
// "wait"?: ms }] }`; a shot with its own `query` reloads the page. Prints one JSON line per picture.
/* global window */
import fs from 'node:fs';
import path from 'node:path';

import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const spec = JSON.parse(fs.readFileSync(args[0], 'utf8'));
const outDir = args[1];
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const base = opt('--url', 'http://127.0.0.1:5420/');
const width = Number(opt('--w', 900));
const height = Number(opt('--h', 1100));
const only = opt('--only', null);
const flags = [
  '--enable-unsafe-webgpu',
  '--enable-gpu',
  '--ignore-gpu-blocklist',
  '--use-angle=d3d11',
  '--disable-gpu-vsync',
  '--disable-frame-rate-limit',
];
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: flags });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
const problems = [];
page.on('pageerror', (e) => problems.push(String(e).slice(0, 400)));
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('404')) problems.push(m.text().slice(0, 400));
});

let loaded = null;
for (const shot of spec.shots) {
  if (only && !shot.name.includes(only)) continue;
  const query = shot.query ?? spec.query ?? '';
  if (loaded !== query) {
    await page.goto(base + query, { waitUntil: 'domcontentloaded' });
    await page
      .waitForFunction(() => window.__lab && (window.__lab.ready || window.__lab.error), null, {
        timeout: 240000,
      })
      .catch((e) => problems.push('ready timed out: ' + String(e).slice(0, 200)));
    loaded = query;
  }
  if (spec.before) await page.evaluate(spec.before);
  if (shot.run) await page.evaluate(shot.run);
  await page.waitForTimeout(shot.wait ?? spec.wait ?? 1200);
  const file = path.join(outDir, `${shot.name}.png`);
  await page.screenshot({ path: file });
  const state = await page
    .evaluate(() => ({ fps: window.__lab.fps, error: window.__lab.error, info: window.__lab.info }))
    .catch(() => null);
  console.log(JSON.stringify({ name: shot.name, file, state, problems: problems.splice(0) }));
}
await browser.close();
