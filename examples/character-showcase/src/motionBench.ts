/**
 * A motion set by numbers (`motion-bench.html`): how long a set takes to read from its file
 * (the compact binary or the studio's text), how long its table takes to build on one
 * character's skeleton, and what one search costs, for the whole set and for each of its
 * modules. No character is drawn: the movement system is bones, not drawing.
 *
 * | Address | Does |
 * | --- | --- |
 * | `?set=<url>` | The set's file (`.motion.bin` or `.json`) |
 * | `?skeleton=<url>` | A character package's `skeleton.json` (the rig the table is read on) |
 * | `?rounds=<n>` | Searches timed per row (default 2000) |
 * | `?leave=<a,b>` | Takes left out, by name |
 *
 * The numbers land in `window.__BENCH__` for a script; slow the page's processor from
 * outside (a browser's own throttling) to stand in for a phone.
 */
import {
  buildMotionTable,
  decodeMotionSet,
  GAIT_RUN,
  GAIT_WALK,
  isMotionBinary,
  MOTION_FEATURES,
  MOTION_SERVES,
  parseMotionSet,
  searchMotion,
  SOMA_MOTION_RIG,
  type MotionSetSource,
  type MotionTable,
} from 'gameable/animation';
import { Bone, Group } from 'three/webgpu';

interface Row {
  what: string;
  takes: number;
  seconds: number;
  frames: number;
  searched: number;
  readMs: number;
  buildMs: number;
  /** A search among every frame, as a character in any gait asks. */
  searchMs: number;
  /** The same by a look at every frame (before the tree of boxes). */
  everyFrameMs: number;
  /** The best cost those searches found, on average. */
  cost: number;
  /** A walking character's search among frames heading to a walk; a running one's; a stop. */
  walkMs: number;
  runMs: number;
  standMs: number;
}

interface Bench {
  done: boolean;
  error: string;
  binary: boolean;
  bytes: number;
  fetchMs: number;
  rows: Row[];
  bands: string;
  takes: string[];
}

const query = new URLSearchParams(location.search);
const bench: Bench = {
  done: false,
  error: '',
  binary: false,
  bytes: 0,
  fetchMs: 0,
  rows: [],
  bands: '',
  takes: [],
};
(window as unknown as { __BENCH__: Bench }).__BENCH__ = bench;

/**
 * A rig of bones from a package's `skeleton.json`, standing at rest.
 *
 * @param skeleton The parsed file.
 * @returns The rig's root.
 */
function rigOf(skeleton: {
  joints: {
    name: string;
    parent: number | string | null;
    local_position: number[];
    local_rotation_xyzw: number[];
  }[];
}): Group {
  const root = new Group();
  const bones = skeleton.joints.map((j) => {
    const bone = new Bone();
    bone.name = j.name;
    bone.position.set(j.local_position[0], j.local_position[1], j.local_position[2]);
    bone.quaternion.set(
      j.local_rotation_xyzw[0],
      j.local_rotation_xyzw[1],
      j.local_rotation_xyzw[2],
      j.local_rotation_xyzw[3],
    );
    return bone;
  });
  const index = new Map(skeleton.joints.map((j, i) => [j.name, i]));
  skeleton.joints.forEach((j, i) => {
    const parent =
      typeof j.parent === 'number'
        ? j.parent
        : j.parent === null
          ? -1
          : (index.get(j.parent) ?? -1);
    (parent < 0 ? root : bones[parent]).add(bones[i]);
  });
  root.updateWorldMatrix(true, true);
  return root;
}

/**
 * A question as a moving character asks it: the body as it is at one of the table's own
 * frames (its feet, its hips), and a path asked for that is that frame's own, turned by up
 * to sixty degrees either way and up to a fifth faster or slower. What the layer asks ten
 * times a second while a game steers.
 *
 * @param table The table.
 * @param f The frame the body is at.
 * @param i Which question (it sets the turn and the pace).
 * @param q Filled: `MOTION_FEATURES` raw numbers.
 */
function ask(table: MotionTable, f: number, i: number, q: Float32Array): void {
  const N = MOTION_FEATURES;
  for (let k = 12; k < N; k++)
    q[k] = (table.scale[k] > 0 ? table.features[f * N + k] / table.scale[k] : 0) + table.mean[k];
  const turn = ((((i * 7919) % 121) - 60) * Math.PI) / 180;
  const pace = 0.8 + ((i * 104729) % 41) / 100;
  for (let h = 0; h < 3; h++) {
    // the further ahead, the more of the turn is made
    const a = (turn * (h + 1)) / 3;
    const x = table.ahead[f * 12 + h * 2] * pace;
    const z = table.ahead[f * 12 + h * 2 + 1] * pace;
    q[h * 2] = x * Math.cos(a) + z * Math.sin(a);
    q[h * 2 + 1] = -x * Math.sin(a) + z * Math.cos(a);
    const sin = table.ahead[f * 12 + 6 + h * 2];
    const cos = table.ahead[f * 12 + 6 + h * 2 + 1];
    q[6 + h * 2] = sin * Math.cos(a) + cos * Math.sin(a);
    q[6 + h * 2 + 1] = cos * Math.cos(a) - sin * Math.sin(a);
  }
}

