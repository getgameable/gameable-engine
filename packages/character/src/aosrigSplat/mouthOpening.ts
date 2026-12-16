/** Studio mouth rules reconstructed from the shipped head, face bindings and hidden rows. */
import type { FaceSplats } from './mouth.js';
import type { MouthHidden } from './mouthHidden.js';
import { nearestVertices } from './nearestVertices.js';

export const LIP_CAP_UP_M = 0.001; // Studio webapp/src/viewer/faceShader.ts:65
export const LIP_SHARE_FLOOR = 0.05; // Studio webapp/src/viewer/faceShader.ts:181
export const CAP_FROM_M = 0.0005; // Studio webapp/src/viewer/faceShader.ts:173,181
export const CAP_TO_M = 0.002; // Studio webapp/src/viewer/faceShader.ts:66,181
export const SHEET_STEP_M = 0.001; // Studio webapp/src/viewer/mouthFill.ts:51
const SHEET_FRONT = 0.85; // Studio webapp/src/viewer/mouthFill.ts:53
const LINE_PLUGS = 3; // Studio webapp/src/viewer/mouthFill.ts:56
const LINE_REACH = 3; // Studio webapp/src/viewer/mouthFill.ts:57
const PAIR_NEAR_M = 0.002; // Studio webapp/src/viewer/mouthFill.ts:60
const PAIRS_PER_COLUMN = 8; // Studio webapp/src/viewer/mouthFill.ts:61
const REACH = 2; // Studio webapp/src/viewer/mouthFill.ts:64
const TAPER = 0.15; // Studio webapp/src/viewer/mouthFill.ts:65
export const OPENING_INSET_M = 0.0005; // Studio webapp/src/viewer/mouthFill.ts:70
export const OPENING_GAP_M = 0.001; // Studio webapp/src/viewer/mouthFill.ts:71
export const KEEP_FRONT_M = 0.005; // Studio webapp/src/viewer/mouthFill.ts:73

/**
 * Studio head-up scale cap, applied to an axis AFTER J.
 *
 * @param size Deformed axis size, metres.
 * @param share Unit axis dotted with the skinned head-up direction.
 * @param gap Cap pair's opening past rest, metres.
 * @param band Apply the 2.5 mm band cap before the head-up cap.
 * @returns The final axis size, metres.
 */
export function capAxisSize(size: number, share: number, gap: number, band = false): number {
  const t = Math.min(1, Math.max(0, (gap - CAP_FROM_M) / (CAP_TO_M - CAP_FROM_M)));
  const ramp = t * t * (3 - 2 * t);
  const bandSize = band ? size + (Math.min(size, 0.0025) - size) * ramp : size; // Studio faceShader.ts:64,173
  const cap = Math.min(bandSize, LIP_CAP_UP_M / Math.max(Math.abs(share), LIP_SHARE_FLOOR));
  return bandSize + (cap - bandSize) * ramp;
}

/**
 * Studio mouthKeepOut's strict edge tests and interpolated front allowance.
 *
 * @param height Centre along mouth-up, metres.
 * @param depth Centre along face-forward, metres.
 * @param top Upper opening edge along mouth-up.
 * @param bottom Lower opening edge along mouth-up.
 * @param topDepth Upper opening edge along face-forward.
 * @param bottomDepth Lower opening edge along face-forward.
 * @returns Whether the centre must be hidden.
 */
export function inMouthOpening(
  height: number,
  depth: number,
  top: number,
  bottom: number,
  topDepth: number,
  bottomDepth: number,
): boolean {
  if (
    top - bottom < OPENING_GAP_M ||
    !(height > bottom + OPENING_INSET_M && height < top - OPENING_INSET_M)
  )
    return false;
  const t = (top - height) / (top - bottom);
  return depth <= topDepth + t * (bottomDepth - topDepth) + KEEP_FRONT_M;
}

