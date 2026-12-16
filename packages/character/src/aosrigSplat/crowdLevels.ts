/**
 * A crowd's detail levels, worked out once in the page when a character joins a crowd (`gameable/three`'s
 * `createCrowd`), from the character's own points: no step in the pipeline, nothing stored with the character.
 *
 * A copy at level L draws the first ceil(n / 2^L) points of an ORDER of its character's points (per chunk). The order:
 * - points covered from outside go first: a trained character holds many points under its skin and cloth, dark and
 *   drawn but hidden by the surface in front. Each point's share seen is what the points in front of it along its rest
 *   normal (past its own surface's thickness) let through. A covered point kept at a far level shows through as a
 *   dark speck; so they are the first left out, and they never colour a patch.
 * - then every first part is spread evenly: in every neighbourhood about one point in 2^L is kept, with no clumps and no
 *   gaps (weighted sample elimination, Yuksel 2015, once per halving; distances in each point's own neighbourhood's
 *   spacing, so the face keeps its share of points as it has more of them).
 * Each point left out at a level goes to its nearest kept point on the same side of the surface (by the rest normals:
 * the front and the back of an arm are never given to each other), so each kept point stands for a patch of the
 * surface, the patches of one level made of whole patches of the level below.
 *
 * Per kept point and level, an entry ({@link CROWD_ENTRY_WORDS}): its patch summed (weights: opacity times area times
 * share seen): the patch's centre, spread (the points' own covariances and their places about the centre), colour and
 * depth (-ln(1 - opacity) times area times share seen, which adds up over a patch as see-through does over layers);
 * and the point's gaps: the mean of d d^T over its 6 nearest seen neighbours of the level. The card draws a kept point
 * with its spread its own (`'own'`) or its patch's (`'merged'`), grown by its gaps times one reach, and with the
 * opacity its patch's depth gives over its drawn size (`boundSplatNode.ts`).
 *
 * The words are appended to the chunk's `aux` at `at` ({@link crowdLevelWords}): a header (the chunk's points, the words
 * an entry, and where each level's entries start), the order (the chunk's row of each place), then each level's entries.
 */

/** Words a kept point's entry holds for one level. */
export const CROWD_ENTRY_WORDS = 20;

/** Levels the words hold (level 0 is the character itself; 1 to 9 thinner). Matches `CROWD_LEVELS`. */
export const CROWD_LEVEL_COUNT = 10;

/** The header's words: the chunk's points, the words an entry, then each level's first entry word (level 0 unused). */
export const CROWD_LEVEL_HEADER_WORDS = 2 + CROWD_LEVEL_COUNT;

/** A chunk's points as the levels read them. */
export interface CrowdLevelPoints {
  readonly count: number;
  /** Centres at rest, xyz a point. */
  readonly center: Float32Array;
  /** Rest covariances, six a point: xx, xy, xz, yy, yz, zz. */
  readonly covariance: Float32Array;
  /** Base colour and opacity, four a point. */
  readonly color: Float32Array;
  /** Rest normals, xyz a point (0, 0, 0 for none). */
  readonly normal: Float32Array;
  /** 1 for a point drawn only by a pose correction (left out of every patch, and out of every level but 0). */
  readonly correction: Uint8Array;
}

/**
 * Take a chunk's points from its float records (the bound layout's nine vec4s or the compact layout's six).
 *
 * @param floats The chunk's float records.
 * @param count Its points.
 * @param compact True for the compact layout (rest normal in the sixth vec4), false for the bound layout (the normal in
 *   the w lanes of the seventh, eighth and ninth vec4s).
 * @returns The points.
 */
export function crowdLevelPoints(
  floats: Float32Array,
  count: number,
  compact: boolean,
): CrowdLevelPoints {
  const stride = (compact ? 6 : 9) * 4;
  const center = new Float32Array(count * 3);
  const covariance = new Float32Array(count * 6);
  const color = new Float32Array(count * 4);
  const normal = new Float32Array(count * 3);
  const correction = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const f = i * stride;
    center[i * 3] = floats[f];
    center[i * 3 + 1] = floats[f + 1];
    center[i * 3 + 2] = floats[f + 2];
    // covA = (xx, xy, xz, yy), covB = (yz, zz, slot, flag)
    covariance[i * 6] = floats[f + 4];
    covariance[i * 6 + 1] = floats[f + 5];
    covariance[i * 6 + 2] = floats[f + 6];
    covariance[i * 6 + 3] = floats[f + 7];
    covariance[i * 6 + 4] = floats[f + 8];
    covariance[i * 6 + 5] = floats[f + 9];
    correction[i] = floats[f + 11] > 0.5 ? 1 : 0;
    for (let k = 0; k < 4; k++) color[i * 4 + k] = floats[f + 12 + k];
    if (compact) {
      normal[i * 3] = floats[f + 20];
      normal[i * 3 + 1] = floats[f + 21];
      normal[i * 3 + 2] = floats[f + 22];
    } else {
      normal[i * 3] = floats[f + 27];
      normal[i * 3 + 1] = floats[f + 31];
      normal[i * 3 + 2] = floats[f + 35];
    }
  }
  return { count, center, covariance, color, normal, correction };
}

