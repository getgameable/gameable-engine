/**
 * The built page (its one look, "Nothing but her"), as a designer's proof: stills of the page and of the room view
 * at a phone's size (412 x 915 css px at 3x, a Pixel) with every control showing: the page at rest; the mic
 * button pressed once and listening (the browser's fake microphone, `--mic`); the button's other looks held for a
 * picture (starting, hearing, refused: the page's test hook, the same stylesheet rules the live states use); the
 * keyboard button pressed and a line typed into the bare input; and a clip of the room view: the "Ready" state after
 * the reloading press, she is placed (the contact shadow under her feet on the room's floor, the grey floor marker),
 * a tap on the floor walks her (the mint halo at the spot, pulsing, gone at arrival), the mic button is tapped, a
 * line is asked, her answer appears as subtitles (the reply's sound laid into the clip).
 *
 *   node run-look.mjs <url> <out folder> [--line "<what to ask>"] [--no-room] [--mic]
 *
 * Writes <out>/page.png, listening.png, look-starting.png, look-hearing.png, look-refused.png, typing.png, ready.png,
 * room.png, room-halo.png, room-walk.png, room-talk.png, look.mp4 and look.json. Emulation, not a phone.
 */
/* global window, document, performance, getComputedStyle */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { installEmulator, launch, openAndWait, opt, UA } from './emulate.mjs';

const args = process.argv.slice(2);
const [url, out] = args;
if (!url || !out || url.startsWith('--')) {
  console.error('node run-look.mjs <url> <out folder> [--line "..."] [--no-room]');
  process.exit(1);
}
const line = opt(args, '--line', 'Who are you?');
const withRoom = !args.includes('--no-room');
mkdirSync(out, { recursive: true });
const viewport = { width: 412, height: 915 };
const videoDir = join(out, 'video');
rmSync(videoDir, { recursive: true, force: true });
const report = { url, line, steps: [] };

/** The emulated phone put at `from` (real metres) and aimed at `to`. */
const phoneAt = (page, from, to) =>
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
/** A tap on the round mic button (down and up within the tap time). */
const tapTalk = async (page) => {
  const box = await page.locator('.page-mic').boundingBox();
  if (!box) return false;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(120);
  await page.mouse.up();
  return true;
};
/** What the look shows now: the subtitles, the chip, the button states, the module's buttons. */
const seen = (page) =>
  page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const vis = (el) => !!el && !el.hidden && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden';
    return {
      subtitles: vis(q('.page-sub')) ? q('.page-sub').textContent?.trim() : null,
      chip: vis(q('.page-chip')) ? q('.page-chip').textContent : null,
      look: q('.page-mic')?.dataset.look ?? null,
      micWords: q('.page-mic')?.getAttribute('aria-label') ?? null,
      micPressed: q('.page-mic')?.getAttribute('aria-pressed') ?? null,
      talkDisabled: q('.page-mic')?.disabled ?? null,
      fail: vis(q('.page-fail')) ? q('.page-fail').textContent : null,
      typing: vis(q('.page-type-text')) ? q('.page-type-text').value : null,
      listening: window.__VISIT__?.talk?.listening() ?? null,
      xrButtons: [...document.querySelectorAll('.page-room button')].map((b) => `${b.dataset.page ?? '?'}:${b.textContent?.trim()}:${vis(b) ? 'shown' : 'hidden'}`),
      classic: ['.who', '.conversation', '#allow-microphone', '.gameable-xr-notice'].map((s) => `${s}:${vis(q(s)) ? 'SHOWN' : 'hidden'}`),
      badge: vis(q('.aos-badge')) ? q('.aos-badge').textContent?.trim() : null,
      html: document.documentElement.className,
    };
  });

const browser = await launch(args);

