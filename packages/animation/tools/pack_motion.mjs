#!/usr/bin/env node
/**
 * pack_motion — write the studio's motion set (`motion.json`, format `soma-motion`) as the
 * engine's compact binary (`soma-motion-bin`): the same takes, frames and description in
 * about a sixth of the bytes, the walk's takes first so a file still arriving already plays.
 * The layout is described at the top of `src/motion/motionBinary.ts`; the engine reads
 * either form (`parseMotionBytes`).
 *
 *   node tools/pack_motion.mjs <motion.json> [<out.motion.bin>] [--bits 15] [--finger-bits 10]
 *
 * Without an output path the binary is written beside the text, as `<name>.motion.bin`
 * (`motion.json` gives `motion.bin`). The command reads the binary back and prints what it
 * holds, its size against the text (as stored and as a compressing host sends it), the
 * bytes per minute of motion and the furthest any rotation moved in the packing. It exits
 * 1 when the file is not a `soma-motion` set or a take's tracks are not the lengths it says.
 *
 * Needs node 24 or later inside the repository (it reads the TypeScript source directly);
 * from an installed package it reads the built `dist/`.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, '..', 'src', 'motion', 'motionBinary.ts');
const built = join(here, '..', 'dist', 'index.js');
const { decodeMotionSet, encodeMotionSet, readMotionBinaryHeader } = await import(
  pathToFileURL(existsSync(source) ? source : built).href
);

const args = process.argv.slice(2);
/**
 * A named option's value.
 *
 * @param name The option, as `--bits`.
 * @returns Its value, or undefined.
 */
const option = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const value = args[i + 1];
  args.splice(i, 2);
  return value;
};
const bits = option('--bits');
const fingerBits = option('--finger-bits');
const [input, outputArg] = args;
if (!input || input.startsWith('--')) {
  console.error(
    'node tools/pack_motion.mjs <motion.json> [<out.motion.bin>] [--bits 15] [--finger-bits 10]',
  );
  process.exit(1);
}
const inPath = resolve(input);
const outPath = resolve(
  outputArg ??
    inPath.replace(/(\.motion)?\.json$/i, (m) =>
      m.startsWith('.motion') ? '.motion.bin' : '.bin',
    ),
);
if (outPath === inPath) {
  console.error(`${input}: name the output; the input does not end in .json`);
  process.exit(1);
}

const text = readFileSync(inPath);
let set;
try {
  set = JSON.parse(text.toString('utf8'));
} catch (cause) {
  console.error(`${input}: not JSON (${String(cause)})`);
  process.exit(1);
}
if (set?.format !== 'soma-motion' || !Array.isArray(set.takes)) {
  console.error(`${input}: not a soma-motion set`);
  process.exit(1);
}
let bytes;
try {
  bytes = encodeMotionSet(set, {
    ...(bits !== undefined ? { bits: Number(bits) } : {}),
    ...(fingerBits !== undefined ? { coarseBits: Number(fingerBits) } : {}),
  });
} catch (cause) {
  console.error(`${input}: ${cause instanceof Error ? cause.message : String(cause)}`);
  process.exit(1);
}
writeFileSync(outPath, bytes);

// Read it back: what it holds, and how far the packing moved anything.
const back = decodeMotionSet(bytes);
const index = readMotionBinaryHeader(bytes);
let frames = 0;
let worst = 0;
let worstFinger = 0;
let worstRoot = 0;
const finger = /Thumb|Index|Middle|Ring|Pinky/;
for (const [k, take] of set.takes.entries()) {
  frames += take.frames;
  const read = back.takes[k];
  for (const [joint, track] of Object.entries(take.bones)) {
    const got = read.bones[joint];
    for (let f = 0; f < take.frames; f++) {
      const o = f * 4;
      const l = Math.hypot(track[o], track[o + 1], track[o + 2], track[o + 3]) || 1;
      const [ax, ay, az, aw] = [got[o], got[o + 1], got[o + 2], got[o + 3]];
      const [bx, by, bz, bw] = [
        -track[o] / l,
        -track[o + 1] / l,
        -track[o + 2] / l,
        track[o + 3] / l,
      ];
      const x = aw * bx + ax * bw + ay * bz - az * by;
      const y = aw * by - ax * bz + ay * bw + az * bx;
      const z = aw * bz + ax * by - ay * bx + az * bw;
      const off = (2 * Math.asin(Math.min(1, Math.hypot(x, y, z))) * 180) / Math.PI;
      if (finger.test(joint)) worstFinger = Math.max(worstFinger, off);
      else worst = Math.max(worst, off);
    }
  }
  for (let i = 0; i < take.frames * 3; i++)
    worstRoot = Math.max(worstRoot, Math.abs(read.root[i] - take.root[i]));
}
const fps = set.takes[0].fps;
const seconds = frames / fps;
const perMinute = (n) =>
  `${Math.round(((n / seconds) * 60) / 1024).toLocaleString('en')} KB a minute`;
const kb = (n) => `${Math.round(n / 1024).toLocaleString('en')} KB`;
const sentText = gzipSync(text, { level: 9 }).length;
const sentBinary = gzipSync(bytes, { level: 9 }).length;
const modules = [...new Set(index.header.takes.map((take) => take.rest.module ?? ''))];
console.log(`${outPath}`);
console.log(
  `  ${String(set.takes.length)} takes, ${String(frames)} frames, ${seconds.toFixed(1)} s at ${String(fps)} frames a second, ${String(index.header.joints.length)} joints`,
);
console.log(`  order in the file: ${modules.map((m) => m || '(no module)').join(', ')}`);
console.log(
  `  text:   ${kb(text.length)} stored (${perMinute(text.length)}), ${kb(sentText)} sent compressed (${perMinute(sentText)})`,
);
console.log(
  `  binary: ${kb(bytes.length)} stored (${perMinute(bytes.length)}), ${kb(sentBinary)} sent compressed (${perMinute(sentBinary)})`,
);
console.log(
  `  smaller by ${(text.length / bytes.length).toFixed(1)} times stored, ${(sentText / sentBinary).toFixed(1)} times sent`,
);
console.log(
  `  furthest a rotation moved: ${worst.toFixed(4)} degrees (fingers ${worstFinger.toFixed(3)}); the root path: ${(worstRoot * 1000).toFixed(3)} mm`,
);
