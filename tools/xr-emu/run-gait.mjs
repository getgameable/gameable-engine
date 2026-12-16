/**
 * One and the same walk, recorded three ways, to tell whose a fault in the gait is: the same `walkto` line to the
 * game through the page's own `tell` hook (the spot 1.6 m to her side, so the front camera sees the walk side-on),
 * on (a) the ordinary flat page (the WebGPU path, no view), (b) the flat page booted on the lighter WebGL path
 * (`?xrtest=1`, no view entered), (c) a phone's room view at life size (placed, then the same line). Each run logs
 * what the page says of the motion set and clips in use, and samples her root, hips and feet joints through the
 * walk: root speed, stride (the distance between one foot's successive plants), the hips' height against standing.
 *
 *   node run-gait.mjs <url> <name> --mode flat|lite|room [--id XV-4] [--title "<words>"] [--spot 1.6] [--out <folder>]
 *
 * Writes <name>.json (the samples and the numbers), <name>-*.png, and the clip <name>.mp4 (the id and title inside).
 * Emulation for the room view; a laptop's browser string for the flat page.
 */
/* global window, performance */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { installEmulator, launch, openAndWait, opt, shotsFolder, UA } from './emulate.mjs';

const args = process.argv.slice(2);
const [url, name] = args;
if (!url || !name || url.startsWith('--')) {
  console.error('node run-gait.mjs <url> <name> --mode flat|lite|room [--id XV-4] [--title "..."] [--spot 1.6]');
  process.exit(1);
}
const mode = opt(args, '--mode', 'flat');
const room = mode === 'room';
const spot = Number(opt(args, '--spot', '1.6'));
const shots = shotsFolder(args);
const id = opt(args, '--id', 'XV-0');
const title = opt(args, '--title', `Vesper walks ${String(spot)} m (${mode})`);
const viewport = room ? { width: 412, height: 915 } : { width: 960, height: 960 };
const videoDir = join(shots, `${name}-video`);
rmSync(videoDir, { recursive: true, force: true });

