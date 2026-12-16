/**
 * Which level of detail each leaf of a streaming place shows: finest near the camera, coarser far,
 * within a budget of gaussians.
 *
 * A port of PlayCanvas 2.22.2's "distance" mode, the behaviour SuperSplat's viewer streams with
 * (`scene/gsplat-unified/gsplat-lod-table.js`, `gsplat-octree-instance.js` `evaluateNodeCoverage`,
 * `gsplat-budget-balancer.js`):
 *
 * - every leaf starts at its cheapest level, and each step to a finer level is an upgrade with a
 *   cost (the extra gaussians) and a ratio (the error it removes per gaussian, where a level's error
 *   is the gaussians the finer levels have and it lacks, weighted 9x per level coarser);
 * - a leaf's coverage is 1 / distance^2 from the camera to its box (the distance stretched up to
 *   `behindPenalty` times for a leaf behind the camera, and scaled by the field of view);
 * - upgrades are bought in order of coverage x ratio until the next one does not fit the budget.
 *
 * PlayCanvas orders upgrades through value buckets; this keeps an exact heap, which buys the same
 * upgrades up to the buckets' rounding.
 */
import type { PlaceIndex } from './placeIndex.js';

/** Each level's error weight grows by this factor squared per level (PlayCanvas's `DISTANCE_BAND_MULTIPLIER`). */
const DISTANCE_BAND_MULTIPLIER = 3;
/** The field of view coverage is measured against: tan(22.5 degrees). */
const REF_TAN_HALF_FOV = Math.tan((22.5 * Math.PI) / 180);

/**
 * The field-of-view factor of {@link LodView}: `min(tan(vfov / 2), tan(hfov / 2)) / tan(22.5 degrees)`.
 *
 * @param verticalFovDegrees The camera's vertical field of view.
 * @param aspect Width over height.
 * @returns The factor (1 for a 45 degree view that is at least as wide as tall).
 */
export function fovScaleOf(verticalFovDegrees: number, aspect: number): number {
  const tanV = Math.tan((verticalFovDegrees * Math.PI) / 360);
  return Math.min(tanV, tanV * aspect) / REF_TAN_HALF_FOV;
}

/** A leaf's upgrade chain between two levels of the range. */
export interface LodTable {
  /** The finest level the table may choose. */
  readonly rangeMin: number;
  /** The coarsest level the table may choose. */
  readonly rangeMax: number;
  /** Per leaf: where it starts (its cheapest level; -1 when it has nothing in range). */
  readonly startLod: Int16Array;
  /** Per leaf: the gaussians its start costs. */
  readonly startCount: Int32Array;
  /** Per leaf: its first upgrade's index; one more entry closes the last leaf. */
  readonly firstUpgrade: Int32Array;
  /** Per upgrade: the level it moves to. */
  readonly upgradeToLod: Int16Array;
  /** Per upgrade: the gaussians it adds. */
  readonly upgradeCost: Int32Array;
  /** Per upgrade: error removed per gaussian added (the best reachable from here, so the chain never rises). */
  readonly upgradeRatio: Float32Array;
  /** Gaussians when every leaf is at its start. */
  readonly totalStartCount: number;
  /** Gaussians when every leaf is at its finest. */
  readonly totalFinestCount: number;
}

/**
 * Build the upgrade chains for levels `rangeMin` (finest allowed) to `rangeMax` (coarsest allowed).
 *
 * @param index The place.
 * @param rangeMin The finest level allowed.
 * @param rangeMax The coarsest level allowed.
 * @returns The table.
 */