// 1. The page, as a share link opens it on a phone.
{
  const context = await browser.newContext({ viewport, deviceScaleFactor: 3, isMobile: true, hasTouch: true, ignoreHTTPSErrors: true, userAgent: UA.phone, permissions: ['microphone'] });
  const page = await context.newPage();
  const pageLogs = [];
  page.on('console', (m) => pageLogs.push(`${m.type()}: ${m.text()}`));
  page.on('pageerror', (e) => pageLogs.push(`pageerror: ${String(e)}`));
  page.on('response', (r) => {
    if (r.status() >= 400) pageLogs.push(`http ${String(r.status())}: ${r.url()}`);
  });
  // The emulated runtime, so the page offers the room button as a phone with a room view would.
  await installEmulator(page, 'phone');
  await openAndWait(page, url, 'window.__VISIT__?.readyMs || window.__VISIT__?.error');
  await page.waitForTimeout(3500);
  report.page = await seen(page);
  console.log('page:', JSON.stringify(report.page));
  await page.screenshot({ path: join(out, 'page.png') });
  // One press of the mic button: the conversation opens and the microphone with it; the button turns mint.
  report.pressed = await tapTalk(page);
  const pressedAt = Date.now();
  while (Date.now() - pressedAt < 25000) {
    await page.waitForTimeout(200);
    const s = await seen(page);
    if (s.look === 'on' || s.look === 'hearing' || s.look === 'refused' || s.look === 'failed') break;
  }
  report.listening = await seen(page);
  report.listeningAfterMs = Date.now() - pressedAt;
  report.micStates = await page.evaluate(() => window.__VISIT__.talk.micStates());
  console.log('microphone states:', JSON.stringify(report.micStates));
  console.log('after the press:', JSON.stringify(report.listening), `${String(report.listeningAfterMs)} ms`);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(out, 'listening.png') });
  // The button's other looks, held for a picture (the test hook; the live states use the same rules).
  for (const look of ['starting', 'hearing', 'refused']) {
    await page.evaluate((l) => window.__VISIT__.talk.forceLook(l), look);
    await page.waitForTimeout(450);
    report[`look-${look}`] = await seen(page);
    await page.screenshot({ path: join(out, `look-${look}.png`) });
  }
  await page.evaluate(() => window.__VISIT__.talk.forceLook(null));
  // The keyboard button: the bare input takes the focus where her words appear; a line typed into it.
  const typeBox = await page.locator('.page-type').boundingBox();
  if (typeBox) await page.mouse.click(typeBox.x + typeBox.width / 2, typeBox.y + typeBox.height / 2);
  await page.waitForTimeout(400);
  await page.keyboard.type('What do you do out there?', { delay: 20 });
  await page.waitForTimeout(500);
  report.typing = await seen(page);
  console.log('typing:', JSON.stringify(report.typing));
  await page.screenshot({ path: join(out, 'typing.png') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  report.typingClosed = await seen(page);
  // The next press stops the conversation.
  await tapTalk(page);
  await page.waitForTimeout(1500);
  report.stopped = await seen(page);
  console.log('after the second press:', JSON.stringify(report.stopped));
  report.pageLogs = [...new Set(pageLogs)].filter((l) => /error|refused|mic|http 4|http 5/i.test(l)).slice(-16);
  await context.close();
}

if (withRoom) {
  // 2. The room view: the lighter path (the press that reloads is remembered before the page loads), placed, a walk,
  // the talk, with the clip recording and the reply's sound teed off the page's socket.
  const context = await browser.newContext({ viewport, deviceScaleFactor: 3, isMobile: true, hasTouch: true, ignoreHTTPSErrors: true, userAgent: UA.phone, permissions: ['microphone'], recordVideo: { dir: videoDir, size: viewport } });
  const page = await context.newPage();
  const pageMadeAt = Date.now();
  const logs = [];
  page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`pageerror: ${String(e)}`));
  await page.addInitScript(() => {
    const Original = window.WebSocket;
    window.__talk = { audio: [], text: [] };
    const seenSockets = new WeakSet();
    const tee = (event) => {
      try {
        const m = JSON.parse(typeof event.data === 'string' ? event.data : '');
        const data = m.data ?? {};
        if ((m.type === 'AudioAnimation' || m.type === 'AudioOut') && typeof data.audio === 'string')
          window.__talk.audio.push({ t: performance.now(), audio: data.audio });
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
  await installEmulator(page, 'phone');
  await page.addInitScript(() => {
    try {
      window.sessionStorage.setItem('gameable-xr-entry', 'ar');
    } catch {
      // no storage
    }
  });
  await openAndWait(page, url, 'window.__VISIT__?.readyMs || window.__VISIT__?.error');
  await page.waitForTimeout(1500);
  report.readyPulse = await seen(page);
  console.log('ready pulse:', JSON.stringify(report.readyPulse.xrButtons), report.readyPulse.html);
  await page.screenshot({ path: join(out, 'ready.png') });
  await page.evaluate('window.__AOS_XR__.enter("ar")');
  await page.waitForTimeout(2500);
  // The emulated controllers' lasers are the emulation's, not a phone's: off the picture (the rings stay).
  await page.evaluate('window.__AOS_XR__.hideLasers?.()');
  await phoneAt(page, null, [0, 0, -1.8]);
  await page.waitForTimeout(1200);
  report.placed = await page.evaluate('window.__AOS_XR__.tap()');
  await page.waitForTimeout(600);
  await phoneAt(page, [0.5, 1.35, 0.2], [0, 0.95, -1.8]);
  await page.waitForTimeout(1500);
  report.room = await seen(page);
  console.log('room:', JSON.stringify(report.room));
  await page.screenshot({ path: join(out, 'room.png') });
  // A tap on the floor 1.6 m to her side: she walks there (the chip goes).
  await phoneAt(page, [0.5, 1.35, 0.2], [1.6, 0, -1.9]);
  await page.waitForTimeout(900);
  report.sent = await page.evaluate('window.__AOS_XR__.tap()');
  await page.waitForTimeout(400);
  await phoneAt(page, [0.5, 1.35, 0.2], [0.9, 0.95, -1.85]);
  // Mid-walk: the halo at the spot while she walks.
  await page.waitForTimeout(1400);
  report.haloMidWalk = await page.evaluate('window.__AOS_XR__.halo?.() ?? null');
  await page.screenshot({ path: join(out, 'room-halo.png') });
  const t0 = Date.now();
  while (Date.now() - t0 < 12000) {
    await page.waitForTimeout(300);
    const w = await page.evaluate('window.__AOS_XR__.walking()');
    if (w === false && Date.now() - t0 > 2500) break;
  }
  await page.waitForTimeout(900);
  report.haloAtArrival = await page.evaluate('window.__AOS_XR__.halo?.() ?? null');
  report.roomAfterWalk = await seen(page);
  await page.screenshot({ path: join(out, 'room-walk.png') });
  // The talk: a tap on the mint button starts the conversation (the microphone opens once it is ready; the emulated
  // browser's microphone is silence); the line goes in as typed through the page's hook; her answer comes back as
  // subtitles.
  report.tapped = await tapTalk(page);
  for (let i = 0; i < 40; i += 1) {
    await page.waitForTimeout(500);
    const ok = await page.evaluate(() => ['on', 'hearing', 'refused', 'failed'].includes(window.__VISIT__.talk.state()));
    if (ok) break;
  }
  report.listening = await page.evaluate(() => ({ state: window.__VISIT__.talk.state(), listening: window.__VISIT__.talk.listening() }));
  await page.evaluate((l) => window.__VISIT__.talk.ask(l), line);
  let said = null;
  const sent = Date.now();
  while (Date.now() - sent < 40000) {
    await page.waitForTimeout(400);
    const s = await seen(page);
    if (s.subtitles && s.subtitles.length > 8) {
      said = s.subtitles;
      await page.waitForTimeout(1800);
      break;
    }
  }
  report.roomTalk = await seen(page);
  report.subtitlesSeen = said;
  console.log('talk:', JSON.stringify(report.roomTalk));
  await page.screenshot({ path: join(out, 'room-talk.png') });
  await page.waitForTimeout(3000);
  const talk = await page.evaluate(() => ({ ...window.__talk, timeOrigin: performance.timeOrigin })).catch(() => null);
  report.history = await page.evaluate(() => window.__VISIT__.talk.lines());
  report.logs = [...new Set(logs)].filter((l) => /error/i.test(l)).slice(-10);
  // The way out: the right button, now Exit, pressed as a finger would; the ordinary page comes back (a reload).
  const exitBox = await page.locator('.page-room button[data-page="leave"]').boundingBox().catch(() => null);
  report.exitButton = exitBox ? { x: Math.round(exitBox.x + exitBox.width / 2), y: Math.round(exitBox.y + exitBox.height / 2), w: exitBox.width, h: exitBox.height } : null;
  if (exitBox) {
    await page.mouse.click(exitBox.x + exitBox.width / 2, exitBox.y + exitBox.height / 2);
    await page.waitForTimeout(1500);
    await page.waitForFunction('window.__VISIT__?.readyMs || window.__VISIT__?.error', null, { timeout: 60000 }).catch(() => null);
    await page.waitForTimeout(3000);
    report.afterExit = await seen(page);
    console.log('after the exit press:', JSON.stringify(report.afterExit));
    await page.screenshot({ path: join(out, 'after-exit.png') });
  }
  await context.close();
  let soundAt = null;
  if (talk && talk.audio.length > 0) {
    const chunks = talk.audio.map((a) => ({ t: a.t, pcm: Buffer.from(a.audio, 'base64') }));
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
    report.reply = { text: talk.text.map((x) => x.text), seconds: pcm.length / 32000, soundAtSecondsIntoClip: soundAt };
  }
  const webm = readdirSync(videoDir).find((f) => f.endsWith('.webm'));
  if (webm) {
    const source = join(videoDir, webm);
    const mp4 = join(out, 'look.mp4');
    const font = ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 'C:/Windows/Fonts/arialbd.ttf'].find((f) => existsSync(f));
    const words = 'XU-A3  Vesper in your room, the look built (placed, a walk, her answer as subtitles)'.replace(/[\\:%]/g, (c) => `\\${c}`);
    const draw = `drawtext=text='${words}':${font ? `fontfile='${font.replace(/:/g, '\\:')}':` : ''}fontsize=18:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=8:x=14:y=14`;
    const sound = soundAt !== null ? ['-itsoffset', String(Math.max(0, soundAt).toFixed(3)), '-i', join(out, 'reply.wav'), '-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', '96k'] : [];
    const r = spawnSync('ffmpeg', ['-y', '-i', source, ...sound, '-vf', draw, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', '-movflags', '+faststart', mp4], { encoding: 'utf8' });
    if (r.status === 0 && existsSync(mp4)) {
      report.clip = { file: mp4, bytes: statSync(mp4).size };
      rmSync(videoDir, { recursive: true, force: true });
    } else renameSync(source, join(out, 'look.webm'));
  }
}
await browser.close();
writeFileSync(join(out, 'look.json'), JSON.stringify(report, null, 2));
console.log('wrote', join(out, 'look.json'));
