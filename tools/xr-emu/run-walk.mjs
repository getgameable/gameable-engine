/**
 * Prove the walk rule of the room and table views in emulation, as a clip: the character stands in the room, a tap
 * on the floor sends her walking there, she stops and turns to face the person, a second spot behind her sends her
 * back past where she was; a tap on her moves nothing. A phone (the camera view, the spot the ring shows, tapped
 * through the page's `tap` hook: the emulator has no finger) or a headset (the right controller pointed at the
 * floor, the trigger pulled: the emulator's own controller).
 *
 *   node run-walk.mjs <url> <name> [--device phone|quest3|quest2] [--out <folder>] [--id XV-1] [--title "<words>"]
 *                     [--no-clip] [--hooks <expression>] [--ready <expression>]
 *
 * Writes <out>/<name>.json (what the page reported, with where she stood at each step), <name>-*.png, and the clip
 * <name>.mp4 (the whole run as the device drew it, the id and title written inside the picture; needs ffmpeg).
 * Emulation, not a device.
 */
/* global window, document, getComputedStyle */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { hookExpressions, installEmulator, launch, openAndWait, opt, shotsFolder, UA, visibleButtons } from './emulate.mjs';

const args = process.argv.slice(2);
const [url, name] = args;
if (!url || !name || url.startsWith('--')) {
  console.error('node run-walk.mjs <url> <name> [--device phone|quest3|quest2] [--out <folder>] [--id XV-1] [--title "..."]');
  process.exit(1);
}
const device = opt(args, '--device', 'phone');
const phone = device === 'phone';
const shots = shotsFolder(args);
const clipWanted = !args.includes('--no-clip');
const id = opt(args, '--id', 'XV-0');
const title = opt(args, '--title', phone ? 'Vesper walks to a tapped spot (phone room view)' : 'Vesper walks to a pointed spot (headset)');
const { hooks, ready: readyExpr } = hookExpressions(args);
const presentingExpr = `${hooks}?.presenting?.() ?? null`;
const viewport = phone ? { width: 412, height: 915 } : { width: 1600, height: 800 };
const videoDir = join(shots, `${name}-video`);
rmSync(videoDir, { recursive: true, force: true });

