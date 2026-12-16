/**
 * Prove talking on the Visit page (a published character) keeps working in a headset view and in the phone's camera
 * view (emulation): the page opens, the visitor starts talking (the microphone is the browser's fake device), enters
 * the view, sends a typed line, and the character's spoken reply arrives with the face moving (the strongest face
 * weight the voice sent, read from the page) while the view is on. With `--panel-first` the talk is started from
 * inside the headset, on the floating panel.
 *
 *   node run-talk.mjs <url> <name> <vr|ar|flat> [--panel-first] [--out <folder>] [--line "<what to say>"]
 */
/* global window, document, performance */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { installEmulator, launch, openAndWait, opt, pressPanel, shotsFolder, UA } from './emulate.mjs';

const args = process.argv.slice(2);
const [url, name, mode = 'vr'] = args;
if (!url || !name || url.startsWith('--')) {
  console.error('node run-talk.mjs <url> <name> <vr|ar|flat> [--panel-first] [--out <folder>]');
  process.exit(1);
}
const shots = shotsFolder(args);
const panelFirst = args.includes('--panel-first');
const line = opt(args, '--line', 'Hello! In one short sentence, tell me who you are.');
const hooks = 'window.__AOS_XR__';
// `--clip <id>` records the whole run as a clip, <name>.mp4, the id and `--title` written inside the picture (ffmpeg).
const clipId = opt(args, '--clip', '');
const clipTitle = opt(args, '--title', 'Vesper talks');
const viewport = mode === 'ar' ? { width: 412, height: 915 } : { width: 1600, height: 800 };
const videoDir = join(shots, `${name}-video`);
if (clipId) rmSync(videoDir, { recursive: true, force: true });