/**
 * The same search by a look at every frame (what the engine did before its tree of boxes),
 * for the comparison.
 *
 * @param table The table.
 * @param q The question, raw.
 * @param scaled Scratch.
 * @param serves What may answer.
 * @returns The best frame.
 */
function searchEveryFrame(
  table: MotionTable,
  q: Float32Array,
  scaled: Float32Array,
  serves: number,
): number {
  const N = MOTION_FEATURES;
  for (let k = 0; k < N; k++) scaled[k] = (q[k] - table.mean[k]) * table.scale[k];
  const features = table.features;
  const served = table.gaits.serves;
  let best = Infinity;
  let bestFrame = -1;
  for (let f = 0; f < table.data.frames; f++) {
    if (table.matchable[f] === 0) continue;
    if (serves !== 0 && (served[f] & serves) === 0) continue;
    const o = f * N;
    let cost = 0;
    for (let k = 0; k < N; k++) {
      const d = features[o + k] - scaled[k];
      cost += d * d;
      if (cost >= best) break;
    }
    if (cost < best) {
      best = cost;
      bestFrame = f;
    }
  }
  return bestFrame;
}

/**
 * What one search costs, milliseconds, over questions as a moving character asks them
 * ({@link ask}).
 *
 * @param table The table.
 * @param rounds How many searches.
 * @param serves What may answer (bits of `MOTION_SERVES`), as the layer asks; 0: every frame.
 * @param from The body is at frames in this gait, or -1 for any frame.
 * @param everyFrame Time the look at every frame instead of the engine's search.
 * @returns Milliseconds a search, and the best cost found on average.
 */
function timeSearch(
  table: MotionTable,
  rounds: number,
  serves = 0,
  from = -1,
  everyFrame = false,
): { ms: number; cost: number } {
  const N = MOTION_FEATURES;
  const q = new Float32Array(N);
  const scaled = new Float32Array(N);
  const out = { frame: -1, cost: 0 };
  const frames: number[] = [];
  for (let f = 0; f < table.data.frames; f++)
    if (table.matchable[f] === 1 && (from < 0 || table.gaits.now[f] === from)) frames.push(f);
  if (frames.length === 0) return { ms: 0, cost: 0 };
  // Five stretches, the middle one's time: one stretch held up by something else on the
  // machine (or by the page's code still being made fast) does not count.
  const times: number[] = [];
  const each = Math.max(1, Math.floor(rounds / 5));
  let cost = 0;
  let found = 0;
  for (let stretch = 0; stretch < 5; stretch++) {
    let spent = 0;
    for (let i = stretch * each; i < (stretch + 1) * each; i++) {
      ask(table, frames[(i * 37) % frames.length], i, q);
      const started = performance.now();
      if (everyFrame) searchEveryFrame(table, q, scaled, serves);
      else searchMotion(table, q, scaled, out, Infinity, serves);
      spent += performance.now() - started;
      if (!everyFrame && out.frame >= 0) {
        cost += out.cost;
        found += 1;
      }
    }
    times.push(spent / each);
  }
  times.sort((x, y) => x - y);
  return { ms: times[2], cost: found > 0 ? cost / found : 0 };
}