/**
 * Start the extra footprint hide only past the studio lip-shade opening pace
 * (webapp/src/viewer/uvShade.ts OPEN_TO_MM = 6). A 4.4 mm pout still needs its
 * visible lip surface. Fade over another 2 mm, independently in each column.
 */
export const FOOTPRINT_HIDE_FROM_M = 0.006;
export const FOOTPRINT_HIDE_TO_M = 0.008;
/** A Gaussian's visible footprint reaches three standard deviations along mouth-up. */
export const OPENING_FOOTPRINT_SIGMAS = 3;
/** Fade over the first 0.5 mm of footprint overlap, avoiding a new hard edge. */
export const FOOTPRINT_OVERLAP_M = 0.0005;
/** Fade the front allowance over its last millimetre instead of popping at the depth boundary. */
export const FOOTPRINT_DEPTH_FADE_M = 0.001;

/**
 * Additional opening-only hide for a capped band/wide row whose visible footprint
 * crosses the opening, including centres just outside either lip edge.
 *
 * @param height Expressed centre along mouth-up, before bones.
 * @param depth Expressed centre along face-forward, before bones.
 * @param radius Three-sigma footprint along mouth-up after the existing axis caps.
 * @param top Upper sheet edge.
 * @param bottom Lower sheet edge.
 * @param topDepth Upper sheet depth.
 * @param bottomDepth Lower sheet depth.
 * @returns Smooth hide weight; exactly zero through a 6 mm local opening.
 * @example
 * ```ts
 * const hide = openingFootprintHide(0, 0, 0.001, 0.005, -0.005, 0, 0);
 * // hide === 1: the row's footprint lies inside a 10 mm opening.
 * ```
 */
export function openingFootprintHide(
  height: number,
  depth: number,
  radius: number,
  top: number,
  bottom: number,
  topDepth: number,
  bottomDepth: number,
): number {
  const smooth = (from: number, to: number, value: number): number => {
    const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
    return t * t * (3 - 2 * t);
  };
  const gap = top - bottom;
  if (gap <= FOOTPRINT_HIDE_FROM_M) return 0;
  const overlap = Math.min(
    height + radius - bottom - OPENING_INSET_M,
    top - OPENING_INSET_M - height + radius,
  );
  const t = Math.max(0, Math.min(1, (top - height) / gap));
  const front = topDepth + t * (bottomDepth - topDepth) + KEEP_FRONT_M;
  return (
    smooth(FOOTPRINT_HIDE_FROM_M, FOOTPRINT_HIDE_TO_M, gap) *
    smooth(0, FOOTPRINT_OVERLAP_M, overlap) *
    smooth(0, FOOTPRINT_DEPTH_FADE_M, front - depth)
  );
}

/**
 * Add the spatial wide band (internal kind 4) and hide neighbourhood (kind 5). Original
 * fade kinds and pairs stay intact. No hidden file means this function is never called. Derived rows neither
 * fade nor get the isotropic band cap. Kind 4 gets the studio's head-up cap; kind 5 only hides in the opening.
 *
 * @param hidden Parsed file; original fade kinds and pairs stay intact.
 * @param face The package's own face-bound splats.
 * @param rest Head vertices at rest, xyz in character space.
 * @param region The existing mouth builder's lip region, when the head carries a mouth mesh.
 * @param region.rim Head vertex ids around the mouth rim.
 * @param region.lip Per rim vertex: upper (0), lower (1), corner (2).
 * @param region.vertices Head vertices used by the lips' edge points.
 * @param region.interior Mouth interior vertices, excluded from skin motion (rim vertices stay).
 * @returns A new list with independent wide membership and cap pairs.
 */
