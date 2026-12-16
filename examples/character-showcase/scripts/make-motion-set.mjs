/**
 * Join whole takes read from recordings into one motion set the lessons page plays
 * (`lessons.html?mode=move&motion=<name>`): a `soma-motion` file, one take per source,
 * named after its file. The set is written under `public/lessons/motion/` (gitignored); the
 * sources are only read.
 *
 *   node scripts/make-motion-set.mjs <name> [--kind third-person] [--cadence 112]
 *        [--retime <take>=<factor> ...] <take.json> [<take.json> ...]
 *
 * `--cadence <steps a minute>`: a WALKING take performed slower than that is given a retime
 * factor that brings it there (the engine plays the take that much faster; its step length
 * stays what was performed). What a take is doing is measured, never read off its name: its
 * steps are counted from the knees' swings (each leg's knee bends once a stride), and it is
 * a walking take when the hips never travel faster than 2 m/s. A take within a tenth of the
 * cadence is left as read; no take is played more than 2.3 times faster. `--retime
 * <take>=<factor>` states a take's factor outright. Every factor is printed and written into
 * the file (`retime`).
 *
 * A source is a whole take (standing, moving off, a gait, a turn, slowing, a stop), not a
 * cut loop: `fps`, `frames`, `bones` (joint to parent-local quaternions, x y z w per frame),
 * `root` (the hips' own path, x y z per frame) and, optional, `contacts` (`left` and
 * `right`, one 0 or 1 per frame; a track that never touches the ground is left out, and the
 * engine then reads the feet from their height and speed). Numbers are kept to five
 * decimals.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const name = args.shift();
let kind = '';
let cadence = 0;
const stated = new Map();
while (args[0]?.startsWith('--')) {
  const flag = args.shift();
  const value = args.shift() ?? '';
  if (flag === '--kind') kind = value;
  else if (flag === '--cadence') cadence = Number(value);
  else if (flag === '--retime') {
    const [take, factor] = value.split('=');
    stated.set(take, Number(factor));
  } else {
    console.error(`unknown option ${flag}`);
    process.exit(1);
  }
}
if (!name || args.length === 0) {
  console.error(
    'node scripts/make-motion-set.mjs <name> [--kind <kind>] [--cadence <steps a minute>] ' +
      '[--retime <take>=<factor> ...] <take.json> [<take.json> ...]',
  );
  process.exit(1);
}

/** How far a joint has turned from its first frame, degrees, per frame. */
function turnFromFirst(track, frames) {
  const out = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    let dot = 0;
    for (let i = 0; i < 4; i++) dot += track[i] * track[f * 4 + i];
    out[f] = (2 * Math.acos(Math.min(1, Math.abs(dot))) * 180) / Math.PI;
  }
  return out;
}

/**
 * A take as measured: its top speed (the hips' travel over half a second), its steps a
 * minute (the middle gap between the knees' swings, left and right in turn), and the hips'
 * travel per step.
 */
function measure(source) {
  const F = source.frames;
  const fps = source.fps;
  const half = Math.max(1, Math.round(fps / 2));
  let top = 0;
  for (let f = 0; f + half < F; f++) {
    const g = f + half;
    top = Math.max(
      top,
      (Math.hypot(
        source.root[g * 3] - source.root[f * 3],
        source.root[g * 3 + 2] - source.root[f * 3 + 2],
      ) *
        fps) /
        half,
    );
  }
  const swings = [];
  for (const joint of ['LeftShin', 'RightShin']) {
    const track = source.bones[joint];
    if (!track) continue;
    const bend = turnFromFirst(track, F);
    let most = 0;
    for (let f = 0; f < F; f++) most = Math.max(most, bend[f]);
    // a swing: the knee's bend at its highest within a fifth of a second either side, over
    // 40 % of the take's deepest bend
    const reach = Math.max(1, Math.round(fps / 5));
    for (let f = reach; f < F - reach; f++) {
      if (bend[f] < 0.4 * most || bend[f] < 15) continue;
      let peak = true;
      for (let g = f - reach; g <= f + reach && peak; g++)
        if (bend[g] > bend[f] || (bend[g] === bend[f] && g < f)) peak = false;
      if (peak) swings.push(f);
    }
  }
  swings.sort((a, b) => a - b);
  const gaps = [];
  for (let i = 1; i < swings.length; i++) {
    const gap = (swings[i] - swings[i - 1]) / fps;
    // (a pause between two bursts of steps is not a step)
    if (gap < 1.6) gaps.push(gap);
  }
  gaps.sort((a, b) => a - b);
  const middle = gaps.length > 0 ? gaps[Math.floor(gaps.length / 2)] : 0;
  return { top, steps: swings.length, perMinute: middle > 0 ? 60 / middle : 0 };
}

const round = (track) => Array.from(track, (v) => Math.round(v * 1e5) / 1e5);
const takes = [];
for (const file of args) {
  const source = JSON.parse(readFileSync(file, 'utf8'));
  const take = {
    name: basename(file).replace(/(\.tracks)?\.json$/, ''),
    fps: source.fps,
    frames: source.frames,
    bones: Object.fromEntries(Object.entries(source.bones).map(([j, t]) => [j, round(t)])),
    root: round(source.root),
  };
  // The retime: stated, or from the take's measured cadence when it is a walk under the
  // cadence asked for.
  const measured = measure(source);
  let retime = stated.get(take.name) ?? 1;
  if (!stated.has(take.name) && cadence > 0 && measured.top < 2 && measured.perMinute > 0) {
    const factor = cadence / measured.perMinute;
    if (factor > 1.1) retime = Math.min(2.3, Math.round(factor * 100) / 100);
  }
  if (retime !== 1) take.retime = retime;
  const contacts = source.contacts;
  if (contacts && Array.isArray(contacts.left) && Array.isArray(contacts.right)) {
    const down = (track) => track.reduce((n, v) => n + (v ? 1 : 0), 0);
    if (down(contacts.left) + down(contacts.right) > 0)
      take.contacts = { left: contacts.left, right: contacts.right };
    else console.log(`${take.name}: its contacts never touch the ground; left out`);
  }
  takes.push(take);
  console.log(
    `${take.name}: ${String(take.frames)} frames at ${String(take.fps)} a second` +
      `${take.contacts ? ', with contacts' : ''}; top speed ${measured.top.toFixed(2)} m/s, ` +
      `${measured.perMinute.toFixed(0)} steps a minute as read` +
      (retime !== 1
        ? `; played x${retime.toFixed(2)}: ${(measured.perMinute * retime).toFixed(0)} steps a minute, top speed ${(measured.top * retime).toFixed(2)} m/s`
        : ''),
  );
}

const out = join(here, '..', 'public', 'lessons', 'motion', `${name}.motion.json`);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(
  out,
  JSON.stringify({ format: 'soma-motion', version: 1, name, ...(kind ? { kind } : {}), takes }),
);
console.log(`wrote ${out}`);
