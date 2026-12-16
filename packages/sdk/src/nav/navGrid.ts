import { requireRuntime } from '../state';
import type { CollisionLayers, QueryFilter, RayQuery } from '../types';
import { createFlowField } from './flowField';
import type { FlowField, NavGrid, NavGridOptions, NavPoint } from './types';

/**
 * Create a bounded heightfield with allocation-free navigation queries.
 *
 * @param options Bounds, agent dimensions and storage limits.
 * @returns An unbuilt navigation grid.
 * @example
 * ```ts
 * import { createNavGrid } from 'gameable';
 * const grid = createNavGrid({ min: [0, 0], max: [20, 20] });
 * grid.buildFlat();
 * const path = new Float32Array(256 * 3);
 * const count = grid.findPath(2, 2, 18, 18, path);
 * console.log(count);
 * ```
 */
export function createNavGrid(options: NavGridOptions): NavGrid {
  const minX = options.min[0],
    minZ = options.min[1];
  const maxX = options.max[0],
    maxZ = options.max[1];
  const size = options.cellSize ?? 0.5;
  const radius = options.agentRadius ?? 0.4;
  const climb = options.maxClimb ?? 0.4;
  const slope = options.maxSlope ?? 45;
  const minY = options.height?.[0] ?? -10,
    maxY = options.height?.[1] ?? 50;
  const maxPoints = options.maxPathPoints ?? 256;
  const maxAreas = options.maxCostAreas ?? 64;
  const maxNavigationLinks = options.maxLinks ?? 32;
  const maxObstacles = options.maxObstacles ?? 256;
  if (
    ![
      minX,
      minZ,
      maxX,
      maxZ,
      size,
      radius,
      climb,
      slope,
      minY,
      maxY,
      maxPoints,
      maxObstacles,
    ].every(Number.isFinite) ||
    !Number.isInteger(maxAreas) ||
    maxAreas < 0 ||
    maxAreas > 65535 ||
    !Number.isInteger(maxNavigationLinks) ||
    maxNavigationLinks < 0 ||
    maxNavigationLinks > 65535 ||
    minX >= maxX ||
    minZ >= maxZ ||
    minY >= maxY ||
    size <= 0 ||
    radius <= 0 ||
    climb <= 0 ||
    slope <= 0 ||
    slope > 90 ||
    maxPoints <= 0 ||
    maxObstacles <= 0 ||
    !Number.isInteger(maxPoints) ||
    !Number.isInteger(maxObstacles) ||
    maxObstacles > 65535
  ) {
    throw new Error(
      'Invalid NavGrid options: finite ordered bounds, positive dimensions and integer capacities (maxObstacles <= 65535) required',
    );
  }
  const cols = Math.ceil((maxX - minX) / size),
    rows = Math.ceil((maxZ - minZ) / size);
  const count = cols * rows;
  if (count > 512 * 512) throw new Error('NavGrid exceeds 512 * 512 cells');
  const cosine = Math.cos((slope * Math.PI) / 180);
  const heights = new Float32Array(count);
  heights.fill(NaN);
  const floor = new Uint8Array(count),
    blocked = new Uint8Array(count),
    obstacles = new Uint16Array(count);
  // Row-major neighbours: NW, N, NE, W, E, SW, S, SE.
  const neighbours = new Uint8Array(count);
  const offsets = new Int32Array([-cols - 1, -cols, -cols + 1, -1, 1, cols - 1, cols, cols + 1]);
  const cellCols = new Uint32Array(count),
    cellRows = new Uint32Array(count);
  // Read fractional centres directly: returning them from JS helpers boxes
  // HeapNumbers whenever V8 cannot inline those calls.
  const centersX = new Float64Array(count),
    centersZ = new Float64Array(count);
  const segment = new Float64Array(4);
  for (let r = 0, i = 0; r < rows; r += 1)
    for (let c = 0; c < cols; c += 1, i += 1) {
      cellCols[i] = c;
      cellRows[i] = r;
      centersX[i] = minX + (c + 0.5) * size;
      centersZ[i] = minZ + (r + 0.5) * size;
    }
  const erosion = new Float64Array(count);
  const rects = new Int32Array(maxObstacles * 4),
    bounds = new Float64Array(maxObstacles * 4),
    active = new Uint8Array(maxObstacles);
  const areaBounds = new Float64Array(maxAreas * 5);
  const areaActive = new Uint8Array(maxAreas);
  const multipliers = new Float64Array(count).fill(1);
  const navLinks = new Float64Array(maxNavigationLinks * 9);
  const linkActive = new Uint8Array(maxNavigationLinks);
  const linkCells = new Int32Array(maxNavigationLinks * 2);
  const parentLink = new Int32Array(count);
  const weighted = new Float64Array(count);
  const heap = new Int32Array(count);
  const heapIndex = new Int32Array(count);
  let heapLength = 0,
    areaCount = 0,
    linkCount = 0;
  const costs = new Int32Array(count),
    parents = new Int32Array(count),
    path = new Int32Array(count);
  // Cache the complete smoothed result so short output buffers do not truncate
  // a later query. Heights and topology edits both advance grid.revision.
  const cachedPath = new Float32Array(Math.min(maxPoints, count + maxNavigationLinks * 2) * 3);
  const cachedFlags = new Uint8Array(cachedPath.length / 3);
  let cachedStart = -1,
    cachedGoal = -1,
    cachedRevision = -1,
    cachedPoints = 0;
  // A consistent 5/7 heuristic changes f by at most 14 across an edge.
  // Intrusive lists support decrease-key without duplicate entries or allocation.
  const heuristicCount = 5 * Math.max(cols, rows) + 2 * Math.min(cols, rows) + 1;
  const stepCosts = new Int32Array([7, 5, 7, 5, 5, 7, 5, 7]);
  const astarBuckets = new Int32Array(16 * heuristicCount),
    bucketMin = new Int32Array(16),
    bucketSizes = new Int32Array(16);
  const buckets = new Int32Array(8),
    links = new Int32Array(count),
    previous = new Int32Array(count),
    scores = new Int32Array(count),
    heuristics = new Int32Array(count);
  let obstacleEnd = 0,
    flatBuilt = false;
  const layers: CollisionLayers = {
    defaultLayer: false,
    staticGeometry: true,
    player: false,
    enemy: false,
    projectile: false,
    pickup: false,
    trigger: false,
    character: false,
    debris: false,
    water: false,
    user0: false,
    user1: false,
    user2: false,
    user3: false,
    user4: false,
    user5: false,
  };
  const filter: QueryFilter = { layers, solidOnly: true };
  const rays: RayQuery[] = [];
  for (let c = 0; c < cols; c += 1)
    rays.push({
      origin: { x: minX + (c + 0.5) * size, y: maxY, z: minZ },
      direction: { x: 0, y: -1, z: 0 },
      maxDistance: maxY - minY,
      filter,
    });

  /**
   * @param x World x.
   * @param z World z.
   * @returns Cell index, or -1.
   */
  function cell(x: number, z: number): number {
    if (!(x >= minX && x < maxX && z >= minZ && z < maxZ)) return -1;
    // Bounds make both coordinates nonnegative and smaller than 512.
    return (((z - minZ) / size) | 0) * cols + (((x - minX) / size) | 0);
  }
  /**
   * @param i Cell.
   * @returns Whether this cell can be occupied.
   */
  function walkable(i: number): boolean {
    return i >= 0 && i < count && floor[i] === 1 && blocked[i] === 0 && obstacles[i] === 0;
  }
  /**
   * @param a Cell.
   * @param b Neighbour.
   * @returns Whether the floor edge is traversable.
   */
  function edge(a: number, b: number): boolean {
    return walkable(a) && walkable(b) && Math.abs(heights[a] - heights[b]) <= climb;
  }
  /**
   * Rebuild connectivity only where occupancy or neighbouring occupancy changed.
   *
   * @param minC First changed column, including the one-cell border.
   * @param minR First changed row, including the one-cell border.
   * @param maxC Last changed column.
   * @param maxR Last changed row.
   */
  function rebuildNeighbours(minC: number, minR: number, maxC: number, maxR: number): void {
    minC = Math.max(0, minC);
    minR = Math.max(0, minR);
    maxC = Math.min(cols - 1, maxC);
    maxR = Math.min(rows - 1, maxR);
    for (let r = minR; r <= maxR; r += 1) {
      for (let c = minC, i = r * cols + minC; c <= maxC; c += 1, i += 1) {
        let mask = 0;
        if (walkable(i)) {
          let k = 0;
          for (let dz = -1; dz <= 1; dz += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              if (dx === 0 && dz === 0) continue;
              const bit = 1 << k;
              const next = i + offsets[k];
              k += 1;
              if (c + dx < 0 || c + dx >= cols || r + dz < 0 || r + dz >= rows || !edge(i, next))
                continue;
              if (dx !== 0 && dz !== 0) {
                const p = i + dx,
                  q = i + dz * cols;
                if (!edge(i, p) || !edge(p, next) || !edge(i, q) || !edge(q, next)) continue;
              }
              mask |= bit;
            }
          }
        }
        neighbours[i] = mask;
      }
    }
  }
  /**
   * Conservative chessboard distance transform: never overestimates wall clearance.
   * Seeds lie half a cell from floor edges; diagonal propagation also costs one cell.
   *
   */
  function erode(): void {
    for (let i = 0; i < count; i += 1) {
      const c = cellCols[i],
        r = cellRows[i];
      let d = Math.min(c + 0.5, r + 0.5, (maxX - centersX[i]) / size, (maxZ - centersZ[i]) / size);
      if (!floor[i]) d = 0;
      for (let dz = -1; dz <= 1; dz += 1)
        for (let dx = -1; dx <= 1; dx += 1) {
          if (c + dx < 0 || c + dx >= cols || r + dz < 0 || r + dz >= rows) continue;
          const n = i + dz * cols + dx;
          if (!floor[n] || Math.abs(heights[i] - heights[n]) > climb) d = Math.min(d, 0.5);
        }
      erosion[i] = d;
    }
    for (let i = 0; i < count; i += 1) {
      const c = cellCols[i],
        r = cellRows[i];
      for (let dz = -1; dz <= 0; dz += 1)
        for (let dx = -1; dx <= 1; dx += 1) {
          if ((dz === 0 && dx >= 0) || c + dx < 0 || c + dx >= cols || r + dz < 0) continue;
          erosion[i] = Math.min(erosion[i], erosion[i + dz * cols + dx] + 1);
        }
    }
    for (let i = count - 1; i >= 0; i -= 1) {
      const c = cellCols[i],
        r = cellRows[i];
      for (let dz = 0; dz <= 1; dz += 1)
        for (let dx = -1; dx <= 1; dx += 1) {
          if ((dz === 0 && dx <= 0) || c + dx < 0 || c + dx >= cols || r + dz >= rows) continue;
          erosion[i] = Math.min(erosion[i], erosion[i + dz * cols + dx] + 1);
        }
      blocked[i] = erosion[i] * size < radius ? 1 : 0;
    }
    rebuildNeighbours(0, 0, cols - 1, rows - 1);
    grid.revision += 1;
  }
  /** Recompute max-overlap entry costs after an area edit. */
  function refreshAreas(): void {
    multipliers.fill(1);
    for (let a = 0; a < maxAreas; a++) {
      if (!areaActive[a]) continue;
      const k = a * 5;
      for (let i = 0; i < count; i++)
        if (
          centersX[i] >= areaBounds[k] &&
          centersX[i] <= areaBounds[k + 2] &&
          centersZ[i] >= areaBounds[k + 1] &&
          centersZ[i] <= areaBounds[k + 3]
        )
          multipliers[i] = Math.max(multipliers[i], areaBounds[k + 4]);
    }
    grid.revision++;
  }
  /**
   * Insert or decrease a cell in the reusable binary heap.
   *
   * @param i
   */
  function enqueue(i: number): void {
    let at = heapIndex[i];
    if (at < 0) at = heapLength++;
    while (at > 0) {
      const up = (at - 1) >> 1,
        other = heap[up];
      if (weighted[other] < weighted[i] || (weighted[other] === weighted[i] && other < i)) break;
      heap[at] = other;
      heapIndex[other] = at;
      at = up;
    }
    heap[at] = i;
    heapIndex[i] = at;
  }
  /** Pop the cheapest unsettled cell. */
  function dequeue(): number {
    const result = heap[0],
      last = heap[--heapLength];
    heapIndex[result] = -2;
    if (heapLength > 0) {
      let at = 0;
      while (at * 2 + 1 < heapLength) {
        let child = at * 2 + 1;
        if (
          child + 1 < heapLength &&
          (weighted[heap[child + 1]] < weighted[heap[child]] ||
            (weighted[heap[child + 1]] === weighted[heap[child]] && heap[child + 1] < heap[child]))
        )
          child++;
        const other = heap[child];
        if (
          weighted[last] < weighted[other] ||
          (weighted[last] === weighted[other] && last < other)
        )
          break;
        heap[at] = other;
        heapIndex[other] = at;
        at = child;
      }
      heap[at] = last;
      heapIndex[last] = at;
    }
    return result;
  }
  /**
   * Dijkstra handles arbitrary finite multipliers and nonlocal edges without an inadmissible heuristic.
   *
   * @param start
   * @param goal
   * @param distances
   * @param targets
   */
  function weightedSearch(
    start: number,
    goal: number,
    distances?: Float64Array,
    targets?: Int32Array,
  ): boolean {
    weighted.fill(Infinity);
    heapIndex.fill(-1);
    parentLink.fill(0);
    heapLength = 0;
    weighted[start] = 0;
    parents[start] = -1;
    enqueue(start);
    if (!distances) {
      for (let l = 0; l < maxNavigationLinks; l++) {
        if (!linkActive[l]) continue;
        const k = l * 9;
        linkCells[l * 2] = cell(navLinks[k], navLinks[k + 1]);
        linkCells[l * 2 + 1] = cell(navLinks[k + 2], navLinks[k + 3]);
      }
    }
    while (heapLength) {
      const current = dequeue();
      if (!distances && current === goal) return true;
      for (let k = 0; k < 8; k++) {
        if (!(neighbours[current] & (1 << k))) continue;
        const next = current + offsets[k];
        const cost = weighted[current] + stepCosts[k] * multipliers[distances ? current : next];
        if (cost >= weighted[next]) continue;
        weighted[next] = cost;
        parents[next] = current;
        parentLink[next] = 0;
        if (targets) targets[next] = current;
        enqueue(next);
      }
      if (distances) continue;
      for (let l = 0; l < maxNavigationLinks; l++) {
        if (!linkActive[l]) continue;
        const k = l * 9,
          a = linkCells[l * 2],
          b = linkCells[l * 2 + 1];
        if (!walkable(a) || !walkable(b)) continue;
        if (
          Math.hypot(centersX[a] - navLinks[k], centersZ[a] - navLinks[k + 1]) > navLinks[k + 6] ||
          Math.hypot(centersX[b] - navLinks[k + 2], centersZ[b] - navLinks[k + 3]) > navLinks[k + 6]
        )
          continue;
        const reverse = current === b && navLinks[k + 5] === 1;
        if (current !== a && !reverse) continue;
        const next = reverse ? a : b;
        const cost = weighted[current] + (navLinks[k + 4] * 5) / size;
        if (cost >= weighted[next]) continue;
        weighted[next] = cost;
        parents[next] = current;
        parentLink[next] = reverse ? -(l + 1) : l + 1;
        enqueue(next);
      }
    }
    if (distances) for (let i = 0; i < count; i++) distances[i] = weighted[i];
    return false;
  }
  /**
   * @param start First cell.
   * @param goal Goal cell.
   * @returns Whether the goal was reached.
   */
  function search(start: number, goal: number): boolean {
    if (areaCount || linkCount) return weightedSearch(start, goal);
    const g = costs,
      parent = parents;
    const heads = astarBuckets,
      nextLink = links,
      prevLink = previous;
    const minima = bucketMin,
      sizes = bucketSizes,
      stride = heuristicCount;
    const f = scores,
      h = heuristics,
      masks = neighbours,
      moves = offsets,
      steps = stepCosts;
    const columns = cellCols,
      rowIndices = cellRows;
    const goalC = columns[goal],
      goalR = rowIndices[goal];
    let dx = columns[start] - goalC,
      dz = rowIndices[start] - goalR;
    if (dx < 0) dx = -dx;
    if (dz < 0) dz = -dz;
    h[start] = dx > dz ? 5 * dx + 2 * dz : 5 * dz + 2 * dx;
    g.fill(0x7fffffff);
    heads.fill(-1);
    minima.fill(stride);
    sizes.fill(0);
    g[start] = 0;
    parent[start] = -1;
    let priority = h[start];
    f[start] = priority;
    heads[(priority & 15) * stride + priority] = start;
    minima[priority & 15] = priority;
    sizes[priority & 15] = 1;
    nextLink[start] = -1;
    prevLink[start] = -1;
    let pending = 1;
    while (pending > 0) {
      while (sizes[priority & 15] === 0) priority += 1;
      const ring = priority & 15,
        baseBucket = ring * stride;
      let low = minima[ring];
      while (heads[baseBucket + low] < 0) low += 1;
      minima[ring] = low;
      const bucket = baseBucket + low;
      sizes[ring] -= 1;
      let current = heads[bucket];
      // Preserve the old secondary ordering: lower heuristic, then cell index.
      for (let candidate = nextLink[current]; candidate >= 0; candidate = nextLink[candidate]) {
        if (candidate < current) current = candidate;
      }
      const before = prevLink[current],
        after = nextLink[current];
      if (before < 0) heads[bucket] = after;
      else nextLink[before] = after;
      if (after >= 0) prevLink[after] = before;
      pending -= 1;
      if (current === goal) return true;
      const mask = masks[current],
        base = g[current];
      g[current] = -1;
      for (let k = 0; k < 8; k += 1) {
        if (!(mask & (1 << k))) continue;
        const next = current + moves[k];
        const cost = base + steps[k],
          old = g[next];
        // Settled cells carry -1, which also fails this improvement test.
        if (cost >= old) continue;
        if (old !== 0x7fffffff) {
          const oldRing = f[next] & 15,
            oldBucket = oldRing * stride + h[next],
            before = prevLink[next],
            after = nextLink[next];
          sizes[oldRing] -= 1;
          if (before < 0) heads[oldBucket] = after;
          else nextLink[before] = after;
          if (after >= 0) prevLink[after] = before;
        } else {
          pending += 1;
          let dx = columns[next] - goalC,
            dz = rowIndices[next] - goalR;
          if (dx < 0) dx = -dx;
          if (dz < 0) dz = -dz;
          h[next] = dx > dz ? 5 * dx + 2 * dz : 5 * dz + 2 * dx;
        }
        g[next] = cost;
        parent[next] = current;
        const score = cost + h[next],
          ring = score & 15,
          slot = ring * stride + h[next],
          head = heads[slot];
        sizes[ring] += 1;
        if (h[next] < minima[ring]) minima[ring] = h[next];
        f[next] = score;
        prevLink[next] = -1;
        nextLink[next] = head;
        if (head >= 0) prevLink[head] = next;
        heads[slot] = next;
      }
    }
    return false;
  }
  /**
   * @param x World x.
   * @param z World z.
   * @returns Nearest walkable cell within four rings.
   */
  function nearest(x: number, z: number): number {
    if (!(x > -Infinity && x < Infinity && z > -Infinity && z < Infinity)) return -1;
    const c = Math.floor((x - minX) / size),
      r = Math.floor((z - minZ) / size);
    for (let ring = 0; ring <= 4; ring += 1) {
      let best = -1,
        distance = Infinity;
      for (let dz = -ring; dz <= ring; dz += 1)
        for (let dx = -ring; dx <= ring; dx += 1) {
          if (
            Math.max(Math.abs(dx), Math.abs(dz)) !== ring ||
            c + dx < 0 ||
            c + dx >= cols ||
            r + dz < 0 ||
            r + dz >= rows
          )
            continue;
          const i = (r + dz) * cols + c + dx;
          if (!walkable(i)) continue;
          const px = centersX[i] - x,
            pz = centersZ[i] - z,
            d = px * px + pz * pz;
          if (d < distance) {
            distance = d;
            best = i;
          }
        }
      if (best >= 0) return best;
    }
    return -1;
  }
  /**
   * @returns Whether the pooled segment avoids inflated obstacle rectangles.
   */
  function clearObstacles(): boolean {
    const ax = segment[0],
      az = segment[1],
      bx = segment[2],
      bz = segment[3];
    const dx = bx - ax,
      dz = bz - az;
    const rectangles = bounds,
      enabled = active,
      end = obstacleEnd;
    for (let id = 0; id < end; id += 1) {
      if (!enabled[id]) continue;
      const k = id * 4;
      let low = 0,
        high = 1;
      if (dx === 0) {
        if (ax < rectangles[k] || ax > rectangles[k + 2]) continue;
      } else {
        const a = (rectangles[k] - ax) / dx,
          b = (rectangles[k + 2] - ax) / dx;
        const enter = a < b ? a : b,
          leave = a > b ? a : b;
        if (enter > low) low = enter;
        if (leave < high) high = leave;
        if (low > high) continue;
      }
      if (dz === 0) {
        if (az < rectangles[k + 1] || az > rectangles[k + 3]) continue;
      } else {
        const a = (rectangles[k + 1] - az) / dz,
          b = (rectangles[k + 3] - az) / dz;
        const enter = a < b ? a : b,
          leave = a > b ? a : b;
        if (enter > low) low = enter;
        if (leave < high) high = leave;
      }
      if (low <= high) return false;
    }
    return true;
  }
  /**
   * @returns Supercover visibility for the pooled segment across connected floor.
   */
  function clearSegment(): boolean {
    const ax = segment[0],
      az = segment[1],
      bx = segment[2],
      bz = segment[3];
    const masks = neighbours,
      width = cols,
      cellSize = size,
      originX = minX,
      originZ = minZ;
    // Compute cell indices here rather than boxing pooled coordinates as JS
    // arguments to cell() when the helper cannot be inlined.
    if (
      !(ax >= originX && ax < maxX && az >= originZ && az < maxZ) ||
      !(bx >= originX && bx < maxX && bz >= originZ && bz < maxZ)
    )
      return false;
    let current = (((az - originZ) / cellSize) | 0) * width + (((ax - originX) / cellSize) | 0);
    const target = (((bz - originZ) / cellSize) | 0) * width + (((bx - originX) / cellSize) | 0);
    if (!walkable(current) || !walkable(target) || !clearObstacles()) return false;
    const startC = cellCols[current],
      startR = cellRows[current];
    const targetC = cellCols[target],
      targetR = cellRows[target];
    const dx = bx - ax,
      dz = bz - az,
      sx = dx > 0 ? 1 : -1,
      sz = dz > 0 ? 1 : -1;
    const tx = dx === 0 ? Infinity : cellSize / Math.abs(dx),
      tz = dz === 0 ? Infinity : cellSize / Math.abs(dz);
    let mx = dx === 0 ? Infinity : (originX + (startC + (sx > 0 ? 1 : 0)) * cellSize - ax) / dx;
    let mz = dz === 0 ? Infinity : (originZ + (startR + (sz > 0 ? 1 : 0)) * cellSize - az) / dz;
    while (current !== target) {
      let next: number;
      let bit: number;
      if (mx < mz) {
        next = current + sx;
        bit = sx > 0 ? 16 : 8;
        mx += tx;
      } else if (mz < mx) {
        next = current + sz * width;
        bit = sz > 0 ? 64 : 2;
        mz += tz;
      } else {
        next = current + sx + sz * width;
        bit = sz > 0 ? (sx > 0 ? 128 : 32) : sx > 0 ? 4 : 1;
        mx += tx;
        mz += tz;
      }
      if (!(masks[current] & bit)) return false;
      current = next;
    }
    // A line on a cell boundary touches the cells on both sides.
    if (dx === 0 && (ax - minX) / size === Math.floor((ax - minX) / size)) {
      const first = startR < targetR ? startR : targetR,
        last = startR > targetR ? startR : targetR;
      for (let r = first; r <= last; r += 1) {
        const i = r * width + targetC;
        if (targetC === 0 || !(masks[i] & 8) || (r > first && !(masks[i - 1] & 2))) return false;
      }
    }
    if (dz === 0 && (az - minZ) / size === Math.floor((az - minZ) / size)) {
      const first = startC < targetC ? startC : targetC,
        last = startC > targetC ? startC : targetC;
      for (let c = first; c <= last; c += 1) {
        const i = targetR * cols + c;
        if (i < width || !(masks[i] & 2) || (c > first && !(masks[i - width] & 8))) return false;
      }
    }
    return true;
  }
  const grid = {
    cols,
    rows,
    cellSize: size,
    agentRadius: radius,
    revision: 0,
    cell,
    walkable,
    neighbours,
    offsets,
    centersX,
    centersZ,
    /**
     * @param goal Goal cell.
     * @param distances Integration output.
     * @param targets Lowest-cost neighbour output.
     */
    integrate(goal: number, distances: Float64Array, targets: Int32Array): void {
      if (areaCount) {
        weightedSearch(goal, -1, distances, targets);
        return;
      }
      // With no obstacles a finite flat floor erodes to a rectangle. Its exact
      // 5/7 solution is octile distance, with a unique descending neighbour.
      if (flatBuilt && obstacleEnd === 0) {
        const columns = cellCols,
          rowIndices = cellRows,
          walls = blocked;
        const goalC = columns[goal],
          goalR = rowIndices[goal],
          width = cols,
          end = count;
        for (let i = 0; i < end; i += 1) {
          if (walls[i]) continue;
          let dx = goalC - columns[i],
            dz = goalR - rowIndices[i];
          const sx = dx > 0 ? 1 : dx < 0 ? -1 : 0;
          const sz = dz > 0 ? width : dz < 0 ? -width : 0;
          if (dx < 0) dx = -dx;
          if (dz < 0) dz = -dz;
          distances[i] = dx > dz ? 5 * dx + 2 * dz : 5 * dz + 2 * dx;
          if (i !== goal) targets[i] = i + sx + sz;
        }
        return;
      }
      const heads = buckets,
        nextLink = links,
        prevLink = previous;
      const masks = neighbours,
        width = cols;
      heads.fill(-1);
      distances[goal] = 0;
      heads[0] = goal;
      nextLink[goal] = -1;
      prevLink[goal] = -1;
      let pending = 1,
        priority = 0;
      while (pending > 0) {
        while (heads[priority & 7] < 0) priority += 1;
        const bucket = priority & 7,
          current = heads[bucket],
          after = nextLink[current];
        heads[bucket] = after;
        if (after >= 0) prevLink[after] = -1;
        pending -= 1;
        const distance = priority;
        const mask = masks[current],
          orthogonal = distance + 5,
          diagonal = distance + 7;
        let lowest = distance,
          best = -1;
        if (mask & 1) {
          const next = current + (-width - 1),
            old = distances[next];
          if (old < distance) {
            if (old < lowest) {
              lowest = old;
              best = next;
            }
          } else {
            const cost = diagonal;
            if (cost < old) {
              if (old !== Infinity) {
                const oldBucket = old & 7,
                  before = prevLink[next],
                  after = nextLink[next];
                if (before < 0) heads[oldBucket] = after;
                else nextLink[before] = after;
                if (after >= 0) prevLink[after] = before;
              } else pending += 1;
              distances[next] = cost;
              const slot = cost & 7,
                head = heads[slot];
              nextLink[next] = head;
              prevLink[next] = -1;
              if (head >= 0) prevLink[head] = next;
              heads[slot] = next;
            }
          }
        }
        if (mask & 2) {
          const next = current + -width,
            old = distances[next];
          if (old < distance) {
            if (old < lowest) {
              lowest = old;
              best = next;
            }
          } else {
            const cost = orthogonal;
            if (cost < old) {
              if (old !== Infinity) {
                const oldBucket = old & 7,
                  before = prevLink[next],
                  after = nextLink[next];
                if (before < 0) heads[oldBucket] = after;
                else nextLink[before] = after;
                if (after >= 0) prevLink[after] = before;
              } else pending += 1;
              distances[next] = cost;
              const slot = cost & 7,
                head = heads[slot];
              nextLink[next] = head;
              prevLink[next] = -1;
              if (head >= 0) prevLink[head] = next;
              heads[slot] = next;
            }
          }
        }
        if (mask & 4) {
          const next = current + (-width + 1),
            old = distances[next];
          if (old < distance) {
            if (old < lowest) {
              lowest = old;
              best = next;
            }
          } else {
            const cost = diagonal;
            if (cost < old) {
              if (old !== Infinity) {
                const oldBucket = old & 7,
                  before = prevLink[next],
                  after = nextLink[next];
                if (before < 0) heads[oldBucket] = after;
                else nextLink[before] = after;
                if (after >= 0) prevLink[after] = before;
              } else pending += 1;
              distances[next] = cost;
              const slot = cost & 7,
                head = heads[slot];
              nextLink[next] = head;
              prevLink[next] = -1;
              if (head >= 0) prevLink[head] = next;
              heads[slot] = next;
            }
          }
        }
        if (mask & 8) {
          const next = current + -1,
            old = distances[next];
          if (old < distance) {
            if (old < lowest) {
              lowest = old;
              best = next;
            }
          } else {
            const cost = orthogonal;
            if (cost < old) {
              if (old !== Infinity) {
                const oldBucket = old & 7,
                  before = prevLink[next],
                  after = nextLink[next];
                if (before < 0) heads[oldBucket] = after;
                else nextLink[before] = after;
                if (after >= 0) prevLink[after] = before;
              } else pending += 1;
              distances[next] = cost;
              const slot = cost & 7,
                head = heads[slot];
              nextLink[next] = head;
              prevLink[next] = -1;
              if (head >= 0) prevLink[head] = next;
              heads[slot] = next;
            }
          }
        }
        if (mask & 16) {
          const next = current + 1,
            old = distances[next];
          if (old < distance) {
            if (old < lowest) {
              lowest = old;
              best = next;
            }
          } else {
            const cost = orthogonal;
            if (cost < old) {
              if (old !== Infinity) {
                const oldBucket = old & 7,
                  before = prevLink[next],
                  after = nextLink[next];
                if (before < 0) heads[oldBucket] = after;
                else nextLink[before] = after;
                if (after >= 0) prevLink[after] = before;
              } else pending += 1;
              distances[next] = cost;
              const slot = cost & 7,
                head = heads[slot];
              nextLink[next] = head;
              prevLink[next] = -1;
              if (head >= 0) prevLink[head] = next;
              heads[slot] = next;
            }
          }
        }
        if (mask & 32) {
          const next = current + (width - 1),
            old = distances[next];
          if (old < distance) {
            if (old < lowest) {
              lowest = old;
              best = next;
            }
          } else {
            const cost = diagonal;
            if (cost < old) {
              if (old !== Infinity) {
                const oldBucket = old & 7,
                  before = prevLink[next],
                  after = nextLink[next];
                if (before < 0) heads[oldBucket] = after;
                else nextLink[before] = after;
                if (after >= 0) prevLink[after] = before;
              } else pending += 1;
              distances[next] = cost;
              const slot = cost & 7,
                head = heads[slot];
              nextLink[next] = head;
              prevLink[next] = -1;
              if (head >= 0) prevLink[head] = next;
              heads[slot] = next;
            }
          }
        }
        if (mask & 64) {
          const next = current + width,
            old = distances[next];
          if (old < distance) {
            if (old < lowest) {
              lowest = old;
              best = next;
            }
          } else {
            const cost = orthogonal;
            if (cost < old) {
              if (old !== Infinity) {
                const oldBucket = old & 7,
                  before = prevLink[next],
                  after = nextLink[next];
                if (before < 0) heads[oldBucket] = after;
                else nextLink[before] = after;
                if (after >= 0) prevLink[after] = before;
              } else pending += 1;
              distances[next] = cost;
              const slot = cost & 7,
                head = heads[slot];
              nextLink[next] = head;
              prevLink[next] = -1;
              if (head >= 0) prevLink[head] = next;
              heads[slot] = next;
            }
          }
        }
        if (mask & 128) {
          const next = current + (width + 1),
            old = distances[next];
          if (old < distance) {
            if (old < lowest) {
              best = next;
            }
          } else {
            const cost = diagonal;
            if (cost < old) {
              if (old !== Infinity) {
                const oldBucket = old & 7,
                  before = prevLink[next],
                  after = nextLink[next];
                if (before < 0) heads[oldBucket] = after;
                else nextLink[before] = after;
                if (after >= 0) prevLink[after] = before;
              } else pending += 1;
              distances[next] = cost;
              const slot = cost & 7,
                head = heads[slot];
              nextLink[next] = head;
              prevLink[next] = -1;
              if (head >= 0) prevLink[head] = next;
              heads[slot] = next;
            }
          }
        }
        targets[current] = best;
      }
    },
    /**
     * @param x World x.
     * @param z World z.
     * @returns Whether its cell is walkable.
     */
    isWalkable(x: number, z: number): boolean {
      return walkable(cell(x, z));
    },
    /**
     * @param x World x.
     * @param z World z.
     * @returns Floor height or NaN.
     */
    heightAt(x: number, z: number): number {
      const i = cell(x, z);
      return i < 0 ? NaN : heights[i];
    },
    /**
     * @param y Floor height.
     */
    buildFlat(y = 0): void {
      flatBuilt = Number.isFinite(Math.fround(y));
      heights.fill(y);
      floor.fill(1);
      erode();
    },
    /**
     * @param mask Physics layers, default static geometry.
     * @returns How many cells an agent may stand on; 0 when no floor was found.
     */
    buildFromPhysics(mask?: CollisionLayers): number {
      flatBuilt = false;
      filter.layers = mask ?? layers;
      const host = requireRuntime().host;
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) rays[c].origin.z = minZ + (r + 0.5) * size;
        const hits = host.raycastBatch(rays);
        for (let c = 0; c < cols; c += 1) {
          const i = r * cols + c,
            hit = hits[c];
          heights[i] = hit ? hit.point.y : NaN;
          floor[i] = hit && hit.normal.y >= cosine ? 1 : 0;
        }
      }
      erode();
      let standable = 0;
      for (let i = 0; i < count; i += 1) if (floor[i] === 1 && blocked[i] === 0) standable += 1;
      return standable;
    },
    /**
     * @param x Centre x.
     * @param z Centre z.
     * @param halfX Half width.
     * @param halfZ Half depth.
     * @returns Obstacle slot or -1.
     */
    addObstacle(x: number, z: number, halfX: number, halfZ: number): number {
      let id = 0;
      while (id < maxObstacles && active[id]) id += 1;
      if (id === maxObstacles) return -1;
      const k = id * 4;
      bounds[k] = x - halfX - radius;
      bounds[k + 1] = z - halfZ - radius;
      bounds[k + 2] = x + halfX + radius;
      bounds[k + 3] = z + halfZ + radius;
      rects[k] = Math.max(0, Math.ceil((bounds[k] - minX) / size - 0.5));
      rects[k + 1] = Math.max(0, Math.ceil((bounds[k + 1] - minZ) / size - 0.5));
      rects[k + 2] = Math.min(cols - 1, Math.floor((bounds[k + 2] - minX) / size - 0.5));
      rects[k + 3] = Math.min(rows - 1, Math.floor((bounds[k + 3] - minZ) / size - 0.5));
      active[id] = 1;
      obstacleEnd = Math.max(obstacleEnd, id + 1);
      for (let r = rects[k + 1]; r <= rects[k + 3]; r += 1)
        for (let c = rects[k]; c <= rects[k + 2]; c += 1) obstacles[r * cols + c] += 1;
      rebuildNeighbours(rects[k] - 1, rects[k + 1] - 1, rects[k + 2] + 1, rects[k + 3] + 1);
      grid.revision += 1;
      return id;
    },
    /**
     * @param id Obstacle slot.
     */
    removeObstacle(id: number): void {
      if (!(id >= 0 && id < maxObstacles) || id !== Math.floor(id) || !active[id]) return;
      const k = id * 4;
      active[id] = 0;
      while (obstacleEnd > 0 && !active[obstacleEnd - 1]) obstacleEnd -= 1;
      for (let r = rects[k + 1]; r <= rects[k + 3]; r += 1)
        for (let c = rects[k]; c <= rects[k + 2]; c += 1) obstacles[r * cols + c] -= 1;
      rebuildNeighbours(rects[k] - 1, rects[k + 1] - 1, rects[k + 2] + 1, rects[k + 3] + 1);
      grid.revision += 1;
    },
    addCostArea(x: number, z: number, halfX: number, halfZ: number, cost: number): number {
      if (
        !Number.isFinite(x) ||
        !Number.isFinite(z) ||
        !Number.isFinite(halfX) ||
        !Number.isFinite(halfZ) ||
        halfX < 0 ||
        halfZ < 0 ||
        !Number.isFinite(cost) ||
        cost < 1
      )
        return -1;
      let id = 0;
      while (id < maxAreas && areaActive[id]) id++;
      if (id === maxAreas) return -1;
      const k = id * 5;
      areaBounds[k] = x - halfX;
      areaBounds[k + 1] = z - halfZ;
      areaBounds[k + 2] = x + halfX;
      areaBounds[k + 3] = z + halfZ;
      areaBounds[k + 4] = cost;
      areaActive[id] = 1;
      areaCount++;
      refreshAreas();
      return id;
    },
    removeCostArea(id: number): void {
      if (!Number.isInteger(id) || id < 0 || id >= maxAreas || !areaActive[id]) return;
      areaActive[id] = 0;
      areaCount--;
      refreshAreas();
    },
    addLink(
      ax: number,
      az: number,
      bx: number,
      bz: number,
      options?: {
        bidirectional?: boolean;
        cost?: number;
        radius?: number;
        startY?: number;
        endY?: number;
      },
    ): number {
      const cost = options?.cost ?? Math.hypot(bx - ax, bz - az),
        reach = options?.radius ?? size;
      if (
        !Number.isFinite(ax) ||
        !Number.isFinite(az) ||
        !Number.isFinite(bx) ||
        !Number.isFinite(bz) ||
        !Number.isFinite(cost) ||
        cost < 0 ||
        !Number.isFinite(reach) ||
        reach < 0 ||
        (options?.startY !== undefined && !Number.isFinite(options.startY)) ||
        (options?.endY !== undefined && !Number.isFinite(options.endY))
      )
        return -1;
      let id = 0;
      while (id < maxNavigationLinks && linkActive[id]) id++;
      if (id === maxNavigationLinks) return -1;
      const k = id * 9;
      navLinks[k] = ax;
      navLinks[k + 1] = az;
      navLinks[k + 2] = bx;
      navLinks[k + 3] = bz;
      navLinks[k + 4] = cost;
      navLinks[k + 5] = options?.bidirectional === false ? 0 : 1;
      navLinks[k + 6] = reach;
      navLinks[k + 7] = options?.startY ?? NaN;
      navLinks[k + 8] = options?.endY ?? NaN;
      linkActive[id] = 1;
      linkCount++;
      grid.revision++;
      return id;
    },
    removeLink(id: number): void {
      if (!Number.isInteger(id) || id < 0 || id >= maxNavigationLinks || !linkActive[id]) return;
      linkActive[id] = 0;
      linkCount--;
      grid.revision++;
    },
    /**
     * @param x World x.
     * @param z World z.
     * @param out Receives a centre.
     * @returns Whether a cell was found.
     */
    nearestWalkable(x: number, z: number, out: NavPoint): boolean {
      const i = nearest(x, z);
      if (i < 0) return false;
      out.x = centersX[i];
      out.z = centersZ[i];
      return true;
    },
    /**
     * @param ax Start x.
     * @param az Start z.
     * @param bx End x.
     * @param bz End z.
     * @returns Supercover visibility across connected floor.
     */
    lineOfSight(ax: number, az: number, bx: number, bz: number): boolean {
      segment[0] = ax;
      segment[1] = az;
      segment[2] = bx;
      segment[3] = bz;
      return clearSegment();
    },
    /**
     * @param ax Start x.
     * @param az Start z.
     * @param bx Goal x.
     * @param bz Goal z.
     * @returns Whether reachable after snapping.
     */
    hasPath(ax: number, az: number, bx: number, bz: number): boolean {
      const a = nearest(ax, az),
        b = nearest(bx, bz);
      return a >= 0 && b >= 0 && search(a, b);
    },
    /**
     * @param ax Start x.
     * @param az Start z.
     * @param bx Goal x.
     * @param bz Goal z.
     * @param out Packed xyz output.
     * @param linkFlags
     * @returns Points written, or zero if unreachable.
     */
    findPath(
      ax: number,
      az: number,
      bx: number,
      bz: number,
      out: Float32Array,
      linkFlags?: Uint8Array,
    ): number {
      linkFlags?.fill(0);
      const start = nearest(ax, az),
        goal = nearest(bx, bz),
        limit = Math.min(
          maxPoints,
          Math.floor(out.length / 3),
          linkFlags ? linkFlags.length : maxPoints,
        );
      if (start < 0 || goal < 0 || limit === 0) return 0;
      if (start === cachedStart && goal === cachedGoal && grid.revision === cachedRevision) {
        let written = Math.min(cachedPoints, limit);
        if (cachedFlags[written - 1]) written--;
        if (linkFlags) for (let i = 0; i < written; i++) linkFlags[i] = cachedFlags[i];
        for (let i = 0; i < written * 3; i += 1) out[i] = cachedPath[i];
        return written;
      }
      if (!search(start, goal)) return 0;
      const capacity = cachedPath.length / 3;
      let length = 0,
        i = goal;
      while (i >= 0) {
        path[length] = i;
        length += 1;
        i = parents[i];
      }
      cachedFlags.fill(0);
      if (areaCount || linkCount) {
        let written = 0;
        for (let j = length - 1; j >= 0 && written < capacity; j--) {
          const p = path[j],
            link = parentLink[p];
          if (link) {
            if (written + 2 > capacity) break;
            const k = (Math.abs(link) - 1) * 9;
            const a = link > 0 ? k : k + 2,
              b = link > 0 ? k + 2 : k;
            cachedFlags[written] = 1;
            cachedPath[written * 3] = navLinks[a];
            cachedPath[written * 3 + 1] = Number.isNaN(navLinks[k + (link > 0 ? 7 : 8)])
              ? heights[parents[p]]
              : navLinks[k + (link > 0 ? 7 : 8)];
            cachedPath[written++ * 3 + 2] = navLinks[a + 1];
            cachedPath[written * 3] = navLinks[b];
            cachedPath[written * 3 + 1] = Number.isNaN(navLinks[k + (link > 0 ? 8 : 7)])
              ? heights[p]
              : navLinks[k + (link > 0 ? 8 : 7)];
            cachedPath[written++ * 3 + 2] = navLinks[b + 1];
            // Keep the landing cell centre as the next ordinary waypoint.
            if (written === capacity) break;
          }
          // Coalesce only collinear ordinary edges: this keeps the chosen entry
          // costs and never smooths across a costly region or a link boundary.
          if (
            !link &&
            j > 0 &&
            j < length - 1 &&
            !parentLink[path[j - 1]] &&
            path[j + 1] - p === p - path[j - 1]
          )
            continue;
          cachedPath[written * 3] = centersX[p];
          cachedPath[written * 3 + 1] = heights[p];
          cachedPath[written++ * 3 + 2] = centersZ[p];
        }
        cachedStart = start;
        cachedGoal = goal;
        cachedRevision = grid.revision;
        cachedPoints = written;
        let copied = Math.min(written, limit);
        if (cachedFlags[copied - 1]) copied--;
        for (let i = 0; i < copied * 3; i++) out[i] = cachedPath[i];
        if (linkFlags) for (let i = 0; i < copied; i++) linkFlags[i] = cachedFlags[i];
        return copied;
      }
      // The parent chain is reversed: walk from its start towards index zero.
      let anchor = length - 1,
        written = 1;
      cachedPath[0] = centersX[start];
      cachedPath[1] = heights[start];
      cachedPath[2] = centersZ[start];
      for (let k = anchor - 2; k >= 0 && written < capacity; k -= 1) {
        // Keep fractional coordinates in pooled storage across helper calls.
        segment[0] = centersX[path[anchor]];
        segment[1] = centersZ[path[anchor]];
        segment[2] = centersX[path[k]];
        segment[3] = centersZ[path[k]];
        if (clearSegment()) continue;
        const p = path[k + 1];
        cachedPath[written * 3] = centersX[p];
        cachedPath[written * 3 + 1] = heights[p];
        cachedPath[written * 3 + 2] = centersZ[p];
        written += 1;
        anchor = k + 1;
      }
      if (length > 1 && written < capacity) {
        cachedPath[written * 3] = centersX[goal];
        cachedPath[written * 3 + 1] = heights[goal];
        cachedPath[written * 3 + 2] = centersZ[goal];
        written += 1;
      }
      cachedStart = start;
      cachedGoal = goal;
      cachedRevision = grid.revision;
      cachedPoints = written;
      const copied = Math.min(written, limit);
      for (let i = 0; i < copied * 3; i += 1) out[i] = cachedPath[i];
      return copied;
    },
    /**
     * @returns A newly allocated field; construct during init.
     */
    createFlowField(): FlowField {
      return createFlowField(grid);
    },
  };
  return grid;
}
