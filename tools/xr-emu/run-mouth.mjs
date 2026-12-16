/**
 * The mouth on the published page, for a quality call: the page at its portrait view (head and shoulders, front), one
 * line asked as typed (the conversation opens without the microphone), the reply recorded as a clip with its sound
 * laid in at the moment it played, and the reply's own record (the sentences, when the sound began). The same
 * recorder runs for two relay entries (the head model's face frames, or none: the 52 standard weights), and
 * `compose_xf.py` puts the two side by side.
 *
 *   node run-mouth.mjs <url> <out folder> --line "<what to ask>" [--seconds 14]
 *
 * Writes <out>/mouth.mp4 (silent video + the reply's sound), reply.wav, mouth.json. Emulation.
 */
/* global window, performance */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { launch, openAndWait, opt, UA } from './emulate.mjs';

const args = process.argv.slice(2);
const [url, out] = args;
if (!url || !out || url.startsWith('--')) {
  console.error('node run-mouth.mjs <url> <out folder> --line "..." [--seconds 14]');
  process.exit(1);
}
const line = opt(args, '--line', 'Bob bought a big blue bottle; we will wait for you by the window.');
const seconds = Number(opt(args, '--seconds', '14'));
mkdirSync(out, { recursive: true });
const viewport = { width: 640, height: 800 };
const videoDir = join(out, 'video');
rmSync(videoDir, { recursive: true, force: true });
const report = { url, line };

const browser = await launch(args);
const context = await browser.newContext({ viewport, deviceScaleFactor: 2, ignoreHTTPSErrors: true, userAgent: UA.laptop, recordVideo: { dir: videoDir, size: viewport } });
const page = await context.newPage();
const pageMadeAt = Date.now();
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${String(e)}`));
// The reply's sound teed off the page's socket (the relay's PCM16 16 kHz), with the page's clock.
await page.addInitScript(() => {
  const Original = window.WebSocket;
  window.__talk = { audio: [], text: [] };
  const seenSockets = new WeakSet();
  const tee = (event) => {
    try {
      const m = JSON.parse(typeof event.data === 'string' ? event.data : '');
      const data = m.data ?? {};
      if ((m.type === 'AudioAnimation' || m.type === 'AudioOut') && typeof data.audio === 'string')
        window.__talk.audio.push({
          t: performance.now(),
          audio: data.audio,
          frames: Array.isArray(data.frames) ? data.frames.length : (data.blendshapes?.length ?? null),
          // The face's shape: how many values a frame carries (383: the head model's own frames; 52: the standard weights).
          width: Array.isArray(data.frames) && Array.isArray(data.frames[0]) ? data.frames[0].length : Array.isArray(data.blendshapes?.[0]) ? data.blendshapes[0].length : null,
          keys: Object.keys(data).filter((k) => k !== 'audio').slice(0, 10),
        });
      if (m.type === 'TextOut') window.__talk.text.push({ t: performance.now(), text: data.text ?? null });
    } catch {
      // not JSON
    }
  };
  const watch = (socket) => {
    if (seenSockets.has(socket)) return;
    seenSockets.add(socket);
    socket.addEventListener('message', tee);
  };
  window.WebSocket = class extends Original {
    constructor(...a) {
      super(...a);
      watch(this);
    }
  };
  const described = Object.getOwnPropertyDescriptor(Original.prototype, 'onmessage');
  if (described?.set)
    Object.defineProperty(Original.prototype, 'onmessage', {
      configurable: true,
      get() {
        return described.get.call(this);
      },
      set(handler) {
        watch(this);
        described.set.call(this, handler);
      },
    });
});
const { ready } = await openAndWait(page, url, 'window.__VISIT__?.readyMs || window.__VISIT__?.error');
report.ready = ready;
await page.waitForTimeout(2500);
report.page = await page.evaluate(() => ({ package: window.__VISIT__?.package ?? null, error: window.__VISIT__?.error ?? null, voiceLoaded: window.__VISIT__?.voiceLoaded?.() ?? null }));
// The line, typed (the conversation opens for it; no microphone).
await page.evaluate((l) => window.__VISIT__.talk.ask(l), line);
const askedAt = Date.now();
let peak = 0;
let spoke = false;
while (Date.now() - askedAt < seconds * 1000 + 15000) {
  await page.waitForTimeout(200);
  const where = await page.evaluate('window.__VISIT__.where()');
  peak = Math.max(peak, where.face);
  const count = await page.evaluate('window.__talk.audio.length');
  if (count > 0) spoke = true;
  if (spoke && Date.now() - askedAt > seconds * 1000) break;
}
report.facePeak = peak;
const talk = await page.evaluate(() => ({ ...window.__talk, timeOrigin: performance.timeOrigin })).catch(() => null);
report.history = await page.evaluate(() => window.__VISIT__.talk.lines());
report.logs = [...new Set(logs)].filter((l) => /error/i.test(l)).slice(-10);
await context.close();
let soundAt = null;
if (talk && talk.audio.length > 0) {
  const chunks = talk.audio.map((a) => ({ t: a.t, pcm: Buffer.from(a.audio, 'base64'), frames: a.frames }));
  const parts = [];
  let cursorMs = chunks[0].t;
  for (const c of chunks) {
    const gap = Math.round(((c.t - cursorMs) / 1000) * 16000) * 2;
    if (gap > 0) parts.push(Buffer.alloc(gap));
    parts.push(c.pcm);
    cursorMs = Math.max(c.t, cursorMs) + (c.pcm.length / 32000) * 1000;
  }
  const pcm = Buffer.concat(parts);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16000, 24);
  header.writeUInt32LE(32000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  writeFileSync(join(out, 'reply.wav'), Buffer.concat([header, pcm]));
  soundAt = (talk.timeOrigin + chunks[0].t - pageMadeAt) / 1000;
  report.reply = { text: talk.text.map((x) => x.text), seconds: pcm.length / 32000, soundAtSecondsIntoClip: soundAt, pieces: talk.audio.map((c) => ({ seconds: Buffer.from(c.audio, 'base64').length / 32000, frames: c.frames, width: c.width, keys: c.keys })) };
}
const webm = readdirSync(videoDir).find((f) => f.endsWith('.webm'));
if (webm) {
  const source = join(videoDir, webm);
  const mp4 = join(out, 'mouth.mp4');
  const sound = soundAt !== null ? ['-itsoffset', String(Math.max(0, soundAt).toFixed(3)), '-i', join(out, 'reply.wav'), '-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', '96k'] : [];
  const r = spawnSync('ffmpeg', ['-y', '-i', source, ...sound, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', mp4], { encoding: 'utf8' });
  if (r.status === 0 && existsSync(mp4)) {
    report.clip = { file: mp4, bytes: statSync(mp4).size };
    rmSync(videoDir, { recursive: true, force: true });
  } else renameSync(source, join(out, 'mouth.webm'));
}
await browser.close();
writeFileSync(join(out, 'mouth.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ready, page: report.page, facePeak: peak, reply: report.reply ? { text: report.reply.text, seconds: report.reply.seconds, soundAt: report.reply.soundAtSecondsIntoClip, pieces: report.reply.pieces } : null, history: report.history }));
