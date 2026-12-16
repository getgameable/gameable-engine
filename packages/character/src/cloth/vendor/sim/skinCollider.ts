/**
 * Collision against the skinned body mesh itself, instead of a capsule proxy.
 *
 * Every generated character already has a skinned mesh, so colliding with its posed
 * vertices needs no per-character fitting: whatever the proportions, the collider is the
 * body. The surface is represented by its VERTICES and their normals, nothing else:
 *
 *   once per frame   SkinGrid.nearest()   each cloth particle -> its nearest skin vertex within reach,
 *                                         searched in LAST frame's pose (see below)
 *   once per frame   SkinGrid.build()     re-pose, then uniform grid (counting sort) over the vertices
 *   every substep    querySkin()          that vertex's tangent plane is the surface:
 *                                         d = dot(p - v, n), pushed out along n if d < clearance,
 *                                         with v slid from last frame's position to this frame's
 *
 * Two things only a skinned mesh offers, and both matter on a moving body:
 *
 * - Vertex identity survives the pose change. The nearest vertex is picked while the
 *   particle and the skin are both still where they were at the end of last frame (the
 *   particle was outside then), and that same vertex's plane is used after the body has
 *   moved. A knee that swings 5 cm into a trouser leg in one frame pushes the cloth
 *   forward; picking against the new pose finds a vertex on the BACK of the knee for a
 *   particle the knee has overtaken, and pushes the cloth out the wrong side.
 * - The vertex slides across the substeps instead of jumping. Contact displacement is
 *   velocity in PBD, so a 5 cm jump in substep 1 would launch the cloth at 6x the limb's
 *   real speed.
 *
 * The tangent plane extends past its vertex, so the gaps between vertices on flat or
 * convex areas are covered (on a convex patch the planes even sit a hair outside the
 * faceted surface, which is the conservative side). Concave creases — armpit, crotch, the
 * small of the back — are where capsules fail, and they come out right here because the
 * real vertices are there. A particle deep inside (tunnelled) is still pushed out along
 * the normal of the vertex it is nearest to; the normal is never flipped.
 *
 * No three.js and no DOM, same discipline as pbd.ts: typed arrays only, and nothing is
 * allocated per frame unless the posed body outgrows the grid it had.
 */

/** Posed skin as the collider sees it: world positions and unit normals, 3 floats each. */
export interface SkinSurface {
  /** This frame's posed positions. */
  readonly positions: Float32Array;
  /**
   * Last frame's posed positions (the same array when the skin is not moving). The solver
   * slides each vertex from here to `positions` across the substeps, so a limb sweeping
   * 8 cm in a frame pushes the cloth 8/substeps cm per substep — the body's real speed —
   * instead of 8 cm in the first substep, which PBD turns into a 30 m/s fling.
   */
  readonly previous: Float32Array;
  readonly normals: Float32Array;
  readonly count: number;
}

/** Result of querySkin, reused (same shape as pbd's SurfaceHit). */
export interface SkinHit { nx: number; ny: number; nz: number; dist: number }
const _hit: SkinHit = { nx: 0, ny: 1, nz: 0, dist: Infinity };

/**
 * Signed distance from a point to the tangent plane of skin vertex `v`, plus that
 * plane's normal. Negative is inside. No clamp and no flip: a particle 5 cm inside after
 * tunnelling gets d = -0.05 and is pushed out along the same outward normal.
 *
 * `t` in [0, 1] places the vertex between last frame's pose (0) and this frame's (1);
 * the solver passes (substep + 1) / substeps. The normal is this frame's.
 */
export function querySkin(px: number, py: number, pz: number, surf: SkinSurface, v: number, t = 1): SkinHit {
  const v3 = v * 3;
  const P = surf.positions, Q = surf.previous, N = surf.normals;
  const mx = P[v3] - Q[v3], my = P[v3 + 1] - Q[v3 + 1], mz = P[v3 + 2] - Q[v3 + 2];
  const vx = Q[v3] + t * mx, vy = Q[v3 + 1] + t * my, vz = Q[v3 + 2] + t * mz;
  const nx = N[v3], ny = N[v3 + 1], nz = N[v3 + 2];
  _hit.nx = nx; _hit.ny = ny; _hit.nz = nz;
  _hit.dist = (px - vx) * nx + (py - vy) * ny + (pz - vz) * nz;
  return _hit;
}

/**
 * Uniform grid over the posed skin vertices, rebuilt every frame by a counting sort
 * (two passes over the vertices, no comparisons). The bounds follow the pose, so the
 * grid only grows its buffers when a pose needs more cells than any pose before it.
 */
export class SkinGrid implements SkinSurface {
  readonly cell: number;
  private readonly inv: number;
  positions: Float32Array = new Float32Array(0);
  previous: Float32Array = new Float32Array(0);
  normals: Float32Array = new Float32Array(0);
  count = 0;