/** Points kept at level L of a chunk of n: the first ceil(n / 2^L) of its order. */
export function crowdLevelKept(n: number, level: number): number {
  return Math.ceil(n / 2 ** level);
}

/**
 * Work out a chunk's levels (see the top of this file): its order and each level's entries, as words to append to its
 * `aux` at `at`. Everything it uses is inside it, so its own text runs in a worker ({@link createCrowdLevelPool}).
 *
 * @param points The chunk's points.
 * @param at Where the words will start in the chunk's `aux` (word index): the header's places are absolute.
 * @returns The words.
 */
export function crowdLevelCore(points: CrowdLevelPoints, at: number): Uint32Array {
  // CROWD_ENTRY_WORDS, CROWD_LEVEL_COUNT, CROWD_LEVEL_HEADER_WORDS (this function's text runs alone in a worker)
  const ENTRY = 20;
  const LEVELS = 10;
  const HEADER = 12;

  /**
   * A static k-d tree over some of the points (leaves of up to 8), for the nearest and the within-a-radius questions. It
   * keeps its own copy of their places in its leaves' order, so a question reads memory in runs.
   */
  class Tree {
    readonly ids: Uint32Array;
    private readonly at: Float32Array;
    private readonly lo: Uint32Array;
    private readonly hi: Uint32Array;
    private readonly axis: Uint8Array;
    private readonly split: Float32Array;
    private readonly left: Int32Array;
    private readonly right: Int32Array;
    private nodes = 0;
    private readonly stack: Int32Array;
    private readonly stackD: Float64Array;
    /** The last `within`'s answer: its points and their squared distances. */
    foundIds: Uint32Array = new Uint32Array(64);
    foundD2: Float64Array = new Float64Array(64);

    constructor(ids: Uint32Array, pos: Float32Array) {
      this.ids = ids;
      const most = Math.max(1, Math.ceil(ids.length / 2) + 2);
      this.lo = new Uint32Array(most);
      this.hi = new Uint32Array(most);
      this.axis = new Uint8Array(most);
      this.split = new Float32Array(most);
      this.left = new Int32Array(most).fill(-1);
      this.right = new Int32Array(most).fill(-1);
      this.stack = new Int32Array(256);
      this.stackD = new Float64Array(256);
      if (ids.length > 0) this.build(pos);
      this.at = new Float32Array(ids.length * 3);
      for (let k = 0; k < ids.length; k++) {
        const p = ids[k] * 3;
        this.at[k * 3] = pos[p];
        this.at[k * 3 + 1] = pos[p + 1];
        this.at[k * 3 + 2] = pos[p + 2];
      }
    }

    private build(pos: Float32Array): void {
      const { ids } = this;
      const todo: number[] = [this.make(0, ids.length)];
      while (todo.length > 0) {
        const node = todo.pop() as number;
        const lo = this.lo[node];
        const hi = this.hi[node];
        if (hi - lo <= 8) continue;
        let min0 = Infinity,
          min1 = Infinity,
          min2 = Infinity,
          max0 = -Infinity,
          max1 = -Infinity,
          max2 = -Infinity;
        for (let k = lo; k < hi; k++) {
          const p = ids[k] * 3;
          const x = pos[p],
            y = pos[p + 1],
            z = pos[p + 2];
          if (x < min0) min0 = x;
          if (x > max0) max0 = x;
          if (y < min1) min1 = y;
          if (y > max1) max1 = y;
          if (z < min2) min2 = z;
          if (z > max2) max2 = z;
        }
        const ex = max0 - min0,
          ey = max1 - min1,
          ez = max2 - min2;
        const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
        const mid = (lo + hi) >> 1;
        this.select(pos, lo, hi - 1, mid, axis);
        this.axis[node] = axis;
        this.split[node] = pos[ids[mid] * 3 + axis];
        const l = this.make(lo, mid);
        const r = this.make(mid, hi);
        this.left[node] = l;
        this.right[node] = r;
        todo.push(l, r);
      }
    }

    private make(lo: number, hi: number): number {
      const node = this.nodes++;
      this.lo[node] = lo;
      this.hi[node] = hi;
      return node;
    }

    /** Put the k-th smallest (by the axis) at k, the smaller before it, the larger after (Wirth's select). */
    private select(pos: Float32Array, lo: number, hi: number, k: number, axis: number): void {
      const { ids } = this;
      while (hi > lo) {
        const pivot = pos[ids[(lo + hi) >> 1] * 3 + axis];
        let i = lo,
          j = hi;
        while (i <= j) {
          while (pos[ids[i] * 3 + axis] < pivot) i++;
          while (pos[ids[j] * 3 + axis] > pivot) j--;
          if (i <= j) {
            const t = ids[i];
            ids[i] = ids[j];
            ids[j] = t;
            i++;
            j--;
          }
        }
        if (k <= j) hi = j;
        else if (k >= i) lo = i;
        else return;
      }
    }

    /**
     * Every point within `radius` of (x, y, z), into `foundIds` and `foundD2` (in no order).
     *
     * @returns How many.
     */
    within(x: number, y: number, z: number, radius: number): number {
      if (this.nodes === 0) return 0;
      const { ids, at, stack } = this;
      const r2 = radius * radius;
      let found = 0;
      let top = 0;
      stack[top++] = 0;
      while (top > 0) {
        const node = stack[--top];
        const l = this.left[node];
        if (l < 0) {
          for (let k = this.lo[node]; k < this.hi[node]; k++) {
            const dx = at[k * 3] - x,
              dy = at[k * 3 + 1] - y,
              dz = at[k * 3 + 2] - z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 > r2) continue;
            if (found === this.foundIds.length) {
              const ids2 = new Uint32Array(found * 2);
              ids2.set(this.foundIds);
              this.foundIds = ids2;
              const d22 = new Float64Array(found * 2);
              d22.set(this.foundD2);
              this.foundD2 = d22;
            }
            this.foundIds[found] = ids[k];
            this.foundD2[found++] = d2;
          }
          continue;
        }
        const a = this.axis[node];
        const d = (a === 0 ? x : a === 1 ? y : z) - this.split[node];
        const near = d < 0 ? l : this.right[node];
        const far = d < 0 ? this.right[node] : l;
        if (d * d <= r2) stack[top++] = far;
        stack[top++] = near;
      }
      return found;
    }

    /**
     * The `k` nearest points to (x, y, z), nearest first, into `outIds` and `outD2`.
     *
     * @returns How many were found (fewer than `k` only in a smaller tree).
     */
    nearest(x: number, y: number, z: number, k: number, outIds: Uint32Array, outD2: Float64Array): number {
      if (this.nodes === 0) return 0;
      const { ids, at, stack, stackD } = this;
      let found = 0;
      let worst = Infinity;
      let top = 0;
      stack[top] = 0;
      stackD[top++] = 0;
      while (top > 0) {
        top--;
        const node = stack[top];
        if (stackD[top] > worst) continue;
        const l = this.left[node];
        if (l < 0) {
          for (let q = this.lo[node]; q < this.hi[node]; q++) {
            const dx = at[q * 3] - x,
              dy = at[q * 3 + 1] - y,
              dz = at[q * 3 + 2] - z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (found === k && d2 >= worst) continue;
            let to = found < k ? found++ : k - 1;
            while (to > 0 && outD2[to - 1] > d2) {
              outD2[to] = outD2[to - 1];
              outIds[to] = outIds[to - 1];
              to--;
            }
            outD2[to] = d2;
            outIds[to] = ids[q];
            if (found === k) worst = outD2[k - 1];
          }
          continue;
        }
        const a = this.axis[node];
        const d = (a === 0 ? x : a === 1 ? y : z) - this.split[node];
        const near = d < 0 ? l : this.right[node];
        const far = d < 0 ? this.right[node] : l;
        stack[top] = far;
        stackD[top++] = d * d;
        stack[top] = near;
        stackD[top++] = 0;
      }
      return found;
    }
  }

  /** A max-heap of point weights with their places, for the elimination. */
  class Heap {
    private readonly heap: Uint32Array;
    private readonly where: Int32Array;
    private size = 0;
    constructor(
      private readonly weight: Float64Array,
      ids: ArrayLike<number>,
      n: number,
    ) {
      this.heap = new Uint32Array(ids.length);
      this.where = new Int32Array(n).fill(-1);
      for (let k = 0; k < ids.length; k++) {
        this.heap[k] = ids[k];
        this.where[ids[k]] = k;
      }
      this.size = ids.length;
      for (let k = (this.size >> 1) - 1; k >= 0; k--) this.down(k);
    }
    pop(): number {
      const top = this.heap[0];
      this.where[top] = -1;
      this.size--;
      if (this.size > 0) {
        this.heap[0] = this.heap[this.size];
        this.where[this.heap[0]] = 0;
        this.down(0);
      }
      return top;
    }
    /** The weight of `id` went down. */
    lowered(id: number): void {
      const k = this.where[id];
      if (k >= 0) this.down(k);
    }
    private down(k: number): void {
      const { heap, where, weight } = this;
      const id = heap[k];
      const w = weight[id];
      for (;;) {
        const l = 2 * k + 1;
        if (l >= this.size) break;
        const r = l + 1;
        const c = r < this.size && weight[heap[r]] > weight[heap[l]] ? r : l;
        if (weight[heap[c]] <= w) break;
        heap[k] = heap[c];
        where[heap[k]] = k;
        k = c;
      }
      heap[k] = id;
      where[id] = k;
    }
  }

  /** sqrt of the covariance's second invariant (xx yy - xy^2 + xx zz - xz^2 + yy zz - yz^2): the footprint's area, for a flat point its two sizes' product. */
  function footprint(c: ArrayLike<number>, at: number): number {
    const xx = c[at],
      xy = c[at + 1],
      xz = c[at + 2],
      yy = c[at + 3],
      yz = c[at + 4],
      zz = c[at + 5];
    return Math.sqrt(Math.max(0, xx * yy - xy * xy + xx * zz - xz * xz + yy * zz - yz * yz));
  }

  const n = points.count;
  const { center, covariance, color, normal, correction } = points;
  const kept = Array.from({ length: LEVELS }, (_, L) => Math.ceil(n / 2 ** L));
  // layout: header, order, then level 1..9 entries
  const orderAt = at + HEADER;
  const levelAt = new Array<number>(LEVELS).fill(0);
  let next = orderAt + n;
  for (let L = 1; L < LEVELS; L++) {
    levelAt[L] = next;
    next += kept[L] * ENTRY;
  }
  const words = new Uint32Array(next - at);
  const asFloat = new Float32Array(words.buffer);
  words[0] = n;
  words[1] = ENTRY;
  for (let L = 0; L < LEVELS; L++) words[2 + L] = levelAt[L];
  if (n === 0) return words;

  const sameSide = (i: number, j: number): boolean =>
    normal[i * 3] * normal[j * 3] + normal[i * 3 + 1] * normal[j * 3 + 1] + normal[i * 3 + 2] * normal[j * 3 + 2] >=
    0;

  // 1. Each point's spacing: the area a point has among its own side's 6 nearest, as a length.
  const all = new Uint32Array(n);
  for (let i = 0; i < n; i++) all[i] = i;
  const spacing = new Float64Array(n);
  const whole = new Tree(all.slice(), center);
  {
    const K = 10;
    const ids = new Uint32Array(K);
    const d2 = new Float64Array(K);
    for (let i = 0; i < n; i++) {
      const found = whole.nearest(center[i * 3], center[i * 3 + 1], center[i * 3 + 2], K, ids, d2);
      let same = 0;
      let far = 0;
      for (let q = 0; q < found && same < 6; q++) {
        if (ids[q] === i || !sameSide(i, ids[q])) continue;
        same++;
        far = d2[q];
      }
      if (same < 3) {
        // too few on its side nearby: all sides
        same = Math.max(1, found - 1);
        far = d2[found - 1] ?? 0;
      }
      spacing[i] = Math.sqrt((Math.PI * far) / same);
    }
    // a point alone (a speck far from the rest) or on top of others: held to a range about the middle
    const sorted = Float64Array.from(spacing).sort();
    const middle = sorted[n >> 1] || 1e-3;
    for (let i = 0; i < n; i++)
      spacing[i] = Math.min(5 * middle, Math.max(0.2 * middle, spacing[i] || middle));
  }

  // 2. Each point's share seen from outside: what the points in front of it (along its rest normal, past its own
  // surface's thickness) let through to it, each as a disc of its own size. A point under the skin or the cloth (a
  // trained character holds many: dark, drawn but covered) sees almost nothing; a point on the surface sees it all. A
  // point with no normal counts as seen.
  const seen = new Float64Array(n).fill(1);
  for (let i = 0; i < n; i++) {
    const nx = normal[i * 3],
      ny = normal[i * 3 + 1],
      nz = normal[i * 3 + 2];
    const length = Math.hypot(nx, ny, nz);
    if (length < 0.5) continue;
    const ux = nx / length,
      uy = ny / length,
      uz = nz / length;
    const reach = 5 * spacing[i];
    const skin = 0.5 * spacing[i];
    const x = center[i * 3],
      y = center[i * 3 + 1],
      z = center[i * 3 + 2];
    const found = whole.within(x, y, z, reach);
    const foundIds = whole.foundIds;
    const foundD2 = whole.foundD2;
    let through = 1;
    for (let q = 0; q < found; q++) {
      const j = foundIds[q];
      if (j === i || correction[j]) continue;
      const t = (center[j * 3] - x) * ux + (center[j * 3 + 1] - y) * uy + (center[j * 3 + 2] - z) * uz;
      if (t <= skin) continue;
      const side = Math.max(0, foundD2[q] - t * t);
      const size = 0.5 * (covariance[j * 6] + covariance[j * 6 + 3] + covariance[j * 6 + 5]) + 1e-12;
      const alpha = Math.min(0.999, Math.max(0, color[j * 4 + 3])) * Math.exp((-0.5 * side) / size);
      if (alpha > 0.005) through *= 1 - alpha;
    }
    seen[i] = through;
  }

  // 3. The patches' sums, each point its own to begin with, weighted by its opacity, its area and its share seen (f64:
  // the places' squares are near 1 m^2, the spreads 1e-5), and its depth: -ln(1 - opacity) times area times share
  // seen, which adds up over a patch as see-through does over layers.
  const W = new Float64Array(n);
  const S = new Float64Array(n * 3);
  const M = new Float64Array(n * 6);
  const C = new Float64Array(n * 3);
  const depth = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (correction[i]) continue;
    const area = footprint(covariance, i * 6);
    const o = Math.max(0, Math.min(0.995, color[i * 4 + 3]));
    const w = o * area * seen[i];
    const x = center[i * 3],
      y = center[i * 3 + 1],
      z = center[i * 3 + 2];
    W[i] = w;
    S[i * 3] = w * x;
    S[i * 3 + 1] = w * y;
    S[i * 3 + 2] = w * z;
    M[i * 6] = w * (covariance[i * 6] + x * x);
    M[i * 6 + 1] = w * (covariance[i * 6 + 1] + x * y);
    M[i * 6 + 2] = w * (covariance[i * 6 + 2] + x * z);
    M[i * 6 + 3] = w * (covariance[i * 6 + 3] + y * y);
    M[i * 6 + 4] = w * (covariance[i * 6 + 4] + y * z);
    M[i * 6 + 5] = w * (covariance[i * 6 + 5] + z * z);
    C[i * 3] = w * color[i * 4];
    C[i * 3 + 1] = w * color[i * 4 + 1];
    C[i * 3 + 2] = w * color[i * 4 + 2];
    depth[i] = -Math.log(1 - o) * area * seen[i];
  }

  // 4. Level by level: the level's points' neighbours (each pair once, by the nearer spacing of the two, same side
  // only), their entries (L >= 1), then the halving to the next level, each eliminated point's patch to its nearest kept
  // point on its side. The order: the last level's points first, then each halving's eliminated.
  const order = new Uint32Array(n);
  // each level's entries and kept points, by point (their ranks are known only once the order is whole)
  const levelEntries: Float32Array[] = [];
  const levelIds: Uint32Array[] = [];
  let alive = all;
  const weight = new Float64Array(n);
  const entry = new Float64Array(ENTRY);
  const inAlive = new Int32Array(n);
  const gone = new Uint8Array(n);
  const nearIds = new Uint32Array(6);
  const gapIds = new Uint32Array(16);
  const gapD2 = new Float64Array(16);
  for (let L = 0; L < LEVELS; L++) {
    const m = alive.length;
    const target = L + 1 < LEVELS ? kept[L + 1] : m;
    // Yuksel's radius for the next level's points over the patch's area (in units of the points' spacing, each point
    // one unit of area): r_max = sqrt(A / (2 sqrt 3 N)); with A = n and N = n / 2^(L+1).
    const rMax = Math.sqrt(2 ** (L + 1) / (2 * Math.sqrt(3)));
    const rMin = rMax * (1 - (kept[Math.min(L + 1, LEVELS - 1)] / Math.max(1, kept[L])) ** 1.5) * 0.65;
    const tree = new Tree(alive.slice(), center);
    const pairStart = new Uint32Array(m + 1);
    for (let k = 0; k < m; k++) inAlive[alive[k]] = k;
    let pairsI = new Uint32Array(m * 8);
    let pairsJ = new Uint32Array(m * 8);
    let pairsW = new Float64Array(m * 8);
    let pairsD = new Float32Array(m * 8);
    let pairs = 0;
    weight.fill(0);
    for (let k = 0; k < m; k++) {
      const i = alive[k];
      if (correction[i]) continue;
      const hi = spacing[i];
      const found = tree.within(center[i * 3], center[i * 3 + 1], center[i * 3 + 2], 2 * rMax * hi);
      const foundIds = tree.foundIds;
      const foundD2 = tree.foundD2;
      for (let q = 0; q < found; q++) {
        const j = foundIds[q];
        if (j <= i || correction[j] || !sameSide(i, j)) continue;
        const h = Math.min(hi, spacing[j]);
        const distance = Math.sqrt(foundD2[q]);
        const d = distance / h;
        if (d >= 2 * rMax) continue;
        const w1 = 1 - Math.max(d, rMin) / (2 * rMax);
        const w2 = w1 * w1;
        const w4 = w2 * w2;
        const w = w4 * w4;
        if (pairs === pairsI.length) {
          const grow = (a: Uint32Array) => {
            const b = new Uint32Array(a.length * 2);
            b.set(a);
            return b;
          };
          pairsI = grow(pairsI);
          pairsJ = grow(pairsJ);
          const grownW = new Float64Array(pairsW.length * 2);
          grownW.set(pairsW);
          pairsW = grownW;
          const grownD = new Float32Array(pairsD.length * 2);
          grownD.set(pairsD);
          pairsD = grownD;
        }
        pairsI[pairs] = i;
        pairsJ[pairs] = j;
        pairsD[pairs] = distance;
        pairsW[pairs++] = w;
        weight[i] += w;
        weight[j] += w;
      }
    }
    // the adjacency, both ways
    const degree = new Uint32Array(m);
    for (let p = 0; p < pairs; p++) {
      degree[inAlive[pairsI[p]]]++;
      degree[inAlive[pairsJ[p]]]++;
    }
    for (let k = 0; k < m; k++) pairStart[k + 1] = pairStart[k] + degree[k];
    const adj = new Uint32Array(pairStart[m]);
    const adjW = new Float64Array(pairStart[m]);
    const adjD = new Float32Array(pairStart[m]);
    const fill = pairStart.slice(0, m);
    for (let p = 0; p < pairs; p++) {
      const a = inAlive[pairsI[p]],
        b = inAlive[pairsJ[p]];
      adj[fill[a]] = pairsJ[p];
      adjD[fill[a]] = pairsD[p];
      adjW[fill[a]++] = pairsW[p];
      adj[fill[b]] = pairsI[p];
      adjD[fill[b]] = pairsD[p];
      adjW[fill[b]++] = pairsW[p];
    }

    // the level's entries (its points' patches are whole now), with each point's gaps to its nearest seen neighbours
    if (L >= 1) {
      const level = new Float32Array(m * ENTRY);
      for (let k = 0; k < m; k++) {
        const i = alive[k];
        // its 6 nearest of the level's points on its side that are seen (a covered point's gap is no gap in the
        // surface), from the level's own tree: never none while the level has any
        const found = tree.nearest(center[i * 3], center[i * 3 + 1], center[i * 3 + 2], 16, gapIds, gapD2);
        let near = 0;
        for (let q = 0; q < found && near < 6; q++) {
          const j = gapIds[q];
          if (j === i || correction[j] || seen[j] < 0.5 || !sameSide(i, j)) continue;
          nearIds[near++] = j;
        }
        writeEntry(i, near, entry);
        for (let c = 0; c < ENTRY; c++) level[k * ENTRY + c] = entry[c];
      }
      levelEntries[L] = level;
      levelIds[L] = alive;
    }
    if (L + 1 >= LEVELS) break;

    // the halving: a pose correction's point goes first, then the points covered from outside (the most covered
    // first), then by crowding
    for (let k = 0; k < m; k++) {
      const i = alive[k];
      if (correction[i]) weight[i] = Infinity;
      else if (seen[i] < 0.5) weight[i] += 1e6 * (1 - seen[i]);
    }
    const heap = new Heap(weight, alive, n);
    const out = m - target;
    // the eliminated, in their ranks [target, m): the first eliminated takes the last rank
    for (let e = 0; e < out; e++) {
      const i = heap.pop();
      gone[i] = 1;
      order[m - 1 - e] = i;
      const k = inAlive[i];
      for (let q = pairStart[k]; q < pairStart[k + 1]; q++) {
        const j = adj[q];
        if (gone[j]) continue;
        weight[j] -= adjW[q];
        heap.lowered(j);
      }
    }
    const survivors = new Uint32Array(target);
    let s = 0;
    for (let k = 0; k < m; k++) if (!gone[alive[k]]) survivors[s++] = alive[k];
    // each eliminated point's patch to its nearest survivor on its side: among its neighbours of this halving (all on
    // its side), or, when none of them stayed, the nearest on its side of the 12 nearest survivors (of any side if none)
    let nearTree: Tree | null = null;
    const ids = new Uint32Array(12);
    const d2 = new Float64Array(12);
    for (let e = target; e < m; e++) {
      const i = order[e];
      let parent = i;
      let best = Infinity;
      const k = inAlive[i];
      for (let q = pairStart[k]; q < pairStart[k + 1]; q++) {
        const j = adj[q];
        if (!gone[j] && adjD[q] < best) {
          best = adjD[q];
          parent = j;
        }
      }
      if (parent === i) {
        nearTree ??= new Tree(survivors.slice(), center);
        const found = nearTree.nearest(center[i * 3], center[i * 3 + 1], center[i * 3 + 2], 12, ids, d2);
        if (found > 0) parent = ids[0];
        for (let q = 0; q < found; q++)
          if (sameSide(i, ids[q])) {
            parent = ids[q];
            break;
          }
      }
      if (parent === i) continue;
      W[parent] += W[i];
      for (let c = 0; c < 3; c++) {
        S[parent * 3 + c] += S[i * 3 + c];
        C[parent * 3 + c] += C[i * 3 + c];
      }
      for (let c = 0; c < 6; c++) M[parent * 6 + c] += M[i * 6 + c];
      depth[parent] += depth[i];
    }
    alive = survivors;
  }
  // the last level's points take the first ranks
  order.set(alive, 0);

  // 5. Write the order and the entries by rank.
  const rank = new Int32Array(n).fill(-1);
  for (let r = 0; r < n; r++) {
    words[HEADER + r] = order[r];
    rank[order[r]] = r;
  }
  for (let L = 1; L < LEVELS; L++) {
    const ids = levelIds[L];
    const level = levelEntries[L];
    const base = levelAt[L] - at;
    for (let q = 0; q < ids.length; q++) {
      const to = base + rank[ids[q]] * ENTRY;
      const from = q * ENTRY;
      for (let c = 0; c < ENTRY; c++) asFloat[to + c] = level[from + c];
    }
  }
  return words;

  /**
   * A kept point's entry at its level (CROWD_ENTRY_WORDS): its patch's centre as an offset from the point's (0-2), the
   * patch's spread (3-8: xx, xy, xz, yy, yz, zz), the point's gaps (9-14: the mean of d d^T over its nearest seen
   * neighbours of the level), the patch's colour (15-17) and depth (18).
   */
  function writeEntry(k: number, near: number, out: Float64Array): void {
    out.fill(0);
    const x = center[k * 3],
      y = center[k * 3 + 1],
      z = center[k * 3 + 2];
    for (let q = 0; q < near; q++) {
      const j = nearIds[q];
      const dx = center[j * 3] - x,
        dy = center[j * 3 + 1] - y,
        dz = center[j * 3 + 2] - z;
      out[9] += dx * dx;
      out[10] += dx * dy;
      out[11] += dx * dz;
      out[12] += dy * dy;
      out[13] += dy * dz;
      out[14] += dz * dz;
    }
    if (near > 0) for (let c = 9; c < 15; c++) out[c] /= near;
    const w = W[k];
    if (w <= 0 || correction[k]) {
      // a patch with nothing seen (or a pose correction's point): the point as it is, its own depth
      for (let c = 0; c < 6; c++) out[3 + c] = covariance[k * 6 + c];
      for (let c = 0; c < 3; c++) out[15 + c] = color[k * 4 + c];
      const o = Math.max(0, Math.min(0.995, color[k * 4 + 3]));
      out[18] = -Math.log(1 - o) * footprint(covariance, k * 6);
      return;
    }
    const mx = S[k * 3] / w,
      my = S[k * 3 + 1] / w,
      mz = S[k * 3 + 2] / w;
    out[0] = mx - x;
    out[1] = my - y;
    out[2] = mz - z;
    out[3] = M[k * 6] / w - mx * mx;
    out[4] = M[k * 6 + 1] / w - mx * my;
    out[5] = M[k * 6 + 2] / w - mx * mz;
    out[6] = M[k * 6 + 3] / w - my * my;
    out[7] = M[k * 6 + 4] / w - my * mz;
    out[8] = M[k * 6 + 5] / w - mz * mz;
    // a patch along a line has no breadth: a hair of it, so the spread is never flat in two directions
    const tiny = 1e-12 + 1e-6 * (out[3] + out[6] + out[8]);
    out[3] += tiny;
    out[6] += tiny;
    out[8] += tiny;
    out[15] = C[k * 3] / w;
    out[16] = C[k * 3 + 1] / w;
    out[17] = C[k * 3 + 2] / w;
    out[18] = depth[k];
  }
}

