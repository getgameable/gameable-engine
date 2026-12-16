/**
 * Her arms while she stands: does any routine of the page raise a hand above the shoulder? Two uses:
 *
 *   node run-stand.mjs <url> <out folder> --clips ual_idle_look_around,ual_dance[,...]
 *     plays each named clip through the page's test hook and samples the hands, shoulders and head at 10 a second
 *     for the clip's run: the highest a hand rose above its shoulder, per clip (scene metres).
 *
 *   node run-stand.mjs <url> <out folder> --seconds 90 [--id XA-1] [--title "..."]
 *     stands on the page for that long with the clip recording, the same samples the whole time, the clips the
 *     page played by name (the body weights above 0.05), and the highest hand; the clip gets the id and title inside.
 *
 * Writes <out>/stand.json and, for the standing run, <out>/stand.mp4. Emulation.
 */
/* global window, performance */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { launch, openAndWait, opt, UA } from './emulate.mjs';

const args = process.argv.slice(2);
const [url, out] = args;
if (!url || !out || url.startsWith('--')) {
  console.error('node run-stand.mjs <url> <out folder> [--clips a,b] [--seconds 90] [--id XA-1] [--title "..."]');
  process.exit(1);
}
const clips = (opt(args, '--clips', '') || '').split(',').map((s) => s.trim()).filter(Boolean);
const seconds = Number(opt(args, '--seconds', '90'));
const id = opt(args, '--id', 'XA-1');
const title = opt(args, '--title', `Vesper stands ${String(seconds)} s on the page: her arms stay down`);
mkdirSync(out, { recursive: true });
const viewport = { width: 540, height: 900 };
const videoDir = join(out, 'video');
rmSync(videoDir, { recursive: true, force: true });
const JOINTS = ['Head', 'LeftShoulder', 'RightShoulder', 'LeftArm', 'RightArm', 'LeftHand', 'RightHand'];
const report = { url, clips, seconds: clips.length > 0 ? null : seconds, samples: [] };

const browser = await launch(args);
const context = await browser.newContext({
  viewport,
  deviceScaleFactor: 2,
  ignoreHTTPSErrors: true,
  userAgent: UA.laptop,
  ...(clips.length === 0 ? { recordVideo: { dir: videoDir, size: viewport } } : {}),
});
const page = await context.newPage();
const logs = [];
page.on('pageerror', (e) => logs.push(`pageerror: ${String(e)}`));
const { ready } = await openAndWait(page, url, 'window.__VISIT__?.readyMs || window.__VISIT__?.error');
report.ready = ready;
await page.waitForTimeout(2000);
report.page = await page.evaluate(() => ({ package: window.__VISIT__?.package ?? null, error: window.__VISIT__?.error ?? null, clips: window.__VISIT__?.motion?.()?.clips ?? null }));

/** One sample: the joints' heights and the clips weighing in now. */
const sample = async (tag) =>
  page.evaluate(
    ({ joints, tag }) => {
      const r = window.__VISIT__;
      const out = { t: Math.round(performance.now()), tag, y: {}, clips: {} };
      for (const j of joints) {
        const s = r.joint?.(j);
        if (s) out.y[j] = Math.round(s.position[1] * 1000) / 1000;
      }
      const w = r.weights?.() ?? {};
      for (const [name, weight] of Object.entries(w)) if (weight > 0.05) out.clips[name] = Math.round(weight * 100) / 100;
      return out;
    },
    { joints: JOINTS, tag },
  );
/** The most a hand rose above its own shoulder in the samples (metres), and when. */
const highest = (samples) => {
  let best = { rise: -9, side: null, t: null, clips: null };
  for (const s of samples) {
    for (const side of ['Left', 'Right']) {
      const hand = s.y[`${side}Hand`];
      const shoulder = s.y[`${side}Shoulder`] ?? s.y[`${side}Arm`];
      if (hand === undefined || shoulder === undefined) continue;
      const rise = hand - shoulder;
      if (rise > best.rise) best = { rise: Math.round(rise * 1000) / 1000, side, t: s.t, clips: s.clips, tag: s.tag };
    }
  }
  return best;
};

if (clips.length > 0) {
  report.byClip = {};
  for (const name of clips) {
    const played = await page.evaluate((n) => window.__VISIT__.playClip?.(n) ?? null, name);
    const samples = [];
    const t0 = Date.now();
    // Up to 8 s, or until the clip has left the weights after a second.
    while (Date.now() - t0 < 8000) {
      await page.waitForTimeout(100);
      const s = await sample(name);
      samples.push(s);
      if (Date.now() - t0 > 1200 && !(name in s.clips)) break;
    }
    const seen = samples.some((s) => name in s.clips);
    report.byClip[name] = { played, seen, seconds: Math.round((Date.now() - t0) / 100) / 10, highest: highest(samples) };
    console.log(name, JSON.stringify(report.byClip[name]));
    await page.waitForTimeout(800);
  }
} else {
  const t0 = Date.now();
  while (Date.now() - t0 < seconds * 1000) {
    await page.waitForTimeout(200);
    report.samples.push(await sample('stand'));
  }
  report.highest = highest(report.samples);
  report.clipsSeen = [...new Set(report.samples.flatMap((s) => Object.keys(s.clips)))];
  console.log('clips seen while standing:', JSON.stringify(report.clipsSeen), 'highest hand above shoulder:', JSON.stringify(report.highest));
}
report.logs = logs.slice(0, 5);
await context.close();
if (clips.length === 0) {
  const webm = readdirSync(videoDir).find((f) => f.endsWith('.webm'));
  if (webm) {
    const source = join(videoDir, webm);
    const mp4 = join(out, 'stand.mp4');
    const font = ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 'C:/Windows/Fonts/arialbd.ttf'].find((f) => existsSync(f));
    const words = `${id}  ${title}`.replace(/'/g, '’').replace(/[\\:%]/g, (c) => `\\${c}`);
    const draw = `drawtext=text='${words}':${font ? `fontfile='${font.replace(/:/g, '\\:')}':` : ''}fontsize=18:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=8:x=14:y=14`;
    const r = spawnSync('ffmpeg', ['-y', '-i', source, '-vf', draw, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-movflags', '+faststart', mp4], { encoding: 'utf8' });
    if (r.status === 0 && existsSync(mp4)) {
      report.clip = { file: mp4, bytes: statSync(mp4).size };
      rmSync(videoDir, { recursive: true, force: true });
    } else renameSync(source, join(out, 'stand.webm'));
  }
}
await browser.close();
writeFileSync(join(out, 'stand.json'), JSON.stringify(report, null, 2));
console.log('wrote', join(out, 'stand.json'));