  private minX = 0; private minY = 0; private minZ = 0;
  private maxX = 0; private maxY = 0; private maxZ = 0;
  private nx = 0; private ny = 0; private nz = 0;
  /** cellStart[c]..cellStart[c+1] indexes `items` for cell c. */
  private cellStart: Int32Array = new Int32Array(1);
  private items: Int32Array = new Int32Array(0);
  private vertexCell: Int32Array = new Int32Array(0);

  /** Wall-clock ms of the last build(). */
  ms = 0;

  constructor(cell = 0.04) {
    this.cell = cell;
    this.inv = 1 / cell;
  }

  /** Bin this frame's posed vertices. `surf`'s arrays are referenced, not copied. */
  build(surf: SkinSurface): void {
    const t0 = performance.now();
    this.positions = surf.positions;
    this.previous = surf.previous;
    this.normals = surf.normals;
    const n = (this.count = surf.count);
    const P = surf.positions;
    if (this.items.length < n) { this.items = new Int32Array(n); this.vertexCell = new Int32Array(n); }

    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < n * 3; i += 3) {
      const x = P[i], y = P[i + 1], z = P[i + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    if (n === 0) { x0 = y0 = z0 = x1 = y1 = z1 = 0; }
    // A diverged cloth (a layer surface) can hand over NaN or kilometre-wide bounds: bin nothing rather than
    // allocate a grid the size of the bounds. The caller sees count 0 (nothing to collide with) this frame.
    const span = Math.max(x1 - x0, y1 - y0, z1 - z0);
    if (!Number.isFinite(span) || span > 20) {
      this.count = 0;
      this.ms = performance.now() - t0;
      return;
    }
    this.minX = x0; this.minY = y0; this.minZ = z0;
    this.maxX = x1; this.maxY = y1; this.maxZ = z1;
    const inv = this.inv;
    const gx = (this.nx = Math.floor((x1 - x0) * inv) + 1);
    const gy = (this.ny = Math.floor((y1 - y0) * inv) + 1);
    const gz = (this.nz = Math.floor((z1 - z0) * inv) + 1);
    const cells = gx * gy * gz;
    if (this.cellStart.length < cells + 1) this.cellStart = new Int32Array(Math.ceil((cells + 1) * 1.25));

    const start = this.cellStart, vc = this.vertexCell, items = this.items;
    start.fill(0, 0, cells + 1);
    for (let v = 0; v < n; v++) {
      const v3 = v * 3;
      const c = (Math.floor((P[v3] - x0) * inv) * gy + Math.floor((P[v3 + 1] - y0) * inv)) * gz
        + Math.floor((P[v3 + 2] - z0) * inv);
      vc[v] = c;
      start[c]++;
    }
    // Running END of each cell, then fill backwards: afterwards start[c] is the cell's start.
    let run = 0;
    for (let c = 0; c < cells; c++) { run += start[c]; start[c] = run; }
    start[cells] = run;
    for (let v = n - 1; v >= 0; v--) items[--start[vc[v]]] = v;
    this.ms = performance.now() - t0;
  }

  /**
   * Nearest skin vertex to a point within `reach`, or -1. Searches shells of cells
   * outwards (Chebyshev rings) and stops as soon as the best hit is closer than the radius
   * the rings searched so far are guaranteed to cover, so a particle lying on the skin
   * usually costs only the 27 cells around it.
   */
  nearest(px: number, py: number, pz: number, reach: number, skip: Uint8Array | null = null): number {
    if (this.count === 0) return -1;
    // Further than `reach` from the grid's box: nothing can be in range.
    if (px < this.minX - reach || px > this.maxX + reach || py < this.minY - reach || py > this.maxY + reach ||
        pz < this.minZ - reach || pz > this.maxZ + reach) return -1;
    const inv = this.inv, P = this.positions, start = this.cellStart, items = this.items;
    const gx = this.nx, gy = this.ny, gz = this.nz;
    const cx = Math.floor((px - this.minX) * inv), cy = Math.floor((py - this.minY) * inv), cz = Math.floor((pz - this.minZ) * inv);
    const maxR = Math.ceil(reach * inv);
    let best = -1, bestD2 = reach * reach;

    for (let r = 0; r <= maxR; r++) {
      const i0 = Math.max(0, cx - r), i1 = Math.min(gx - 1, cx + r);
      const j0 = Math.max(0, cy - r), j1 = Math.min(gy - 1, cy + r);
      for (let i = i0; i <= i1; i++) {
        const edgeI = i === cx - r || i === cx + r;
        for (let j = j0; j <= j1; j++) {
          // Inside the ring's i/j extent only the two k faces belong to this shell.
          const edge = edgeI || j === cy - r || j === cy + r;
          const kStep = edge ? 1 : 2 * r;
          const base = (i * gy + j) * gz;
          for (let k = cz - r; k <= cz + r; k += kStep) {
            if (k < 0 || k >= gz) continue;
            const c = base + k;
            const e = start[c + 1];
            for (let s = start[c]; s < e; s++) {
              const v = items[s], v3 = v * 3;
              if (skip && skip[v]) continue;
              const dx = P[v3] - px, dy = P[v3 + 1] - py, dz = P[v3 + 2] - pz;
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 < bestD2) { bestD2 = d2; best = v; }
            }
          }
        }
      }
      // After ring r every point within r cells of the particle has been seen.
      const covered = r * this.cell;
      if (best >= 0 && bestD2 <= covered * covered) break;
    }
    return best;
  }
}