/** How long a chunk's levels may take in a worker, queue included, before it is let go and worked out on the page. */
export const CROWD_LEVEL_TIMEOUT_MS = 60_000;

/** Workers that work out chunks' levels away from the page (`crowdLevelCore`'s own text in each). */
export interface CrowdLevelPool {
  /** The chunk's levels; its point arrays are transferred (unusable here after). */
  levels(points: CrowdLevelPoints, at: number): Promise<Uint32Array>;
  dispose(): void;
}

/** The worker's own code: answers each chunk with its words (`core` is crowdLevelCore). */
function crowdLevelWorkerMain(core: (points: unknown, at: number) => Uint32Array): void {
  const scope = self as unknown as {
    onmessage: ((e: MessageEvent) => void) | null;
    postMessage: (message: unknown, transfer?: Transferable[]) => void;
  };
  scope.onmessage = (e: MessageEvent) => {
    const { id, points, at } = e.data as { id: number; points: unknown; at: number };
    try {
      const words = core(points, at);
      scope.postMessage({ id, words }, [words.buffer]);
    } catch (error) {
      scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    }
  };
}

/**
 * A pool of workers for the levels, or null where the page cannot make them (the caller then works them out on the
 * page).
 *
 * @param size How many (default: the cores but two, at most 4, at least 1).
 * @returns The pool, or null.
 */