export function mouthNeighbourhood(
  hidden: MouthHidden,
  face: FaceSplats,
  rest: ArrayLike<number>,
  region?: {
    rim: ArrayLike<number>;
    lip: ArrayLike<number>;
    vertices: ArrayLike<number>;
    interior?: ArrayLike<number>;
  },
): MouthHidden {
  const steps = neighbourhoodSteps(hidden, face, rest, region);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/**
 * `mouthNeighbourhood` in slices, `pause` awaited between them, so the page keeps drawing while a
 * large build's mouth is worked out. The same list as `mouthNeighbourhood`.
 *
 * @param pause Awaited between slices (a build's `pause`).
 * @param hidden Parsed file; original fade kinds and pairs stay intact.
 * @param face The package's own face-bound splats.
 * @param rest Head vertices at rest, xyz in character space.
 * @param region The existing mouth builder's lip region, as `mouthNeighbourhood`'s.
 * @returns A new list, as `mouthNeighbourhood`.
 * @example
 * hidden = await mouthNeighbourhoodSliced(pause, hidden, face, rest, region);
 */
export async function mouthNeighbourhoodSliced(
  pause: () => Promise<void>,
  hidden: MouthHidden,
  face: FaceSplats,
  rest: ArrayLike<number>,
  region?: {
    rim: ArrayLike<number>;
    lip: ArrayLike<number>;
    vertices: ArrayLike<number>;
    interior?: ArrayLike<number>;
  },
): Promise<MouthHidden> {
  const steps = neighbourhoodSteps(hidden, face, rest, region);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    await pause();
  }
}

/** Rows worked between two slices of `neighbourhoodSteps`. */
const SLICE = 4096;