const browser = await launch([...args, '--mic']);
const context = await browser.newContext({
  viewport,
  deviceScaleFactor: 1,
  isMobile: mode === 'ar',
  hasTouch: mode === 'ar',
  ignoreHTTPSErrors: true,
  userAgent: mode === 'ar' ? UA.phone : UA.quest2,
  permissions: ['microphone'],
  ...(clipId ? { recordVideo: { dir: videoDir, size: viewport } } : {}),
});
const page = await context.newPage();
const pageMadeAt = Date.now();
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${String(e)}`));
// The reply's words and sound as the page receives them (the relay's socket, teed): the transcript, and the sound
// laid into the clip at the moment it played (the page's clock against the recording's start).
await page.addInitScript(() => {
  const Original = window.WebSocket;
  window.__talk = { audio: [], text: [], sockets: [], kinds: {} };
  const seen = new WeakSet();
  const tee = (event) => {
    try {
      const m = JSON.parse(typeof event.data === 'string' ? event.data : '');
      window.__talk.kinds[m.type] = (window.__talk.kinds[m.type] ?? 0) + 1;
      const data = m.data ?? {};
      if ((m.type === 'AudioAnimation' || m.type === 'AudioOut') && typeof data.audio === 'string')
        window.__talk.audio.push({ t: performance.now(), audio: data.audio, encoding: data.encoding ?? null });
      if (m.type === 'TextOut')
        window.__talk.text.push({ t: performance.now(), text: data.text ?? m.message ?? null });
    } catch {
      window.__talk.kinds['(not JSON)'] = (window.__talk.kinds['(not JSON)'] ?? 0) + 1;
    }
  };
  const watch = (socket) => {
    if (seen.has(socket)) return;
    seen.add(socket);
    window.__talk.sockets.push(String(socket.url ?? ''));
    socket.addEventListener('message', tee);
  };
  // Every socket, however it is made: the constructor, and the page module's `onmessage =` on any instance.
  window.WebSocket = class extends Original {
    constructor(...args) {
      super(...args);
      watch(this);
    }
  };
  const described = Object.getOwnPropertyDescriptor(Original.prototype, 'onmessage');
  if (described?.set) {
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
  }
});
if (mode !== 'flat') await installEmulator(page, mode === 'ar' ? 'phone' : 'quest2');
// A phone's published page: the room view's lighter path is entered after a press that reloads; the emulator starts
// after that press (the entry remembered before the page loads).
if (mode === 'ar')
  await page.addInitScript(() => {
    try {
      window.sessionStorage.setItem('gameable-xr-entry', 'ar');
    } catch {
      // no storage
    }
  });

await openAndWait(page, url, 'window.__VISIT__?.readyMs || window.__VISIT__?.error');
const report = { url, mode, emulation: true };
/** The line under the talk button (the page's hook). */
const text = () => page.evaluate(() => window.__VISIT__?.talk?.state() ?? null);
if (!panelFirst) await page.evaluate(() => window.__VISIT__.talk.press());
for (let i = 0; i < 40 && !panelFirst; i++) {
  await page.waitForTimeout(500);
  const status = await text();
  if (status && !/Connecting|Tap to talk/i.test(status)) break;
}
report.talkStatus = await text();
report.talkError = await page.evaluate(() => {
  const e = document.querySelector('.page-fail');
  return e && !e.hidden ? e.textContent : null;
});
console.log('talk:', report.talkStatus, report.talkError ?? '');
report.entered =
  mode === 'flat'
    ? 'not entered (flat page)'
    : await page
        .evaluate(async (m) => {
          await window.__AOS_XR__.enter(m);
          return true;
        }, mode)
        .catch((e) => String(e));
await page.waitForTimeout(2000);
if (mode === 'ar') report.placed = await page.evaluate(`${hooks}.place()`);
if (panelFirst && mode === 'vr') {
  report.panelButtons = (await page.evaluate(`${hooks}.panel()`)).map((b) => b.label);
  await pressPanel(page, hooks, /^Talk$/i, { aimOnly: true });
  await page.screenshot({ path: join(shots, `${name}-panel-aim.png`) });
  report.startedFromPanel = await pressPanel(page, hooks, /^Talk$/i);
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(500);
    const status = await text();
    if (status && /Listening|Tap to stop/i.test(status)) break;
  }
  report.talkStatusAfterPanel = await text();
  console.log('started talking from the panel:', report.talkStatusAfterPanel);
}
// A typed line through the page's hook; the reply, the face and the body watched.
const watchFor = Number(opt(args, '--watch', '60')) * 1000;
const measure = () => page.evaluate(() => window.__VISIT__?.talk?.measure?.() ?? null).catch(() => null);
await page.evaluate((line) => window.__VISIT__.talk.ask(line), line);
let peak = 0;
let reply = null;
const sent = Date.now();
const body = [];
let spoke = false;
let quietSince = null;
while (Date.now() - sent < watchFor) {
  await page.waitForTimeout(250);
  const where = await page.evaluate('window.__VISIT__.where()');
  peak = Math.max(peak, where.face);
  report.talkStatusNow = await text();
  reply = await page.evaluate(() => window.__VISIT__.talk.lines().slice(-1)[0] ?? null);
  // The body's part (the page's `talk.measure()`): the life's state, the talking gesture of the moment, the reply's
  // own clips; the watch goes on until she spoke, is quiet again and nothing of hers plays or waits (2 s so), or
  // `--watch` seconds at the most.
  const m = await measure();
  if (m) {
    body.push({ t: Math.round((Date.now() - sent) / 10) / 100, state: m.state, level: Math.round(m.level * 100) / 100, gesture: Math.round(m.gesture * 100) / 100, clip: m.gestureClip, playing: m.actions.current, holding: m.actions.holding, pending: m.actions.pending });
    if (m.state === 'speaking') spoke = true;
    const settled = spoke && m.state !== 'speaking' && m.actions.current === null && m.actions.holding === 0 && m.actions.pending === 0;
    if (settled && quietSince === null) quietSince = Date.now();
    if (!settled) quietSince = null;
    if (quietSince !== null && Date.now() - quietSince > 2000) break;
  } else if (peak > 0.05 && reply && !reply.includes('Hello! In one short')) break;
}
report.facePeakDuringReply = peak;
report.lastHistoryLine = reply;
const lastMeasure = await measure();
if (lastMeasure) {
  const speakingSamples = body.filter((b) => b.state === 'speaking');
  const gesturing = speakingSamples.filter((b) => b.gesture > 0.05);
  report.body = {
    serverActs: lastMeasure.serverActs,
    clipsLoaded: lastMeasure.clipsLoaded,
    states: [...new Set(body.map((b) => b.state))],
    speakingSeconds: speakingSamples.length * 0.25,
    talkingGestures: {
      secondsOn: gesturing.length * 0.25,
      shareOfSpeech: speakingSamples.length ? Math.round((gesturing.length / speakingSamples.length) * 100) / 100 : 0,
      peak: Math.max(0, ...body.map((b) => b.gesture)),
      clips: [...new Set(gesturing.map((b) => b.clip).filter(Boolean))],
    },
    replyClips: { played: lastMeasure.actions.played, trace: lastMeasure.trace },
    samples: body,
  };
  console.log('body:', JSON.stringify({ ...report.body, samples: undefined }));
}
// The whole exchange as the page's chat shows it (the typed line and her reply), for the record.
report.history = await page.evaluate(() => window.__VISIT__.talk.lines());
report.presenting = await page.evaluate(`${hooks}.presenting()`);
console.log('reply:', JSON.stringify(reply), 'face peak:', peak.toFixed(3), JSON.stringify(report.presenting));
await page.screenshot({ path: join(shots, `${name}-talking.png`) });
// The reply as received, read BEFORE the view is left (leaving reloads the page and empties the tee).
const talk = await page.evaluate(() => ({ ...window.__talk, timeOrigin: performance.timeOrigin })).catch(() => null);
if (mode !== 'flat') await page.evaluate(`${hooks}.exit()`);
await page.waitForTimeout(1200);
await page.screenshot({ path: join(shots, `${name}-after.png`) });
report.logs = [...new Set(logs)].slice(-30);
// The reply's words in order, and the sound (PCM16, 16 kHz, mono, as the relay normalises it) as a wav beside the
// report, with the moment it began on the page's clock.
let soundAt = null;
if (talk) report.socketsSeen = { sockets: talk.sockets, kinds: talk.kinds, textLines: talk.text.length, audioPieces: talk.audio.length };
if (talk && talk.audio.length > 0) {
  const chunks = talk.audio.map((a) => ({ t: a.t, pcm: Buffer.from(a.audio, 'base64') }));
  // Laid end to end from the first chunk, silence where the page waited between sentences.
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
  writeFileSync(join(shots, `${name}-reply.wav`), Buffer.concat([header, pcm]));
  soundAt = (talk.timeOrigin + chunks[0].t - pageMadeAt) / 1000;
  report.reply = {
    text: talk.text.map((x) => x.text),
    chunks: chunks.length,
    seconds: pcm.length / 32000,
    wav: join(shots, `${name}-reply.wav`),
    soundAtSecondsIntoClip: soundAt,
    encoding: talk.audio[0].encoding,
  };
  console.log('reply as received:', JSON.stringify(report.reply.text), `${report.reply.seconds.toFixed(1)} s of sound in ${chunks.length} pieces`);
}
await context.close();
await browser.close();
if (clipId) {
  const webm = readdirSync(videoDir).find((f) => f.endsWith('.webm'));
  if (webm) {
    const source = join(videoDir, webm);
    const mp4 = join(shots, `${name}.mp4`);
    const font = ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 'C:/Windows/Fonts/arialbd.ttf'].find((f) => existsSync(f));
    const words = `${clipId}  ${clipTitle}`.replace(/[\\:'%]/g, (c) => `\\${c}`);
    const draw = `drawtext=text='${words}':${font ? `fontfile='${font.replace(/:/g, '\\:')}':` : ''}fontsize=${mode === 'ar' ? 20 : 30}:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=10:x=16:y=16`;
    // The reply's sound laid in at the moment it played (within about a second: the page's clock against the
    // recording's start).
    const sound =
      soundAt !== null && existsSync(join(shots, `${name}-reply.wav`))
        ? ['-itsoffset', String(Math.max(0, soundAt).toFixed(3)), '-i', join(shots, `${name}-reply.wav`), '-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', '96k']
        : [];
    const r = spawnSync('ffmpeg', ['-y', '-i', source, ...sound, '-vf', draw, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', '-movflags', '+faststart', mp4], { encoding: 'utf8' });
    if (r.status === 0 && existsSync(mp4)) {
      report.clip = { file: mp4, bytes: statSync(mp4).size };
      console.log(`clip ${mp4} (${(statSync(mp4).size / 1e6).toFixed(1)} MB)`);
      rmSync(videoDir, { recursive: true, force: true });
    } else {
      renameSync(source, join(shots, `${name}.webm`));
      report.clip = { file: join(shots, `${name}.webm`), ffmpeg: (r.stderr ?? '').split('\n').slice(-5).join('\n') };
    }
  }
}
writeFileSync(join(shots, `${name}.json`), JSON.stringify(report, null, 2));
console.log(`wrote ${join(shots, name)}-*.png`);