/**
 * The k nearest vertices to a point within `reach` (brute force over the grid's cells in rings, like `nearest`),
 * written to `outIdx[0..k)` (-1 past the end) with their distances; returns how many were found. Used once, at
 * dressing, to record a particle's rest distance to every skin plane it may be assigned to later.
 */
export function kNearest(grid: SkinGrid, px: number, py: number, pz: number, k: number, reach: number, outIdx: Int32Array, outDist: Float32Array): number {
  const P = grid.positions, n = grid.count;
  const bestD = new Float64Array(k).fill(reach * reach);
  const bestI = new Int32Array(k).fill(-1);
  for (let v = 0; v < n; v++) {
    const v3 = v * 3;
    const dx = P[v3] - px, dy = P[v3 + 1] - py, dz = P[v3 + 2] - pz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= bestD[k - 1]) continue;
    let j = k - 1;
    while (j > 0 && bestD[j - 1] > d2) { bestD[j] = bestD[j - 1]; bestI[j] = bestI[j - 1]; j--; }
    bestD[j] = d2; bestI[j] = v;
  }
  let found = 0;
  for (let j = 0; j < k; j++) { outIdx[j] = bestI[j]; outDist[j] = bestI[j] >= 0 ? Math.sqrt(bestD[j]) : Infinity; if (bestI[j] >= 0) found++; }
  return found;
}

/**
 * Broadphase for one garment: every free particle's nearest skin vertex within `reach`
 * (-1 if none, and -1 for pinned particles, which collision never moves anyway).
 */
export function assignNearest(
  grid: SkinGrid, pos: Float32Array, invMass: Float32Array, count: number, reach: number, out: Int32Array,
): void {
  for (let i = 0; i < count; i++) {
    if (invMass[i] === 0) { out[i] = -1; continue; }
    const i3 = i * 3;
    out[i] = grid.nearest(pos[i3], pos[i3 + 1], pos[i3 + 2], reach);
  }
}

/**
 * A garment's own posed surface as a collider for the garment layered over it (a shirt over shorts): its particle
 * positions, last frame's, and its vertex normals turned to point AWAY from the body (a cloth mesh's winding says
 * nothing about which side is out, so each vertex's sign is fixed once, at dressing, against the skin normal of its
 * nearest skin vertex). Binned by a SkinGrid exactly like the skin, and queried with querySkin.
 */
export class ClothSurface implements SkinSurface {
  readonly count: number;
  readonly positions: Float32Array;
  readonly previous: Float32Array;
  readonly normals: Float32Array;
  private readonly sign: Int8Array;

  constructor(count: number) {
    this.count = count;
    this.positions = new Float32Array(count * 3);
    this.previous = new Float32Array(count * 3);
    this.normals = new Float32Array(count * 3);
    this.sign = new Int8Array(count).fill(1);
  }

  /** The outward signs as fixed by orient(), and setting them from a saved copy. */
  signs(): Int8Array { return this.sign; }
  setSigns(s: ArrayLike<number>): void { this.sign.set(s); }

  /** Before the under-garment steps: its current positions become `previous`. */
  beginFrame(pos: Float32Array): void { this.previous.set(pos); }

  /** After it stepped and its mesh normals were rebuilt. */
  endFrame(pos: Float32Array, meshNormals: ArrayLike<number>): void {
    this.positions.set(pos);
    const N = this.normals, S = this.sign;
    for (let v = 0; v < this.count; v++) {
      const s = S[v], v3 = v * 3;
      N[v3] = meshNormals[v3] * s; N[v3 + 1] = meshNormals[v3 + 1] * s; N[v3 + 2] = meshNormals[v3 + 2] * s;
    }
  }

  /** Fix each vertex's outward sign against the skin (call with the dressed cloth and the posed skin). Returns how many flipped. */
  orient(pos: Float32Array, meshNormals: ArrayLike<number>, skin: SkinGrid, reach = 0.3): number {
    let flipped = 0;
    for (let v = 0; v < this.count; v++) {
      const v3 = v * 3;
      const s = skin.nearest(pos[v3], pos[v3 + 1], pos[v3 + 2], reach);
      let out = 1;
      if (s >= 0) {
        const n = skin.normals, s3 = s * 3;
        out = meshNormals[v3] * n[s3] + meshNormals[v3 + 1] * n[s3 + 1] + meshNormals[v3 + 2] * n[s3 + 2] >= 0 ? 1 : -1;
      }
      this.sign[v] = out;
      if (out < 0) flipped++;
    }
    this.beginFrame(pos);
    this.endFrame(pos, meshNormals);
    return flipped;
  }
}