const browser = await launch(args);
const context = await browser.newContext({
  viewport,
  deviceScaleFactor: 1,
  isMobile: phone,
  hasTouch: phone,
  ignoreHTTPSErrors: true,
  userAgent: phone ? UA.phone : (UA[device] ?? UA.quest3),
  ...(clipWanted ? { recordVideo: { dir: videoDir, size: viewport } } : {}),
});
const page = await context.newPage();
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${String(e)}`));
await installEmulator(page, phone ? 'phone' : device);
// A phone's published page reaches its room view in two presses: the first remembers the entry and reloads into the
// lighter drawing path, the second enters. The emulator starts after the first press: the entry is remembered before
// the page loads (`rememberXrEntry`), so the page boots on the lighter path as it does after the reload.
if (phone)
  await page.addInitScript(() => {
    try {
      window.sessionStorage.setItem('gameable-xr-entry', 'ar');
    } catch {
      // no storage: the page stays as it is and the run says so
    }
  });

const { ready, seconds } = await openAndWait(page, url, readyExpr);
const report = { url, device, emulation: true, loadSeconds: seconds, ready, steps: [] };
report.buttons = await visibleButtons(page);
console.log('buttons shown:', JSON.stringify(report.buttons));
await page.screenshot({ path: join(shots, `${name}-01-flat.png`) });

/** The device's head (a phone: the phone itself) aimed from its place at a floor point, real metres. */
const aimHead = (x, z) =>
  page.evaluate(
    ({ x, z }) => {
      const d = window.__XRDEVICE__;
      const dx = x - d.position.x;
      const dy = 0 - d.position.y;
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
    { x, z },
  );
/** The head aimed at a standing character's chest at a floor point (to watch her), real metres. */
const watch = (x, z) =>
  page.evaluate(
    ({ x, z }) => {
      const d = window.__XRDEVICE__;
      const dx = x - d.position.x;
      const dy = 1.0 - d.position.y;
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
    { x, z },
  );
/** The right controller, held at the hip, pointed at a floor point (real metres); then the trigger, when asked. */
const pointController = async (x, z, pull) => {
  await page.evaluate(
    ({ x, z }) => {
      const c = window.__XRDEVICE__.controllers.right;
      const from = [0.25, 1.1, -0.1];
      c.position.set(...from);
      const dir = [x - from[0], 0 - from[1], z - from[2]];
      const len = Math.hypot(...dir);
      dir[0] /= len;
      dir[1] /= len;
      dir[2] /= len;
      const a = [0, 0, -1];
      const dot = a[0] * dir[0] + a[1] * dir[1] + a[2] * dir[2];
      const cross = [
        a[1] * dir[2] - a[2] * dir[1],
        a[2] * dir[0] - a[0] * dir[2],
        a[0] * dir[1] - a[1] * dir[0],
      ];
      const w = 1 + dot;
      const n = Math.hypot(cross[0], cross[1], cross[2], w) || 1;
      c.quaternion.set(cross[0] / n, cross[1] / n, cross[2] / n, w / n);
    },
    { x, z },
  );
  await page.waitForTimeout(600);
  if (!pull) return;
  await page.evaluate(() => window.__XRDEVICE__.controllers.right.updateButtonValue('trigger', 1));
  await page.waitForTimeout(200);
  await page.evaluate(() => window.__XRDEVICE__.controllers.right.updateButtonValue('trigger', 0));
};
const standing = () => page.evaluate(`${hooks}?.standing?.() ?? null`).catch(() => null);
const walking = () => page.evaluate(`${hooks}?.walking?.() ?? null`).catch(() => null);
/** Wait for the walk to start (within 3 s) and end (within `limit` s); samples of where she stands meanwhile. */
const waitWalk = async (limit = 20) => {
  const t0 = Date.now();
  const samples = [];
  let started = false;
  while (Date.now() - t0 < limit * 1000) {
    await page.waitForTimeout(250);
    const w = await walking();
    const s = await standing();
    samples.push({ t: (Date.now() - t0) / 1000, walking: w, feet: s?.feet ?? null });
    if (w === true) started = true;
    else if (started) break;
    else if (Date.now() - t0 > 3000) break;
  }
  return { started, seconds: (Date.now() - t0) / 1000, ended: started && samples.at(-1)?.walking === false, samples };
};
const step = async (what, extra = {}) => {
  const s = await standing();
  const entry = { what, at: Date.now() - t0, feet: s?.feet ?? null, height: s?.height ?? null, presenting: await page.evaluate(presentingExpr), ...extra };
  report.steps.push(entry);
  console.log(`${(entry.at / 1000).toFixed(1)}s ${what}: feet ${JSON.stringify(entry.feet)} ${extra.walk ? `walk started=${String(extra.walk.started)} ended=${String(extra.walk.ended)} in ${extra.walk.seconds.toFixed(1)} s` : ''}`);
  return entry;
};
const t0 = Date.now();

// Where things stand in real metres (the rig's frame): the person at the origin facing -z.
// The phone: she is placed about 1.8 m ahead; the headset: the page stands her 1.8 m ahead by itself.
const HER = { x: 0, z: -1.8 };
const SPOT_1 = { x: 1.3, z: -3.3 }; // 2 m from her, ahead and to the right
const SPOT_2 = { x: -0.8, z: -1.6 }; // behind her from the first spot: back past where she started, to the left

report.entered = await page
  .evaluate(
    async ({ hooks, mode }) => {
      const h = eval(hooks);
      await h.enter(mode);
      return true;
    },
    { hooks, mode: phone ? 'ar' : 'vr' },
  )
  .catch((e) => String(e));
await page.waitForTimeout(2500);
report.presentingAtEntry = await page.evaluate(presentingExpr);
console.log('in the view:', JSON.stringify(report.presentingAtEntry));
if (phone) {
  // Point the phone at the floor 1.8 m ahead; the ring shows there; a tap places her on it.
  await aimHead(HER.x, HER.z);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(shots, `${name}-02-ring.png`) });
  report.placed = await page.evaluate(`${hooks}.tap()`).catch((e) => String(e));
  await page.waitForTimeout(1500);
  await step('placed', { placed: report.placed });
  await watch(HER.x, HER.z);
  await page.waitForTimeout(1500);
} else {
  await page.waitForTimeout(1500);
  await step('standing (headset places her by itself)');
}
await page.screenshot({ path: join(shots, `${name}-03-standing.png`) });
if (args.includes('--probe')) {
  // What the picture is made of: every canvas on the page (size, stacking, where it sits, its context), the drawn
  // pixels of each (read through a 2D canvas at the next frame), and a still with each kind of canvas hidden in turn.
  report.probe = await page.evaluate(
    () =>
      new Promise((resolve) => {
        window.requestAnimationFrame(() => {
          const canvases = [...document.querySelectorAll('canvas')].map((c) => {
            const cs = getComputedStyle(c);
            const r = c.getBoundingClientRect();
            let drawn;
            try {
              const probe = document.createElement('canvas');
              probe.width = Math.max(1, Math.round(c.width / 8));
              probe.height = Math.max(1, Math.round(c.height / 8));
              const g = probe.getContext('2d');
              g.drawImage(c, 0, 0, probe.width, probe.height);
              const d = g.getImageData(0, 0, probe.width, probe.height).data;
              let withAlpha = 0;
              let sum = 0;
              for (let i = 3; i < d.length; i += 4) {
                if (d[i] > 8) {
                  withAlpha += 1;
                  sum += d[i - 3] + d[i - 2] + d[i - 1];
                }
              }
              drawn = { sampled: d.length / 4, withAlpha, meanRgb: withAlpha ? Math.round(sum / (3 * withAlpha)) : null };
            } catch (e) {
              drawn = { error: String(e) };
            }
            const gl = c.getContext('webgl2') ?? c.getContext('webgl');
            const attrs = gl ? gl.getContextAttributes() : null;
            const parent = c.parentElement;
            return {
              id: c.id || null,
              dataset: { ...c.dataset },
              width: c.width,
              height: c.height,
              rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
              zIndex: cs.zIndex,
              position: cs.position,
              display: cs.display,
              visibility: cs.visibility,
              opacity: cs.opacity,
              parent: parent
                ? `${parent.tagName.toLowerCase()}${parent.id ? `#${parent.id}` : ''}${parent.dataset.webxr_runtime !== undefined ? '[runtime container]' : ''}`
                : null,
              context: attrs
                ? { alpha: attrs.alpha, premultipliedAlpha: attrs.premultipliedAlpha, preserveDrawingBuffer: attrs.preserveDrawingBuffer }
                : null,
              drawn,
            };
          });
          resolve({ canvases, html: document.documentElement.className, body: document.body.className });
        });
      }),
  );
  console.log('probe:', JSON.stringify(report.probe));
  for (const which of ['sem', 'app']) {
    await page.evaluate(
      ({ which, pageId }) => {
        for (const c of document.querySelectorAll('canvas')) {
          const page = c.id === pageId;
          c.style.visibility = (which === 'app' ? page : !page) ? 'hidden' : '';
        }
      },
      { which, pageId: 'canvas' },
    );
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(shots, `${name}-probe-without-${which}.png`) });
    console.log(`probe still without ${which === 'app' ? "the page's canvas" : 'the other canvases'}: ${name}-probe-without-${which}.png`);
  }
  await page.evaluate(() => {
    for (const c of document.querySelectorAll('canvas')) c.style.visibility = '';
  });
}
const feetAtStart = (await standing())?.feet ?? null;

// A tap on her: nothing moves.
if (phone) {
  // The ring under her feet: the spot is where she stands, so the tap is a tap on her.
  await aimHead(HER.x, HER.z);
  await page.waitForTimeout(800);
  report.tapOnHer = await page.evaluate(`${hooks}.tap()`).catch((e) => String(e));
} else {
  await pointController(HER.x, HER.z + 0.2, true);
}
await page.waitForTimeout(1500);
const afterTapOnHer = await step('tap on her', { walking: await walking() });
report.tapOnHerMoved =
  feetAtStart && afterTapOnHer.feet ? Math.hypot(afterTapOnHer.feet[0] - feetAtStart[0], afterTapOnHer.feet[2] - feetAtStart[2]) : null;
console.log('tap on her moved her by (scene metres):', report.tapOnHerMoved);

// The first spot: 2 m away. She walks there, stops, turns to the person.
if (phone) {
  await aimHead(SPOT_1.x, SPOT_1.z);
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(shots, `${name}-04-ring-spot-1.png`) });
  report.sent1 = await page.evaluate(`${hooks}.tap()`).catch((e) => String(e));
  await page.waitForTimeout(300);
  await watch((HER.x + SPOT_1.x) / 2, (HER.z + SPOT_1.z) / 2);
} else {
  await pointController(SPOT_1.x, SPOT_1.z, false);
  await page.screenshot({ path: join(shots, `${name}-04-ring-spot-1.png`) });
  await pointController(SPOT_1.x, SPOT_1.z, true);
}
const walk1 = await waitWalk();
await page.waitForTimeout(1200);
await step('arrived at spot 1', { walk: walk1 });
await page.screenshot({ path: join(shots, `${name}-05-at-spot-1.png`) });

// The second spot, behind her: she turns round and walks back past where she started.
if (phone) {
  await aimHead(SPOT_2.x, SPOT_2.z);
  await page.waitForTimeout(900);
  report.sent2 = await page.evaluate(`${hooks}.tap()`).catch((e) => String(e));
  await page.waitForTimeout(300);
  await watch((SPOT_1.x + SPOT_2.x) / 2, (SPOT_1.z + SPOT_2.z) / 2);
} else {
  await pointController(SPOT_2.x, SPOT_2.z, true);
}
const walk2 = await waitWalk();
await page.waitForTimeout(1500);
await step('arrived at spot 2', { walk: walk2 });
await page.screenshot({ path: join(shots, `${name}-06-at-spot-2.png`) });

await page.evaluate(`${hooks}.exit()`).catch(() => undefined);
await page.waitForTimeout(1000);
report.afterLeave = await page.evaluate(presentingExpr);
report.logs = [...new Set(logs)].slice(-60);
report.walks = { first: walk1, second: walk2 };
report.ok =
  walk1.started && walk1.ended && walk2.started && walk2.ended && (report.tapOnHerMoved ?? 1) < 0.05;
console.log(`walks: first started=${String(walk1.started)} ended=${String(walk1.ended)}, second started=${String(walk2.started)} ended=${String(walk2.ended)}; ok=${String(report.ok)}`);
await context.close();
await browser.close();

if (clipWanted) {
  const webm = readdirSync(videoDir).find((f) => f.endsWith('.webm'));
  if (webm) {
    const source = join(videoDir, webm);
    const mp4 = join(shots, `${name}.mp4`);
    const font = ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 'C:/Windows/Fonts/arialbd.ttf'].find((f) => existsSync(f));
    // An apostrophe cannot be escaped inside the filter's quotes: the typographic one draws the same.
    const words = `${id}  ${title}`.replace(/'/g, '’').replace(/[\\:%]/g, (c) => `\\${c}`);
    const draw = `drawtext=text='${words}':${font ? `fontfile='${font.replace(/:/g, '\\:')}':` : ''}fontsize=${phone ? 20 : 30}:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=10:x=16:y=16`;
    const r = spawnSync('ffmpeg', ['-y', '-i', source, '-vf', draw, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', '-movflags', '+faststart', mp4], { encoding: 'utf8' });
    if (r.status === 0 && existsSync(mp4)) {
      report.clip = { file: mp4, bytes: statSync(mp4).size };
      console.log(`clip ${mp4} (${(statSync(mp4).size / 1e6).toFixed(1)} MB)`);
      rmSync(videoDir, { recursive: true, force: true });
    } else {
      renameSync(source, join(shots, `${name}.webm`));
      report.clip = { file: join(shots, `${name}.webm`), ffmpeg: (r.stderr ?? '').split('\n').slice(-5).join('\n') };
      console.log('ffmpeg did not write the mp4; the webm is kept:', report.clip.ffmpeg);
    }
  }
}
writeFileSync(join(shots, `${name}.json`), JSON.stringify(report, null, 2));
console.log(`wrote ${join(shots, name)}.json`);
process.exit(report.ok ? 0 : 1);