/** `mouthNeighbourhood`'s work, yielding every `SLICE` rows or vertices. */
function* neighbourhoodSteps(
  hidden: MouthHidden,
  face: FaceSplats,
  rest: ArrayLike<number>,
  region?: {
    rim: ArrayLike<number>;
    lip: ArrayLike<number>;
    vertices: ArrayLike<number>;
    interior?: ArrayLike<number>;
  },
): Generator<void, MouthHidden, void> {
  const sheet = buildMouthOpeningSheet(hidden, face);
  let mouthLo = sheet.lo,
    mouthHi = sheet.lo + sheet.n * SHEET_STEP_M;
  if (region)
    for (let i = 0; i < region.rim.length; i++) {
      const across = dot(rest, region.rim[i] * 3, sheet.across);
      mouthLo = Math.min(mouthLo, across);
      mouthHi = Math.max(mouthHi, across);
    }
  const upper = new Set<number>(),
    lower = new Set<number>();
  if (region) {
    for (let i = 0; i < region.rim.length; i++) {
      if (region.lip[i] !== 1) upper.add(region.rim[i]);
      if (region.lip[i] !== 0) lower.add(region.rim[i]);
    }
  } else {
    for (const v of hidden.upper) upper.add(v);
    for (const v of hidden.lower) lower.add(v);
  }
  const lips = new Set<number>([
    ...hidden.upper,
    ...hidden.lower,
    ...upper,
    ...lower,
    ...Array.from(region?.vertices ?? []),
  ]);
  const listed = new Map<number, number>(Array.from(hidden.row, (r, i) => [r, i]));
  const rows = Array.from(hidden.row),
    kinds = Array.from(hidden.kind),
    ups = Array.from(hidden.upper),
    lows = Array.from(hidden.lower);
  const wide = Array.from(hidden.kind, () => 0);
  const capUpper = Array.from(hidden.upper),
    capLower = Array.from(hidden.lower);
  const words = new Uint32Array(
    face.bindings.buffer,
    face.bindings.byteOffset,
    face.bindings.length,
  );
  const p: [number, number, number] = [0, 0, 0];
  const nearest = (ids: Set<number>): number => {
    let best = Infinity,
      found = 0;
    for (const v of ids) {
      const d =
        (rest[v * 3] - p[0]) ** 2 + (rest[v * 3 + 1] - p[1]) ** 2 + (rest[v * 3 + 2] - p[2]) ** 2;
      if (d < best) {
        best = d;
        found = v;
      }
    }
    return found;
  };
  for (let row = 0; row < face.count; row++) {
    if (row % SLICE === SLICE - 1) yield;
    const o = row * 28;
    if (face.bindings[o + 11] <= 0) continue;
    face.position(row, p);
    const across = dot(p, 0, sheet.across);
    const column = Math.min(
      sheet.n - 1,
      Math.max(0, Math.floor((across - sheet.lo) / SHEET_STEP_M)),
    );
    const lineAt = column * 3;
    const height = Math.abs(dot(p, 0, sheet.up) - dot(sheet.line, lineAt, sheet.up));
    const depth = dot(p, 0, sheet.forward) - dot(sheet.line, lineAt, sheet.forward);
    // Studio face_splat.py:196-199 and face_gnm.py:831-840: membership is spatial,
    // ±4 mm past the corners, 30 mm around the line; the wide cap covers its inner 8 mm.
    const footprint = 2 * (face.maxSigma?.(row) ?? 0);
    const near =
      sheet.n > 0 &&
      across >= mouthLo - 0.004 &&
      across <= mouthHi + 0.004 &&
      depth > -0.02 &&
      height < 0.03 + footprint;
    const inWide = near && height <= 0.008 + footprint;
    const touches = [words[o + 8], words[o + 9], words[o + 10]].some((v) => lips.has(v));
    if (!near && !touches) continue;
    const index = listed.get(row);
    if (index !== undefined) {
      // An inside row can also be in the wide band: preserve its original fade pair.
      if (kinds[index] !== 1) {
        wide[index] = kinds[index] === 3 ? 0 : Number(inWide || touches);
        capUpper[index] = nearest(upper);
        capLower[index] = nearest(lower);
      }
      continue;
    }
    wide.push(Number(inWide || touches));
    capUpper.push(nearest(upper));
    capLower.push(nearest(lower));
    rows.push(row);
    kinds.push(inWide || touches ? 4 : 5);
    ups.push(nearest(upper));
    lows.push(nearest(lower));
  }
  // The studio's regular face binding (face_splat.py:211-220) interpolates DELTAS
  // from nearby vertices on the same side of the lip line. It never applies a triangle's
  // affine extrapolation or J to a floating skin point. Reconstruct that local rule from
  // the shipped head, excluding the mouth's interior, rather than growing tiny lip shards.
  const interior = new Set(Array.from(region?.interior ?? []));
  if (region) for (let i = 0; i < region.rim.length; i++) interior.delete(region.rim[i]);
  const candidates: number[] = [];
  const side = new Int8Array(rest.length / 3);
  for (let v = 0; v < side.length; v++) {
    if (v % SLICE === SLICE - 1) yield;
    if (interior.has(v) || !sheet.n) continue;
    const across = dot(rest, v * 3, sheet.across);
    const col = Math.max(0, Math.min(sheet.n - 1, Math.floor((across - sheet.lo) / SHEET_STEP_M)));
    const h = dot(rest, v * 3, sheet.up) - dot(sheet.line, col * 3, sheet.up);
    const d = dot(rest, v * 3, sheet.forward) - dot(sheet.line, col * 3, sheet.forward);
    if (
      across < mouthLo - 0.024 ||
      across > mouthHi + 0.024 ||
      Math.abs(h) > 0.05 ||
      d < -0.04 ||
      d > 0.04
    )
      continue;
    side[v] = h > 0 ? 1 : -1;
    candidates.push(v);
  }
  // Each row's four nearest on its own side, read by cells rather than over every candidate
  // (0.7 s of one main-thread task on a 641k-point build): the same four.
  const above = nearestVertices(
    rest,
    candidates.filter((v) => side[v] === 1),
    0.004,
  );
  const below = nearestVertices(
    rest,
    candidates.filter((v) => side[v] === -1),
    0.004,
  );
  const motionVertices = new Uint32Array(rows.length * 4);
  const motionWeights = new Float32Array(rows.length * 4);
  const distances = new Float64Array(4);
  const closest = new Uint32Array(4);
  for (let i = 0; i < rows.length; i++) {
    if (i % 1024 === 1023) yield;
    if (kinds[i] !== 3 && !wide[i]) continue;
    face.position(rows[i], p);
    const col = Math.max(
      0,
      Math.min(sheet.n - 1, Math.floor((dot(p, 0, sheet.across) - sheet.lo) / SHEET_STEP_M)),
    );
    const ownSide = dot(p, 0, sheet.up) > dot(sheet.line, col * 3, sheet.up) ? 1 : -1;
    distances.fill(Infinity);
    closest.fill(0);
    (ownSide === 1 ? above : below).nearest(p, closest, distances, Infinity);
    const t = Math.min(1, Math.max(0, (Math.sqrt(distances[0]) - 0.008) / 0.012));
    const fade = 1 - t * t * (3 - 2 * t);
    let sum = 0;
    for (let k = 0; k < 4; k++) sum += 1 / (distances[k] + 1e-6);
    for (let k = 0; k < 4; k++) {
      motionVertices[i * 4 + k] = closest[k];
      motionWeights[i * 4 + k] = sum > 0 ? fade / ((distances[k] + 1e-6) * sum) : 0;
    }
  }
  return {
    ...hidden,
    count: rows.length,
    ...(sheet.n ? { motionVertices, motionWeights } : {}),
    wide: Uint8Array.from(wide),
    capUpper: Uint32Array.from(capUpper),
    capLower: Uint32Array.from(capLower),
    row: Uint32Array.from(rows),
    kind: Uint8Array.from(kinds),
    upper: Uint32Array.from(ups),
    lower: Uint32Array.from(lows),
  };
}