/** Run the measurements and draw the table. */
async function main(): Promise<void> {
  const setUrl = query.get('set');
  const skeletonUrl = query.get('skeleton');
  if (!setUrl || !skeletonUrl) throw new Error('name ?set=<url> and ?skeleton=<url>');
  const rounds = Number(query.get('rounds') ?? 2000);
  const leave = new Set((query.get('leave') ?? '').split(',').filter(Boolean));
  const rig = rigOf((await (await fetch(skeletonUrl)).json()) as Parameters<typeof rigOf>[0]);

  const t0 = performance.now();
  const response = await fetch(setUrl);
  if (!response.ok) throw new Error(`${setUrl}: ${String(response.status)}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  bench.fetchMs = performance.now() - t0;
  bench.bytes = bytes.length;
  bench.binary = isMotionBinary(bytes);

  // Read whole, three times: the middle time (the first run pays for the compiler).
  const reads: number[] = [];
  let whole: MotionSetSource | null = null;
  for (let i = 0; i < 3; i++) {
    const t = performance.now();
    whole = bench.binary
      ? decodeMotionSet(bytes)
      : (JSON.parse(new TextDecoder().decode(bytes)) as MotionSetSource);
    parseMotionSet(whole);
    reads.push(performance.now() - t);
  }
  reads.sort((a, b) => a - b);
  if (whole === null) throw new Error('nothing read');
  const source: MotionSetSource = {
    ...whole,
    takes: whole.takes.filter((take) => !leave.has(take.name)),
  };
  bench.takes = source.takes.map((take) => take.name);

  const modules = [...new Set(source.takes.map((take) => take.module ?? ''))];
  const selections: { what: string; modules: string[] | null }[] = [
    { what: 'the whole set', modules: null },
    ...(modules.length > 1
      ? modules.map((module) => ({ what: module || '(no module)', modules: [module] }))
      : []),
  ];
  if (modules.includes('walk') && modules.includes('run'))
    selections.push({ what: 'walk + run + blend', modules: ['idle', 'walk', 'run', 'blend'] });

  for (const selection of selections) {
    const picked: MotionSetSource = {
      ...source,
      takes: source.takes.filter(
        (take) => selection.modules === null || selection.modules.includes(take.module ?? ''),
      ),
    };
    if (picked.takes.length === 0) continue;
    const tRead = performance.now();
    const data = parseMotionSet(picked);
    const packMs = performance.now() - tRead;
    const builds: number[] = [];
    let table: MotionTable | null = null;
    for (let i = 0; i < 3; i++) {
      table = buildMotionTable(data, rig, SOMA_MOTION_RIG);
      builds.push(table.buildMs);
    }
    builds.sort((a, b) => a - b);
    if (table === null) continue;
    if (selection.modules === null)
      bench.bands = table.gaits.bands
        .map((band) => `${band.name} ${band.from.toFixed(2)} to ${band.to.toFixed(2)} m/s`)
        .join('; ');
    // (warm the search before timing it)
    timeSearch(table, 3000);
    timeSearch(table, 1000, 0, -1, true);
    const any = timeSearch(table, rounds);
    bench.rows.push({
      what: selection.what,
      takes: data.takes.length,
      seconds: data.frames / data.fps,
      frames: data.frames,
      searched: table.matchableCount,
      readMs: selection.modules === null ? reads[1] : packMs,
      buildMs: builds[1],
      searchMs: any.ms,
      everyFrameMs: timeSearch(table, rounds, 0, -1, true).ms,
      cost: any.cost,
      walkMs: timeSearch(table, rounds, MOTION_SERVES.walk, GAIT_WALK).ms,
      runMs: timeSearch(table, rounds, MOTION_SERVES.run, GAIT_RUN).ms,
      standMs: timeSearch(table, rounds, MOTION_SERVES.stand).ms,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  const what = document.getElementById('what');
  if (what)
    what.textContent =
      `${bench.binary ? 'Compact binary' : 'Text'} file, ${(bench.bytes / 1024).toFixed(0)} KB, ` +
      `here in ${bench.fetchMs.toFixed(0)} ms. Speeds covered: ${bench.bands || 'none'}.`;
  const cell = (v: number, digits: number): string => `<td>${v.toFixed(digits)}</td>`;
  const out = document.getElementById('out');
  if (out)
    out.innerHTML =
      '<table><tr><th>Part</th><th>Takes</th><th>Seconds</th><th>Frames searched</th>' +
      '<th>Read, ms</th><th>Table built, ms</th><th>A search, ms</th>' +
      '<th>By every frame</th><th>Walking</th><th>Running</th><th>Stopping</th></tr>' +
      bench.rows
        .map(
          (row) =>
            `<tr><td>${row.what}</td><td>${String(row.takes)}</td>${cell(row.seconds, 1)}` +
            `<td>${String(row.searched)}</td>${cell(row.readMs, 1)}${cell(row.buildMs, 1)}` +
            `${cell(row.searchMs, 4)}${cell(row.everyFrameMs, 4)}${cell(row.walkMs, 4)}${cell(row.runMs, 4)}${cell(row.standMs, 4)}</tr>`,
        )
        .join('') +
      '</table>';
}

main()
  .catch((cause: unknown) => {
    bench.error = cause instanceof Error ? cause.message : String(cause);
    const what = document.getElementById('what');
    if (what) {
      what.textContent = bench.error;
      what.className = 'error';
    }
  })
  .finally(() => {
    bench.done = true;
  });
