#!/usr/bin/env node
/**
 * The feet's measure, from the page's samples (`__M2__.sampleFeet`): per drawn frame the toes, the ankles and the hips.
 * Prints, for a walk or a run: the body's speed, how fast a planted foot still moves along the floor (its slide),
 * the slide per step in centimetres, the speed at which the feet would not slide; for standing: the soles' height
 * over the floor and how far each foot drifts.
 *
 *   node scripts/feet.mjs <result.json> [walk|run|stand ...]
 */
import { readFileSync } from 'node:fs';

const [file, ...which] = process.argv.slice(2);
const result = JSON.parse(readFileSync(file, 'utf8'));
const read = (name) => JSON.parse(result.values[name]);
const out = {};
for (const name of which.length ? which : ['walk', 'run', 'stand']) {
  if (!result.values[name]) continue;
  const rows = read(name);
  // columns: t, LToe xyz, RToe xyz, LFoot xyz, RFoot xyz, Hips xyz
  const col = (r, j, k) => r[1 + j * 3 + k];
  if (name === 'stand') {
    const s = {};
    for (const [j, label] of [[0, 'leftToe'], [1, 'rightToe'], [2, 'leftAnkle'], [3, 'rightAnkle']]) {
      const ys = rows.map((r) => col(r, j, 1));
      const xs = rows.map((r) => col(r, j, 0));
      const zs = rows.map((r) => col(r, j, 2));
      s[label] = {
        heightCm: [Math.min(...ys) * 100, Math.max(...ys) * 100].map((v) => +v.toFixed(1)),
        driftCm: +(Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) * 100).toFixed(1),
      };
    }
    out[name] = s;
    continue;
  }
  // Steady part: from 1.2 s to the end less 0.5 s.
  const steady = rows.filter((r) => r[0] > 1.2 && r[0] < rows.at(-1)[0] - 0.5);
  const hipSpeed = [];
  for (let i = 1; i < steady.length; i++) {
    const dt = steady[i][0] - steady[i - 1][0];
    if (dt <= 0) continue;
    hipSpeed.push(Math.hypot(col(steady[i], 4, 0) - col(steady[i - 1], 4, 0), col(steady[i], 4, 2) - col(steady[i - 1], 4, 2)) / dt);
  }
  const body = hipSpeed.reduce((a, b) => a + b, 0) / Math.max(1, hipSpeed.length);
  const feet = {};
  for (const [j, label] of [[0, 'left'], [1, 'right']]) {
    // A planted foot is the slowest part of its cycle: the lowest fifth of its speeds along the floor is its slide.
    // Each frame: the foot's speed, and its speed along the body's way (positive: carried forward with the body).
    const speeds = [];
    for (let i = 1; i < steady.length; i++) {
      const dt = steady[i][0] - steady[i - 1][0];
      if (dt <= 0) continue;
      const fx = (col(steady[i], j, 0) - col(steady[i - 1], j, 0)) / dt;
      const fz = (col(steady[i], j, 2) - col(steady[i - 1], j, 2)) / dt;
      const hx = col(steady[i], 4, 0) - col(steady[i - 1], 4, 0);
      const hz = col(steady[i], 4, 2) - col(steady[i - 1], 4, 2);
      const hl = Math.hypot(hx, hz) || 1;
      speeds.push([Math.hypot(fx, fz), (fx * hx + fz * hz) / hl]);
    }
    speeds.sort((a, b) => a[0] - b[0]);
    const low = speeds.slice(0, Math.max(1, Math.floor(speeds.length / 5))).map((s) => s[1]);
    const ys = steady.map((r) => col(r, j, 1));
    feet[label] = { toeLowestCm: +(Math.min(...ys) * 100).toFixed(1), slideWhilePlanted: +(low.reduce((a, b) => a + b, 0) / low.length).toFixed(3) };
  }
  const slide = (feet.left.slideWhilePlanted + feet.right.slideWhilePlanted) / 2;
  // A step lasts about half a second of stance: the slide per step in centimetres.
  out[name] = { bodySpeed: +body.toFixed(3), feet, slidePerStepCm: +(slide * 0.5 * 100).toFixed(1), noSlideSpeed: +(body - slide).toFixed(3) };
}
console.log(JSON.stringify(out, null, 1));

/**
 * Plants: each stretch where a foot moves slower than 0.3 m/s for at least 0.15 s; its slide is how far the foot
 * travelled along the floor in that stretch (a foot on the floor should travel nothing). By segment of the sample.
 */
function plants(rows, j, t0, t1) {
  const col = (r, k) => r[1 + j * 3 + k];
  const seg = rows.filter((r) => r[0] >= t0 && r[0] <= t1);
  const out = [];
  let run = null;
  for (let i = 1; i < seg.length; i++) {
    const dt = seg[i][0] - seg[i - 1][0];
    if (dt <= 0) continue;
    const d = Math.hypot(col(seg[i], 0) - col(seg[i - 1], 0), col(seg[i], 2) - col(seg[i - 1], 2));
    if (d / dt < 0.3) {
      run ??= { start: seg[i - 1][0], slide: 0 };
      run.slide += d;
      run.end = seg[i][0];
    } else if (run) {
      if (run.end - run.start >= 0.15) out.push(run.slide * 100);
      run = null;
    }
  }
  if (run && run.end - run.start >= 0.15) out.push(run.slide * 100);
  return out;
}
const segments = {
  walk: { steady: [1.2, 6] },
  run: { steady: [1.0, 3.2] },
  turn: { straight: [1.0, 2.5], turning: [2.5, 4.0], strafe: [4.0, 5.2], stopping: [5.2, 6.8], turnBack: [6.8, 8.5] },
};
const plantsOut = {};
for (const name of which.length ? which : Object.keys(segments)) {
  if (!result.values[name] || !segments[name]) continue;
  const rows = read(name);
  plantsOut[name] = {};
  for (const [seg, [t0, t1]] of Object.entries(segments[name])) {
    const all = [...plants(rows, 0, t0, t1), ...plants(rows, 1, t0, t1)].sort((a, b) => a - b);
    plantsOut[name][seg] = all.length
      ? { plants: all.length, medianSlideCm: +all[Math.floor(all.length / 2)].toFixed(2), maxSlideCm: +all.at(-1).toFixed(2) }
      : { plants: 0 };
  }
}
console.log(JSON.stringify({ plants: plantsOut }, null, 1));