/** The studio's rest sheet and pairs. The frame data is [lo,n,0,0], then [top,bottom,frontTop,frontBottom] per column. */
export interface MouthOpeningSheet {
  lo: number;
  n: number;
  up: readonly number[];
  forward: readonly number[];
  across: readonly number[];
  line: Float64Array;
  pairStart: Uint32Array;
  upper: Uint32Array;
  lower: Uint32Array;
  data: Float32Array;
  moves: Float64Array;
  values: Float64Array;
  /** Per original plug: assigned column and fraction down it, dealt as in mouthFill.ts. */
  plugColumn: Uint32Array;
  plugFraction: Float32Array;
  /** The number of plugs in this column, for a gap-free footprint even in sparse packages. */
  plugCount: Uint32Array;
}
const dot = (a: ArrayLike<number>, at: number, v: readonly number[]): number =>
  a[at] * v[0] + a[at + 1] * v[1] + a[at + 2] * v[2];
const median = (a: number[]): number => {
  a.sort((x, y) => x - y);
  const k = a.length >> 1;
  return a.length & 1 ? a[k] : (a[k - 1] + a[k]) / 2;
};

/**
 * Rebuild mouthSheet (studio mouthFill.ts:128-255), using the package's plugs and inside rows.
 *
 * @param h The parsed hidden rows, before adding the derived wide band.
 * @param face The package's own rest centres.
 * @returns The static columns, pairs and reusable frame storage.
 */
