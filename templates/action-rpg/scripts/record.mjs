/**
 * See it in motion: the action template played through in a headless browser with WebGPU
 * (the desk with keys, or a phone's size with real touch events), recorded to an MP4 under
 * 5 MB, a phone-light copy, a strip at ten pictures a second, and the page's measures as
 * JSON (when the first hero stood, the camera, the HUD at each step, errors).
 *
 *   node scripts/record.mjs <out dir> [desk|phone] [base url]
 *
 * Needs the dev server (`npm run dev`, port 5183) or a preview, Edge, and ffmpeg on the path.
 * The engine's own `playwright-core` drives the browser; nothing is installed.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/* global window, setTimeout */
import { chromium } from 'playwright-core';

const [outArg, modeArg, baseArg] = process.argv.slice(2);
if (!outArg) {
  console.error('node scripts/record.mjs <out dir> [desk|phone] [base url]');
  process.exit(1);
}
const mode = modeArg === 'phone' ? 'phone' : 'desk';
const base = baseArg ?? 'http://127.0.0.1:5183/';
const out = outArg;
const videos = join(out, 'video');
rmSync(out, { recursive: true, force: true });
mkdirSync(videos, { recursive: true });
const W = mode === 'phone' ? 844 : 1280;
const H = mode === 'phone' ? 390 : 720;

const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: [
    '--enable-unsafe-webgpu',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--use-angle=d3d11',
    '--no-sandbox',
  ],
});
const context = await browser.newContext({
  viewport: { width: W, height: H },
  deviceScaleFactor: 1,
  hasTouch: mode === 'phone',
  isMobile: mode === 'phone',
  recordVideo: { dir: videos, size: { width: W, height: H } },
});
const page = await context.newPage();
const problems = [];
const logs = [];
page.on('pageerror', (e) => problems.push(String(e).slice(0, 300)));
page.on('console', (m) => {
  logs.push(`${m.type()}: ${m.text().slice(0, 200)}`);
  if (m.type() === 'error') problems.push(m.text().slice(0, 300));
});
const cdp = mode === 'phone' ? await context.newCDPSession(page) : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const steps = [];
const t0 = Date.now();
const at = () => +((Date.now() - t0) / 1000).toFixed(2);
const read = () =>
  page.evaluate(() => {
    const a = window.__ACTION__;
    if (!a) return null;
    return {
      phase: a.phase,
      focus: a.focus,
      hud: a.hud(),
      camera: a.camera().map((n) => +n.toFixed(2)),
      bytes: a.bytes,
      total: a.total,
      firstHeroMs: a.firstHeroMs,
      readyMs: a.readyMs,
      heroes: a.heroes.map((h) => ({ id: h.id, drawn: h.drawn, package: h.package })),
      error: a.error,
    };
  });
const note = async (what) => {
  const s = await read();
  steps.push({ at: at(), what, ...(s ?? {}) });
  console.log(
    `${String(at()).padStart(7)} s  ${what}  ${s ? `${s.phase} hp ${s.hud?.health ?? '-'} standing ${s.hud?.enemies ?? '-'} fallen ${s.hud?.fallen ?? '-'}` : ''}`,
  );
};
const hold = async (code, ms) => {
  await page.keyboard.down(code);
  await sleep(ms);
  await page.keyboard.up(code);
};
const touch = (type, points) =>
  cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map((p, i) => ({
      x: p.x,
      y: p.y,
      id: p.id ?? i,
      radiusX: 4,
      radiusY: 4,
      force: 1,
    })),
  });
/** One finger from a to b over ms. */
const swipe = async (a, b, ms, steps = 20) => {
  await touch('touchStart', [a]);
  for (let i = 1; i <= steps; i += 1) {
    const k = i / steps;
    await touch('touchMove', [{ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }]);
    await sleep(ms / steps);
  }
  await touch('touchEnd', []);
};
const tap = async (p) => {
  await touch('touchStart', [p]);
  await sleep(60);
  await touch('touchEnd', []);
};
/** The left thumb's stick held toward `dir` for ms (the stick appears where the thumb lands). */
const stick = async (dx, dy, ms) => {
  const a = { x: W * 0.18, y: H * 0.72 };
  await touch('touchStart', [a]);
  const b = { x: a.x + dx * 48, y: a.y + dy * 48 };
  for (let i = 1; i <= 6; i += 1) {
    await touch('touchMove', [{ x: a.x + (b.x - a.x) * (i / 6), y: a.y + (b.y - a.y) * (i / 6) }]);
    await sleep(30);
  }
  await sleep(ms);
  await touch('touchEnd', []);
};