export function createCrowdLevelPool(size?: number): CrowdLevelPool | null {
  if (
    typeof Worker === 'undefined' ||
    typeof Blob === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  )
    return null;
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  const n = Math.max(1, Math.min(4, size ?? cores - 2));
  let url = '';
  const workers: Worker[] = [];
  try {
    const source = `(${crowdLevelWorkerMain.toString()})(${crowdLevelCore.toString()});`;
    url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    for (let k = 0; k < n; k++) workers.push(new Worker(url, { name: `crowd-levels-${String(k)}` }));
  } catch {
    for (const w of workers) w.terminate();
    if (url) URL.revokeObjectURL(url);
    return null;
  }
  const busy = workers.map(() => 0);
  const dead = workers.map(() => false);
  const waiting = new Map<
    number,
    { resolve: (w: Uint32Array) => void; reject: (e: Error) => void; k: number; timer: ReturnType<typeof setTimeout> }
  >();
  let next = 0;
  const fail = (k: number, why: string) => {
    if (dead[k]) return;
    dead[k] = true;
    workers[k].terminate();
    for (const [id, job] of waiting)
      if (job.k === k) {
        clearTimeout(job.timer);
        waiting.delete(id);
        job.reject(new Error(why));
      }
  };
  workers.forEach((worker, k) => {
    worker.onmessage = (e: MessageEvent) => {
      const { id, words, error } = e.data as { id: number; words?: Uint32Array; error?: string };
      const job = waiting.get(id);
      if (!job) return;
      clearTimeout(job.timer);
      waiting.delete(id);
      busy[k]--;
      if (words) job.resolve(words);
      else job.reject(new Error(error ?? 'crowd levels: no answer'));
    };
    worker.onerror = () => {
      fail(k, 'crowd levels: the worker failed');
    };
    worker.onmessageerror = () => {
      fail(k, 'crowd levels: the worker could not read a message');
    };
  });
  return {
    levels(points, at) {
      // the least busy worker still standing
      let k = -1;
      for (let q = 0; q < workers.length; q++)
        if (!dead[q] && (k < 0 || busy[q] < busy[k])) k = q;
      if (k < 0) return Promise.reject(new Error('crowd levels: no worker left'));
      const id = next++;
      busy[k]++;
      return new Promise<Uint32Array>((resolve, reject) => {
        const timer = setTimeout(() => {
          fail(k, 'crowd levels: the worker did not answer in time');
        }, CROWD_LEVEL_TIMEOUT_MS);
        waiting.set(id, { resolve, reject, k, timer });
        workers[k].postMessage({ id, points, at }, [
          points.center.buffer,
          points.covariance.buffer,
          points.color.buffer,
          points.normal.buffer,
          points.correction.buffer,
        ]);
      });
    },
    dispose() {
      for (const job of waiting.values()) {
        clearTimeout(job.timer);
        job.reject(new Error('crowd levels: the pool was let go'));
      }
      waiting.clear();
      for (const w of workers) w.terminate();
      URL.revokeObjectURL(url);
    },
  };
}