export function buildMouthOpeningSheet(h: MouthHidden, face: FaceSplats): MouthOpeningSheet {
  const f = h.forward;
  const d = h.up[0] * f[0] + h.up[1] * f[1] + h.up[2] * f[2];
  const u = h.up.map((v, c) => v - d * f[c]);
  const ul = Math.hypot(...u) || 1;
  for (let c = 0; c < 3; c++) u[c] /= ul;
  const x = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]];
  const p: [number, number, number] = [0, 0, 0];
  const places = new Float64Array(h.count * 3);
  let lo = Infinity,
    hi = -Infinity;
  for (let i = 0; i < h.count; i++) {
    face.position(h.row[i], p);
    places.set(p, i * 3);
    if (h.kind[i] !== 1) continue;
    const a = dot(p, 0, x);
    lo = Math.min(lo, a);
    hi = Math.max(hi, a);
  }
  const n = hi > lo ? Math.floor((hi - lo) / SHEET_STEP_M) + 1 : 0;
  const colOf = (a: number): number =>
    Math.min(n - 1, Math.max(0, Math.floor((a - lo) / SHEET_STEP_M)));
  const plugs: number[][] = Array.from({ length: n }, () => []);
  const inside: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < h.count && n; i++) {
    const a = dot(places, i * 3, x);
    if (h.kind[i] === 1) plugs[colOf(a)].push(i);
    if (h.kind[i] === 2 && a >= lo && a <= hi) inside[colOf(a)].push(i);
  }
  const height = new Float64Array(n).fill(NaN),
    depth = new Float64Array(n).fill(NaN);
  for (let k = 0; k < n; k++) {
    if (plugs[k].length >= LINE_PLUGS) {
      height[k] = median(plugs[k].map((i) => dot(places, i * 3, u)));
      const ds = plugs[k].map((i) => dot(places, i * 3, f)).sort((a, b) => a - b);
      depth[k] = ds[Math.min(ds.length - 1, Math.floor(SHEET_FRONT * ds.length))];
    } else if (inside[k].length >= LINE_PLUGS)
      height[k] = median(inside[k].map((i) => dot(places, i * 3, u)));
  }
  for (const a of [height, depth]) {
    let prev = -1;
    for (let k = 0; k < n; k++) {
      if (Number.isNaN(a[k])) continue;
      if (prev >= 0)
        for (let j = prev + 1; j < k; j++)
          a[j] = a[prev] + ((j - prev) / (k - prev)) * (a[k] - a[prev]);
      prev = k;
    }
  }
  for (let k = 0; k < n; k++) if (Number.isNaN(depth[k])) height[k] = NaN;
  const line = new Float64Array(n * 3).fill(NaN);
  const pairStart = new Uint32Array(n + 1),
    upper: number[] = [],
    lower: number[] = [];
  for (let k = 0; k < n; k++) {
    pairStart[k] = upper.length;
    if (Number.isNaN(height[k])) continue;
    let tu = 0,
      td = 0,
      tw = 0;
    for (let i = Math.max(0, k - LINE_REACH); i <= Math.min(n - 1, k + LINE_REACH); i++) {
      if (Number.isNaN(height[i]) || Number.isNaN(depth[i])) continue;
      const w = LINE_REACH + 1 - Math.abs(i - k);
      tu += w * height[i];
      td += w * depth[i];
      tw += w;
    }
    if (!tw) continue;
    for (let c = 0; c < 3; c++)
      line[k * 3 + c] =
        (lo + (k + 0.5) * SHEET_STEP_M) * x[c] + (tu / tw) * u[c] + (td / tw) * f[c];
    const distance = (i: number): number => Math.abs(dot(places, i * 3, u) - height[k]);
    for (const list of [plugs[k], inside[k].filter((i) => distance(i) <= PAIR_NEAR_M)]) {
      for (const i of list.sort((a, b) => distance(a) - distance(b)).slice(0, PAIRS_PER_COLUMN)) {
        upper.push(h.upper[i]);
        lower.push(h.lower[i]);
      }
    }
  }
  pairStart[n] = upper.length;
  const valid = Array.from({ length: n }, (_, k) => k).filter((k) => Number.isFinite(line[k * 3]));
  const ordered = Array.from({ length: h.count }, (_, i) => i)
    .filter((i) => h.kind[i] === 1)
    .sort((a, b) => dot(places, a * 3, x) - dot(places, b * 3, x) || a - b);
  const dealt: number[][] = Array.from({ length: n }, () => []);
  if (valid.length)
    ordered.forEach((i, r) =>
      dealt[
        valid[Math.min(valid.length - 1, Math.floor((r * valid.length) / ordered.length))]
      ].push(i),
    );
  const plugColumn = new Uint32Array(h.count),
    plugFraction = new Float32Array(h.count),
    plugCount = new Uint32Array(h.count);
  dealt.forEach((mine, k) => {
    mine.sort((a, b) => dot(places, b * 3, u) - dot(places, a * 3, u) || a - b);
    mine.forEach((i, r) => {
      plugColumn[i] = k;
      plugFraction[i] = (r + 0.5) / mine.length;
      plugCount[i] = mine.length;
    });
  });
  return {
    lo: Number.isFinite(lo) ? lo : 0,
    n,
    up: u,
    forward: f,
    across: x,
    line,
    pairStart,
    upper: Uint32Array.from(upper),
    lower: Uint32Array.from(lower),
    data: new Float32Array((n + 1) * 4),
    moves: new Float64Array(n * 6),
    values: new Float64Array(PAIRS_PER_COLUMN * 2),
    plugColumn,
    plugFraction,
    plugCount,
  };
}