console.log(`opening ${base} as ${mode} ${String(W)}x${String(H)}`);
await page.goto(base, { waitUntil: 'load' });
// The loading screen until the first hero stands (at most four minutes).
while (Date.now() - t0 < 240_000) {
  const s = await read();
  if (s?.readyMs) break;
  if (s?.error) break;
  await sleep(250);
}
await note('the first hero stands');
await sleep(2500);
// The selector: look at each hero, then choose the second.
if (mode === 'phone') {
  await swipe({ x: W * 0.7, y: H * 0.45 }, { x: W * 0.3, y: H * 0.45 }, 350);
  await sleep(1800);
  await note('swiped to the next hero');
  await swipe({ x: W * 0.7, y: H * 0.45 }, { x: W * 0.3, y: H * 0.45 }, 350);
  await sleep(1800);
  // A swipe starts on the right half: the left half of a phone's screen is the thumb stick.
  await swipe({ x: W * 0.55, y: H * 0.45 }, { x: W * 0.95, y: H * 0.45 }, 350);
  await sleep(1800);
  await note('swiped back');
  await tap({ x: W * 0.5, y: H * 0.4 });
} else {
  await page.keyboard.press('ArrowRight');
  await sleep(1800);
  await note('arrow right');
  await page.keyboard.press('ArrowRight');
  await sleep(1800);
  await page.keyboard.press('ArrowLeft');
  await sleep(1800);
  await note('arrow left');
  await page.keyboard.press('Enter');
}
await sleep(1200);
await note('chosen: play begins');
// Walk down the court until the fight starts.
const walkUntilFight = async () => {
  const start = Date.now();
  while (Date.now() - start < 20_000) {
    if (mode === 'phone') await stick(0, -1, 900);
    else await hold('KeyW', 900);
    const s = await read();
    if ((s?.hud?.enemies ?? 0) > 0 || s?.phase !== 'play') break;
  }
};
await walkUntilFight();
await note('the fight starts');
// Fight: step toward the nearest soldier and strike, until the fight is done or the hero falls.
const fightStart = Date.now();
while (Date.now() - fightStart < 45_000) {
  const s = await read();
  if (!s || s.phase !== 'play') break;
  if (s.hud?.fallen >= 2 || (s.hud?.enemies === 0 && s.hud?.fallen > 0)) break;
  if (mode === 'phone') {
    await stick(0, -1, 250);
    await tap({ x: W * 0.75, y: H * 0.5 });
  } else {
    await hold('KeyW', 250);
    await page.keyboard.press('KeyJ');
  }
  await sleep(700);
  await note('a blow');
}
await note('the fight ends');
const after = await read();
if (after?.phase === 'play') {
  // Through the broken doors: the level's end.
  const walkStart = Date.now();
  while (Date.now() - walkStart < 25_000) {
    if (mode === 'phone') await stick(0, -1, 900);
    else (await hold('ShiftLeft', 0), await hold('KeyW', 900));
    const s = await read();
    if (s?.phase !== 'play') break;
  }
  await note('the level ends');
} else if (after?.phase === 'dead') {
  await sleep(1500);
  if (mode === 'phone') await tap({ x: W * 0.5, y: H * 0.5 });
  else await page.keyboard.press('Enter');
  await sleep(1500);
  await note('again');
}
await sleep(2500);
const final = await read();
await context.close();
await browser.close();

const webm = readdirSync(videos).find((f) => f.endsWith('.webm'));
if (!webm) throw new Error('no video was written');
const source = join(out, 'capture.webm');
renameSync(join(videos, webm), source);
rmSync(videos, { recursive: true, force: true });
const seconds = Math.min(90, Math.ceil((Date.now() - t0) / 1000));
const ff = (args) =>
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' });
const name = `action-${mode}`;
ff([
  '-i',
  source,
  '-c:v',
  'libx264',
  '-pix_fmt',
  'yuv420p',
  '-crf',
  '27',
  '-preset',
  'medium',
  '-r',
  '25',
  '-vf',
  'scale=trunc(iw/2)*2:trunc(ih/2)*2',
  join(out, `${name}.mp4`),
]);
ff([
  '-i',
  join(out, `${name}.mp4`),
  '-c:v',
  'libx264',
  '-pix_fmt',
  'yuv420p',
  '-crf',
  '30',
  '-preset',
  'medium',
  '-vf',
  'scale=-2:480',
  join(out, `${name}-phone.mp4`),
]);
ff([
  '-i',
  join(out, `${name}.mp4`),
  '-frames:v',
  '1',
  '-vf',
  `fps=10,scale=256:-2,tile=10x${String(Math.min(8, Math.ceil(seconds / 1)))}:padding=2:margin=2`,
  join(out, `${name}-strip.png`),
]);
writeFileSync(
  join(out, 'measures.json'),
  JSON.stringify(
    {
      mode,
      width: W,
      height: H,
      steps,
      final,
      problems: problems.slice(0, 40),
      logs: logs.slice(-80),
    },
    null,
    2,
  ),
);
console.log(`wrote ${out} (${String(problems.length)} problems)`);
