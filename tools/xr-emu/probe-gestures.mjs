/**
 * Probe: open Vesper's brain the way the studio's chat does (features=gesture_gen,gesture_gen_async, a2f=isaac-gnm,
 * mode=blendshapes, transmission=json) and record the hello's `features` and the shapes of every message of one
 * exchange (type, sentenceNum, animations' Name / pending / id / tracks' bones and frames; never the audio, never
 * the key). The key is read from disk into this process only.
 *
 *   CONVORCHER_URL=https://... node probe-gestures.mjs <out folder> [brain name] [line]
 */
/* global setTimeout, clearTimeout */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WebSocket } from 'ws';

const [out, brain = 'Vesper', line = 'Please jump up and down, then wave at me, and tell me who you are in one sentence.'] = process.argv.slice(2);
if (!out) {
  console.error('node probe-gestures.mjs <out folder> [brain] [line]');
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const KEYS = 'D:/GitHub/GNM/companion/';
let key;
try {
  key = readFileSync(KEYS + 'convorcherkey.txt', 'utf8').trim();
} catch {
  key = readFileSync(KEYS + 'aoskey.txt', 'utf8').trim();
}
const base = process.env.CONVORCHER_URL;
if (!base) {
  console.error('Set CONVORCHER_URL to the conversation service.');
  process.exit(1);
}
const url = new URL('/ws', base);
url.protocol = 'wss:';
url.searchParams.set('api_key', key);
url.searchParams.set('character', brain);
url.searchParams.set('mode', 'blendshapes');
url.searchParams.set('transmission', 'json');
url.searchParams.set('features', 'gesture_gen,gesture_gen_async');
url.searchParams.set('a2f', 'isaac-gnm');
url.searchParams.set('fast_sentences', '0');

const record = { brain, line, hello: null, messages: [], tracksSamples: [] };
const ws = new WebSocket(url.href, { maxPayload: 8_000_000 });
let timer = setTimeout(() => finish('timeout 90 s'), 90_000);
let sentenceCount = -1;
let audioSeen = 0;
function shape(msg) {
  const d = msg.data ?? {};
  const o = { type: msg.type, t: Date.now() };
  if (typeof d.sentenceNum === 'number') o.sentenceNum = d.sentenceNum;
  if (typeof d.id !== 'undefined') o.id = d.id;
  if (typeof d.text === 'string') o.text = d.text.slice(0, 160);
  if (typeof d.isLast !== 'undefined') o.isLast = d.isLast;
  if (typeof d.status !== 'undefined') o.status = d.status;
  if (typeof d.Name !== 'undefined') o.Name = d.Name;
  if (typeof d.ActionText !== 'undefined') o.ActionText = d.ActionText;
  if (typeof d.motion_class !== 'undefined') o.motion_class = d.motion_class;
  if (d.tracks && typeof d.tracks === 'object') o.tracks = trackShape(d.tracks);
  if (Array.isArray(d.animations)) o.animations = d.animations.map((a) => ({
    Name: a.Name ?? a.name, ActionText: a.ActionText, pending: a.pending, id: a.id, motion_class: a.motion_class,
    tracks: a.tracks ? trackShape(a.tracks) : undefined,
  }));
  if (typeof d.audio === 'string') o.audioChars = d.audio.length;
  if (Array.isArray(d.frames)) o.frames = d.frames.length;
  if (typeof d.sentenceCount !== 'undefined') o.sentenceCount = d.sentenceCount;
  if (msg.type === 'Error') o.message = String(msg.message ?? d.message ?? '').slice(0, 200);
  return o;
}
function trackShape(t) {
  const bones = t.bones && typeof t.bones === 'object' ? Object.keys(t.bones) : [];
  const first = bones[0];
  return { fps: t.fps, frames: t.frames, boneCount: bones.length, bones, rootLen: Array.isArray(t.root) ? t.root.length : null,
    firstBoneLen: first ? t.bones[first].length : null, keys: Object.keys(t), prompt: t.prompt };
}
function keepTracks(where, t) {
  if (record.tracksSamples.length < 3) record.tracksSamples.push({ where, tracks: t });
}
function finish(why) {
  clearTimeout(timer);
  record.ended = why;
  writeFileSync(join(out, 'probe.json'), JSON.stringify(record, null, 1));
  const types = {};
  for (const m of record.messages) types[m.type] = (types[m.type] ?? 0) + 1;
  console.log(JSON.stringify({ hello: record.hello, types, ended: why, samples: record.tracksSamples.length }, null, 1));
  try { ws.close(); } catch { /* closed */ }
  setTimeout(() => process.exit(0), 200);
}
ws.on('open', () => console.log('open'));
ws.on('message', (raw) => {
  let msg;
  try { msg = JSON.parse(raw.toString('utf8')); } catch { return; }
  const s = shape(msg);
  record.messages.push(s);
  const d = msg.data ?? {};
  if (msg.type === 'session') {
    record.hello = { features: d.features, voiceCharacter: d.voiceCharacter, voiceId: d.voiceId ? 'set' : 'none', keys: Object.keys(d) };
    ws.send(JSON.stringify({ type: 'TextIn', message: line }));
    return;
  }
  if (msg.type === 'TextOut' && Array.isArray(d.animations)) for (const a of d.animations) if (a?.tracks) keepTracks(`TextOut ${d.sentenceNum}`, a.tracks);
  if (msg.type === 'ActionTracks' && d.tracks) keepTracks(`ActionTracks ${d.id}`, d.tracks);
  if (msg.type === 'AudioOut' || msg.type === 'AudioAnimation') audioSeen++;
  if (msg.type === 'ResponseComplete') sentenceCount = Number(d.sentenceCount ?? 0);
  if (msg.type === 'Error') finish('error');
  // done: the reply complete, all its audio in, and 20 s more for any ActionTracks still being made
  if (sentenceCount >= 0 && audioSeen >= sentenceCount) {
    clearTimeout(timer);
    timer = setTimeout(() => finish('complete'), 20_000);
    sentenceCount = -1;
  }
});
ws.on('error', (e) => finish(`socket error: ${String(e.message ?? e).replace(/api_key=[^&\s]+/g, 'api_key=***')}`));
ws.on('close', () => { if (!record.ended) finish('closed'); });