/**
 * mouthEdges (studio mouthFill.ts:294-337), with reusable scratch and vertex DELTAS in pair order.
 *
 * @param s The reconstructed sheet.
 * @param upperDelta Upper vertex moves, xyz per pair, character space.
 * @param lowerDelta Lower vertex moves, xyz per pair, character space.
 * @returns The same frame data array, updated in place without allocations.
 */
export function updateMouthOpening(
  s: MouthOpeningSheet,
  upperDelta: ArrayLike<number>,
  lowerDelta: ArrayLike<number>,
): Float32Array {
  const { n, moves, data, values } = s;
  moves.fill(NaN);
  data.fill(0);
  data[0] = s.lo;
  data[1] = n;
  let first = -1,
    last = -1;
  for (let k = 0; k < n; k++) {
    const a = s.pairStart[k],
      b = s.pairStart[k + 1],
      count = b - a;
    if (!count || Number.isNaN(s.line[k * 3])) continue;
    for (let c = 0; c < 6; c++) {
      for (let i = a; i < b; i++) {
        const v = c % 3;
        const z =
          0.5 * (upperDelta[i * 3 + v] + (c < 3 ? lowerDelta[i * 3 + v] : -lowerDelta[i * 3 + v]));
        // insertion sort into preallocated scratch (at most 16 pairs)
        let j = i - a;
        while (j > 0 && values[j - 1] > z) {
          values[j] = values[j - 1];
          j--;
        }
        values[j] = z;
      }
      const mid = count >> 1;
      moves[k * 6 + c] = count & 1 ? values[mid] : 0.5 * (values[mid - 1] + values[mid]);
    }
    if (first < 0) first = k;
    last = k;
  }
  const taperWidth = Math.max(1, TAPER * (last - first));
  for (let k = first; k >= 0 && k <= last; k++) {
    if (Number.isNaN(s.line[k * 3])) continue;
    let mu = 0,
      mf = 0,
      hu = 0,
      hf = 0,
      tw = 0;
    for (let i = Math.max(first, k - REACH); i <= Math.min(last, k + REACH); i++) {
      if (Number.isNaN(moves[i * 6])) continue;
      const w = REACH + 1 - Math.abs(i - k);
      mu += w * dot(moves, i * 6, s.up);
      mf += w * dot(moves, i * 6, s.forward);
      hu += w * dot(moves, i * 6 + 3, s.up);
      hf += w * dot(moves, i * 6 + 3, s.forward);
      tw += w;
    }
    if (!tw) continue;
    mu /= tw;
    mf /= tw;
    hu /= tw;
    hf /= tw;
    const a = Math.min(1, Math.max(0, (Math.min(k - first, last - k) + 0.5) / taperWidth));
    const taper = hu > 0 ? a * a * (3 - 2 * a) : 0;
    const h = dot(s.line, k * 3, s.up) + mu,
      f = dot(s.line, k * 3, s.forward) + mf;
    const at = (k + 1) * 4;
    data[at] = h + taper * hu;
    data[at + 1] = h - taper * hu;
    data[at + 2] = f + taper * hf;
    data[at + 3] = f - taper * hf;
  }
  return data;
}