const browser = await launch(args);
const context = await browser.newContext({
  viewport,
  deviceScaleFactor: 1,
  isMobile: room,
  hasTouch: room,
  ignoreHTTPSErrors: true,
  userAgent: room ? UA.phone : UA.laptop,
  recordVideo: { dir: videoDir, size: viewport },
});
const page = await context.newPage();
const pageMadeAt = Date.now();
// `--camera still|side|front` (the room view): the phone stays where it is, or follows her along her walk from the
// side (2.4 m off her line, hip height, her whole body in frame) or from ahead (she walks toward it).
const cameraMode = opt(args, '--camera', 'still');
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${String(e)}`));
if (room) {
  await installEmulator(page, 'phone');
  await page.addInitScript(() => {
    try {
      window.sessionStorage.setItem('gameable-xr-entry', 'ar');
    } catch {
      // no storage
    }
  });
}
const readyExpr = 'window.__VISIT__?.readyMs || window.__VISIT__?.error';
const { ready, seconds } = await openAndWait(page, url, readyExpr);
const report = { url, mode, spot, loadSeconds: seconds, ready, samples: [] };
report.page = await page.evaluate(() => ({
  backend: window.__AOS_READY__?.backend ?? null,
  mode: window.__AOS_READY__?.mode ?? null,
  package: window.__VISIT__?.package ?? null,
  lite: window.__VISIT__?.lite ?? null,
  head: window.__VISIT__?.head ?? null,
  error: window.__VISIT__?.error ?? null,
}));
report.motion = await page.evaluate('window.__VISIT__?.motion?.() ?? null').catch((e) => String(e));
console.log('page:', JSON.stringify(report.page));
console.log('motion:', JSON.stringify(report.motion));
await page.waitForTimeout(1500);
await page.screenshot({ path: join(shots, `${name}-01-standing.png`) });

const JOINTS = ['root', 'Hips', 'LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase', 'Head'];
const sample = async (what) => {
  const s = await page.evaluate(
    (joints) => {
      const out = {
        t: performance.now(),
        joints: {},
        weights: window.__VISIT__?.weights?.() ?? null,
        clock: window.__VISIT__?.clock?.() ?? null,
      };
      for (const j of joints) {
        const r = window.__VISIT__?.joint?.(j) ?? null;
        out.joints[j] = r ? r.position.map((v) => Math.round(v * 10000) / 10000) : null;
      }
      return out;
    },
    JOINTS,
  );
  s.what = what;
  report.samples.push(s);
  return s;
};
/** The emulated phone put at `from` (real metres) and aimed at `to`; `from` null keeps it where it is. */
const phoneAt = (from, to) =>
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
/** Her root in real metres (the room view places the scene's origin 1.8 m ahead of the phone's start, unturned). */
const real = (root) => [root[0], 0, root[2] - 1.8];
/** The following phone, from her root (scene metres): beside her line from the side, or ahead of her from the front. */
const follow = async (root) => {
  if (!room || cameraMode === 'still' || !root) return;
  const r = real(root);
  if (cameraMode === 'side') await phoneAt([r[0], 1.0, r[2] + 2.4], [r[0], 0.9, r[2]]);
  // Ahead of her on her line (she walks toward -x in the room's real frame: a phone at +x saw her back).
  else if (cameraMode === 'front') await phoneAt([r[0] - 2.4, 1.0, r[2]], [r[0], 0.9, r[2]]);
};
if (room) {
  // The phone at the chest, aimed at the floor 1.8 m ahead: the ring; a tap places her there. Then the phone watches
  // the walk's middle from the front, level, so the walk is seen side-on.
  const headAim = async (x, z, y) =>
    page.evaluate(
      ({ x, z, y }) => {
        const d = window.__XRDEVICE__;
        const dx = x - d.position.x;
        const dy = y - d.position.y;
        const dz = z - d.position.z;
        const len = Math.hypot(dx, dy, dz);
        const yaw = Math.atan2(-dx, -dz);
        const pitch = Math.asin(dy / len);
        const sy = Math.sin(yaw / 2);
        const cy = Math.cos(yaw / 2);
        const sx = Math.sin(pitch / 2);
        const cx = Math.cos(pitch / 2);
        d.quaternion.set(cy * sx, sy * cx, -sy * sx, cy * cx);
      },
      { x, z, y },
    );
  report.entered = await page.evaluate('window.__AOS_XR__.enter("ar")').then(() => true).catch((e) => String(e));
  await page.waitForTimeout(2500);
  await headAim(0, -1.8, 0);
  await page.waitForTimeout(1200);
  report.placed = await page.evaluate('window.__AOS_XR__.tap()').catch((e) => String(e));
  await page.waitForTimeout(1200);
  await headAim(spot / 2, -1.8, 0.9);
  await page.waitForTimeout(800);
  report.presenting = await page.evaluate('window.__AOS_XR__.presenting()');
  console.log('room view:', JSON.stringify(report.presenting), 'placed', report.placed);
}
const standing = await sample('standing');
await follow(standing.joints.root);
await page.waitForTimeout(600);
await page.screenshot({ path: join(shots, `${name}-02-before-walk.png`) });
// The same walk in every run: to (spot, 0) scene metres from where she stands, the person at (0, 2.5) ahead of her.
const line = `walkto:${String(spot)},0,0,2.5`;
const t0 = Date.now();
await page.evaluate((l) => window.__VISIT__.tell(l), line);
report.line = line;
report.walkSentAtSecondsIntoClip = (t0 - pageMadeAt) / 1000;
let moved = false;
let stopped = false;
let lastRoot = standing.joints.root;
let still = 0;
while (Date.now() - t0 < 20_000) {
  await page.waitForTimeout(66);
  const s = await sample('walk');
  const r = s.joints.root;
  await follow(r);
  if (r && lastRoot) {
    const d = Math.hypot(r[0] - lastRoot[0], r[2] - lastRoot[2]);
    if (d > 0.004) {
      moved = true;
      still = 0;
    } else if (moved) still += 1;
  }
  lastRoot = r;
  if (moved && still > 15) {
    stopped = true;
    break;
  }
  if (!moved && Date.now() - t0 > 6000) break;
}
await page.waitForTimeout(800);
await page.screenshot({ path: join(shots, `${name}-03-after-walk.png`) });
report.walk = { moved, stopped, seconds: (Date.now() - t0) / 1000 };

// The numbers: root speed over the moving part, the hips' height while walking against standing, the stride.
const walking = report.samples.filter((s) => s.what === 'walk' && s.joints.root);
const t = (s) => s.t / 1000;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
let path = 0;
let firstMove = null;
let lastMove = null;
for (let i = 1; i < walking.length; i += 1) {
  const d = dist(walking[i].joints.root, walking[i - 1].joints.root);
  if (d > 0.004) {
    path += d;
    firstMove ??= walking[i - 1];
    lastMove = walking[i];
  }
}
const movingSeconds = firstMove && lastMove ? t(lastMove) - t(firstMove) : 0;
const hipsWalking = walking.filter((s) => s.joints.Hips && firstMove && lastMove && s.t >= firstMove.t && s.t <= lastMove.t).map((s) => s.joints.Hips[1]);
const plants = (joint) => {
  // A plant: the foot's horizontal speed under 0.15 m/s for at least two samples; its place is the plant.
  const out = [];
  let run = [];
  for (let i = 1; i < walking.length; i += 1) {
    const a = walking[i - 1].joints[joint];
    const b = walking[i].joints[joint];
    if (!a || !b) continue;
    const v = dist(a, b) / Math.max(1e-3, t(walking[i]) - t(walking[i - 1]));
    if (v < 0.15) run.push(b);
    else {
      if (run.length >= 2) out.push(run[Math.floor(run.length / 2)]);
      run = [];
    }
  }
  if (run.length >= 2) out.push(run[Math.floor(run.length / 2)]);
  const strides = [];
  for (let i = 1; i < out.length; i += 1) strides.push(dist(out[i], out[i - 1]));
  return { plants: out.length, strides: strides.map((x) => Math.round(x * 1000) / 1000) };
};
const feet = (s) => (s.joints.LeftFoot && s.joints.RightFoot ? [s.joints.LeftFoot[1], s.joints.RightFoot[1]] : null);
// The engine's clock against the page's over the walk: 1.0 means the game's time runs with the wall's.
const clocked = walking.filter((s) => s.clock);
const clockRate =
  clocked.length > 1
    ? Math.round(
        ((clocked.at(-1).clock.elapsed - clocked[0].clock.elapsed) / Math.max(1e-3, (clocked.at(-1).clock.wall - clocked[0].clock.wall) / 1000)) * 1000,
      ) / 1000
    : null;
report.numbers = {
  engineSecondsPerWallSecond: clockRate,
  timeScale: clocked[0]?.clock.timeScale ?? null,
  fixedDt: clocked[0]?.clock.fixedDt ?? null,
  pathMetres: Math.round(path * 1000) / 1000,
  movingSeconds: Math.round(movingSeconds * 100) / 100,
  rootSpeedMetresPerSecond: movingSeconds > 0 ? Math.round((path / movingSeconds) * 1000) / 1000 : null,
  hipsHeightStanding: standing.joints.Hips ? standing.joints.Hips[1] : null,
  hipsHeightWalking: hipsWalking.length ? { min: Math.min(...hipsWalking), mean: Math.round((hipsWalking.reduce((a, b) => a + b, 0) / hipsWalking.length) * 10000) / 10000, max: Math.max(...hipsWalking) } : null,
  feetHeightStanding: feet(standing),
  feetHeightWalkingMin: walking.length ? Math.min(...walking.map((s) => feet(s)).filter(Boolean).flat()) : null,
  leftFoot: plants('LeftFoot'),
  rightFoot: plants('RightFoot'),
  clipsSeenWalking: [...new Set(walking.flatMap((s) => (s.weights ? Object.entries(s.weights).filter(([, w]) => w > 0.05).map(([n]) => n) : [])))],
  samples: walking.length,
};
console.log('numbers:', JSON.stringify(report.numbers));
report.logs = [...new Set(logs)].slice(-40);
if (room) await page.evaluate('window.__AOS_XR__.exit()').catch(() => undefined);
await page.waitForTimeout(500);
await context.close();
await browser.close();
const webm = readdirSync(videoDir).find((f) => f.endsWith('.webm'));
if (webm) {
  const source = join(videoDir, webm);
  const mp4 = join(shots, `${name}.mp4`);
  const font = ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 'C:/Windows/Fonts/arialbd.ttf'].find((f) => existsSync(f));
  // An apostrophe cannot be escaped inside the filter's quotes: the typographic one draws the same.
  const words = `${id}  ${title}`.replace(/'/g, '’').replace(/[\\:%]/g, (c) => `\\${c}`);
  const draw = `drawtext=text='${words}':${font ? `fontfile='${font.replace(/:/g, '\\:')}':` : ''}fontsize=${room ? 20 : 26}:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=10:x=16:y=16`;
  const r = spawnSync('ffmpeg', ['-y', '-i', source, '-vf', draw, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', '-movflags', '+faststart', mp4], { encoding: 'utf8' });
  if (r.status === 0 && existsSync(mp4)) {
    report.clip = { file: mp4, bytes: statSync(mp4).size };
    rmSync(videoDir, { recursive: true, force: true });
  } else renameSync(source, join(shots, `${name}.webm`));
}
writeFileSync(join(shots, `${name}.json`), JSON.stringify(report, null, 2));
console.log(`wrote ${join(shots, name)}.json; walk moved=${String(moved)} stopped=${String(stopped)}`);
process.exit(moved && stopped ? 0 : 1);