export function buildLodTable(index: PlaceIndex, rangeMin: number, rangeMax: number): LodTable {
  const levels = index.levels;
  const lo = Math.max(0, Math.min(rangeMin, levels - 1));
  const hi = Math.max(lo, Math.min(rangeMax, levels - 1));
  const n = index.leafCount;
  const span = hi - lo + 1;
  const startLod = new Int16Array(n);
  const startCount = new Int32Array(n);
  const firstUpgrade = new Int32Array(n + 1);
  const maxUpgrades = n * Math.max(0, span - 1) + n;
  const upgradeToLod = new Int16Array(maxUpgrades);
  const upgradeCost = new Int32Array(maxUpgrades);
  const upgradeRatio = new Float32Array(maxUpgrades);
  const scratch = new Int16Array(span + 1);
  const err = new Float64Array(hi + 2);
  const bandWeight = new Float64Array(hi + 2);
  for (let lod = 1; lod <= hi + 1; lod += 1) {
    bandWeight[lod] = Math.pow(DISTANCE_BAND_MULTIPLIER, 2 * (lod - 1));
  }
  const count = (leaf: number, lod: number): number =>
    lod < levels ? index.sliceCount[leaf * levels + lod] : 0;

  let upgrades = 0;
  let totalStart = 0;
  let totalFinest = 0;
  for (let leaf = 0; leaf < n; leaf += 1) {
    firstUpgrade[leaf] = upgrades;
    let coarsestData = -1;
    for (let lod = hi; lod >= lo; lod -= 1) {
      if (count(leaf, lod) > 0) {
        coarsestData = lod;
        break;
      }
    }
    // A leaf with no data at the coarse end may show nothing there: an "empty" level costing 0.
    const emptyLod = coarsestData >= 0 && coarsestData < hi ? coarsestData + 1 : -1;

    let finerCount = -1;
    let e = 0;
    for (let lod = lo; lod <= hi; lod += 1) {
      const c = count(leaf, lod);
      if (c <= 0) continue;
      if (finerCount >= 0) e += Math.max(finerCount - c, 1) * bandWeight[lod];
      err[lod] = e;
      finerCount = c;
    }
    if (emptyLod >= 0) err[emptyLod] = e + Math.max(finerCount, 1) * bandWeight[emptyLod];

    // Candidates by cost (gaussians), cheapest first; equal cost: lower error first.
    let candidates = 0;
    for (let lod = hi; lod >= lo; lod -= 1) {
      if (count(leaf, lod) <= 0 && lod !== emptyLod) continue;
      let j = candidates;
      candidates += 1;
      while (j > 0) {
        const prev = scratch[j - 1];
        const cp = count(leaf, prev);
        const cl = count(leaf, lod);
        if (cp < cl || (cp === cl && err[prev] <= err[lod])) break;
        scratch[j] = prev;
        j -= 1;
      }
      scratch[j] = lod;
    }
    // The frontier: only levels that lower the error as they cost more.
    let frontier = 0;
    let best = Infinity;
    for (let i = 0; i < candidates; i += 1) {
      const lod = scratch[i];
      if (err[lod] < best) {
        best = err[lod];
        scratch[frontier] = lod;
        frontier += 1;
      }
    }
    if (frontier === 0) {
      startLod[leaf] = -1;
      startCount[leaf] = 0;
      continue;
    }
    const start = scratch[0];
    startLod[leaf] = start;
    startCount[leaf] = count(leaf, start);
    totalStart += count(leaf, start);
    totalFinest += count(leaf, scratch[frontier - 1]);
    for (let i = 1; i < frontier; i += 1) {
      const coarse = scratch[i - 1];
      const fine = scratch[i];
      let ratio = 0;
      for (let j = i; j < frontier; j += 1) {
        const reach = scratch[j];
        const r = (err[coarse] - err[reach]) / (count(leaf, reach) - count(leaf, coarse));
        if (r > ratio) ratio = r;
      }
      upgradeToLod[upgrades] = fine;
      upgradeCost[upgrades] = count(leaf, fine) - count(leaf, coarse);
      upgradeRatio[upgrades] = ratio;
      upgrades += 1;
    }
  }
  firstUpgrade[n] = upgrades;
  return {
    rangeMin: lo,
    rangeMax: hi,
    startLod,
    startCount,
    firstUpgrade,
    upgradeToLod: upgradeToLod.slice(0, upgrades),
    upgradeCost: upgradeCost.slice(0, upgrades),
    upgradeRatio: upgradeRatio.slice(0, upgrades),
    totalStartCount: totalStart,
    totalFinestCount: totalFinest,
  };
}

/** The camera, in the place's own space, for {@link leafCoverage}. */
export interface LodView {
  /** Camera position. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Camera forward, unit length. */
  readonly fx: number;
  readonly fy: number;
  readonly fz: number;
  /**
   * `min(tan(vertical fov / 2), tan(horizontal fov / 2)) / tan(22.5 degrees)`: a wider view sees a
   * leaf smaller, so it counts as further.
   */
  readonly fovScale: number;
  /** A leaf straight behind the camera counts this many times as far (1 = no penalty). SuperSplat: 5. */
  readonly behindPenalty: number;
  /** World units per place unit (the place's scale). */
  readonly scale: number;
}

/**
 * How much each leaf matters from this view: `1 / distance^2`, the distance to the leaf's box,
 * stretched for leaves behind the camera and by the field of view.
 *
 * @param index The place.
 * @param view The camera in the place's space.
 * @param out Per leaf, written.
 * @param distanceOut Per leaf, the adjusted distance (world units), written when given.
 * @returns `out`.
 */