/** How long a chunk's levels took, and what they made. */
export interface CrowdLevelReport {
  /** Milliseconds from asking to the answer (in a worker when there is a pool, else on the page). */
  readonly ms: number;
  /** Words appended. */
  readonly words: number;
  /** True when a worker worked them out. */
  readonly worker: boolean;
}

/**
 * Work out a chunk's levels, in a worker of `pool` when there is one (the page keeps drawing meanwhile), else on the page.
 * A worker that fails hands the chunk back to the page.
 *
 * @param points The chunk's points (transferred to the worker when there is a pool).
 * @param at Where the words will start in the chunk's `aux` (word index).
 * @param pool The workers, or null.
 * @returns The words and the report.
 */
export async function crowdLevelWords(
  points: CrowdLevelPoints,
  at = 0,
  pool: CrowdLevelPool | null = null,
): Promise<{ words: Uint32Array; report: CrowdLevelReport }> {
  const t0 = performance.now();
  if (pool) {
    // a copy stays here for the page, should the worker fail
    const copy: CrowdLevelPoints = {
      count: points.count,
      center: points.center.slice(),
      covariance: points.covariance.slice(),
      color: points.color.slice(),
      normal: points.normal.slice(),
      correction: points.correction.slice(),
    };
    try {
      const words = await pool.levels(copy, at);
      return { words, report: { ms: performance.now() - t0, words: words.length, worker: true } };
    } catch {
      // worked out on the page below
    }
  }
  const words = crowdLevelCore(points, at);
  return { words, report: { ms: performance.now() - t0, words: words.length, worker: false } };
}