export function leafCoverage(
  index: PlaceIndex,
  view: LodView,
  out: Float32Array,
  distanceOut?: Float32Array,
): Float32Array {
  const b = index.bounds;
  const { x: px, y: py, z: pz, fx, fy, fz, behindPenalty, fovScale, scale } = view;
  for (let leaf = 0; leaf < index.leafCount; leaf += 1) {
    const k = leaf * 6;
    const qx = Math.min(Math.max(px, b[k]), b[k + 3]);
    const qy = Math.min(Math.max(py, b[k + 1]), b[k + 4]);
    const qz = Math.min(Math.max(pz, b[k + 2]), b[k + 5]);
    const dx = qx - px;
    const dy = qy - py;
    const dz = qz - pz;
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    let penalty = 1;
    if (behindPenalty > 1 && distance > 0.01) {
      const along = (fx * dx + fy * dy + fz * dz) / distance;
      if (along < 0) penalty = 1 + -along * (behindPenalty - 1);
    }
    const world = Math.max(distance * penalty * fovScale * scale, 1e-6);
    out[leaf] = Math.max(1 / (world * world), 1e-12);
    if (distanceOut !== undefined) distanceOut[leaf] = world;
  }
  return out;
}

/** Scratch for {@link chooseLevels}: a max-heap of (value, leaf) and each leaf's place in its chain. */
export interface LodHeap {
  /** Values. */
  readonly values: Float64Array;
  /** Leaves. */
  readonly leaves: Int32Array;
  /** Per leaf, the index of its next upgrade. */
  readonly next: Int32Array;
}

/**
 * A heap big enough for `leaves` entries.
 *
 * @param leaves Leaves in the place.
 * @returns The heap's storage.
 */
export function createLodHeap(leaves: number): LodHeap {
  const size = Math.max(1, leaves);
  return {
    values: new Float64Array(size),
    leaves: new Int32Array(size),
    next: new Int32Array(size),
  };
}

/**
 * Choose each leaf's level: start cheap, buy upgrades by coverage x ratio until the next does not fit.
 *
 * @param table From {@link buildLodTable}.
 * @param coverage From {@link leafCoverage}.
 * @param budget Gaussians allowed.
 * @param out Per leaf, the chosen level (-1 for nothing), written.
 * @param heap Scratch from {@link createLodHeap} (no allocation per call).
 * @returns The gaussians the choice costs.
 */
export function chooseLevels(
  table: LodTable,
  coverage: Float32Array,
  budget: number,
  out: Int16Array,
  heap: LodHeap,
): number {
  const n = table.startLod.length;
  const { startLod, startCount, firstUpgrade, upgradeToLod, upgradeCost, upgradeRatio } = table;
  // Everything fits: every leaf at its finest. Nothing fits: every leaf at its start.
  if (table.totalFinestCount <= budget || table.totalStartCount >= budget) {
    const finest = table.totalFinestCount <= budget;
    for (let leaf = 0; leaf < n; leaf += 1) {
      const end = firstUpgrade[leaf + 1];
      out[leaf] = finest && end > firstUpgrade[leaf] ? upgradeToLod[end - 1] : startLod[leaf];
    }
    return finest ? table.totalFinestCount : table.totalStartCount;
  }

  // Each leaf's position in its chain is kept in `pending` (the next upgrade's index).
  const values = heap.values;
  const leaves = heap.leaves;
  let size = 0;
  const push = (value: number, leaf: number): void => {
    let i = size;
    size += 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (values[parent] >= value) break;
      values[i] = values[parent];
      leaves[i] = leaves[parent];
      i = parent;
    }
    values[i] = value;
    leaves[i] = leaf;
  };
  const pop = (): number => {
    const top = leaves[0];
    size -= 1;
    const lastValue = values[size];
    const lastLeaf = leaves[size];
    let i = 0;
    for (;;) {
      const left = i * 2 + 1;
      if (left >= size) break;
      const right = left + 1;
      const child = right < size && values[right] > values[left] ? right : left;
      if (values[child] <= lastValue) break;
      values[i] = values[child];
      leaves[i] = leaves[child];
      i = child;
    }
    values[i] = lastValue;
    leaves[i] = lastLeaf;
    return top;
  };

  const next = heap.next;
  let spent = 0;
  for (let leaf = 0; leaf < n; leaf += 1) {
    out[leaf] = startLod[leaf];
    if (startLod[leaf] < 0) continue;
    spent += startCount[leaf];
    const first = firstUpgrade[leaf];
    next[leaf] = first;
    if (first < firstUpgrade[leaf + 1]) push(coverage[leaf] * upgradeRatio[first], leaf);
  }
  while (size > 0) {
    const value = values[0];
    const leaf = pop();
    const k = next[leaf];
    const cost = upgradeCost[k];
    if (spent + cost > budget) break;
    spent += cost;
    out[leaf] = upgradeToLod[k];
    const k2 = k + 1;
    if (k2 < firstUpgrade[leaf + 1]) {
      next[leaf] = k2;
      // never above the value just spent (PlayCanvas pushes into the same bucket or a lower one)
      push(Math.min(value, coverage[leaf] * upgradeRatio[k2]), leaf);
    }
  }
  return spent;
}
