/** Load-time rest-surface evidence, isolated from live skin visibility. */
import type { FaceSplats, MouthMesh } from './mouth.js';

/**
 * Rows hidden by the studio's five-view expected-depth surface test at rest.
 *
 * @param face Rest splats and shapes.
 * @param rest Head vertices.
 * @param mesh The bag and rim delimiting the candidate region.
 * @param up Head-up.
 * @param forward Face-forward.
 * @param plugs Plug row ids, excluded from the queried region.
 * @returns One byte per splat: 1 if in the mouth region and invisible from all five views.
 * @example
 * ```ts
 * const occluded = mouthRestOccluded(face, rest, mesh, [0, 1, 0], [0, 0, 1], plugRows);
 * if (occluded[row]) console.log('include this row in sheet-source evidence');
 * ```
 */
export function mouthRestOccluded(
  face: FaceSplats,
  rest: ArrayLike<number>,
  mesh: MouthMesh,
  up: readonly number[],
  forward: readonly number[],
  plugs: readonly number[],
): Uint8Array {
  const steps = restOccludedSteps(face, rest, mesh, up, forward, plugs);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/**
 * `mouthRestOccluded` in slices, `pause` awaited between them, so the page keeps drawing while a large
 * build's mouth is worked out (1.3 s of one main-thread task on a 641k-point build on a desk).
 * The same bytes as `mouthRestOccluded`.
 *
 * @param face Rest splats and shapes.
 * @param rest Head vertices.
 * @param mesh The bag and rim delimiting the candidate region.
 * @param up Head-up.
 * @param forward Face-forward.
 * @param plugs Plug row ids, excluded from the queried region.
 * @param pause Awaited between slices (a build's `pause`, which gives the page back once its time is up).
 * @returns One byte per splat, as `mouthRestOccluded`.
 * @example
 * ```ts
 * const occluded = await mouthRestOccludedSliced(face, rest, mesh, up, forward, plugRows, pause);
 * ```
 */
export async function mouthRestOccludedSliced(
  face: FaceSplats,
  rest: ArrayLike<number>,
  mesh: MouthMesh,
  up: readonly number[],
  forward: readonly number[],
  plugs: readonly number[],
  pause: () => Promise<void>,
): Promise<Uint8Array> {
  const steps = restOccludedSteps(face, rest, mesh, up, forward, plugs);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    await pause();
  }
}

/** Points or splats worked between two slices of `restOccludedSteps`. */
const SLICE = 2048;

/** `mouthRestOccluded`'s work, yielding every `SLICE` points or splats. */
function* restOccludedSteps(
  face: FaceSplats,
  rest: ArrayLike<number>,
  mesh: MouthMesh,
  up: readonly number[],
  forward: readonly number[],
  plugs: readonly number[],
): Generator<void, Uint8Array, void> {
  const count = face.count,
    region = new Uint8Array(count),
    seen = new Uint8Array(count);
  if (!face.shape || !mesh.rim.length) return region;
  const points = new Float64Array(count * 3),
    covariance = new Float64Array(count * 6),
    opacity = new Float64Array(count);
  const q = new Float32Array(4),
    sizes = new Float32Array(3),
    p: [number, number, number] = [0, 0, 0];
  const omitted = new Set(plugs);
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  const triangles: number[] = [];
  for (let t = mesh.partStart[mesh.bag]; t < mesh.partStart[mesh.bag + 1]; t++)
    for (let c = 0; c < 3; c++) {
      const v = mesh.ids[mesh.tris[t * 3 + c]];
      for (let a = 0; a < 3; a++) {
        triangles.push(rest[v * 3 + a]);
        lo[a] = Math.min(lo[a], rest[v * 3 + a]);
        hi[a] = Math.max(hi[a], rest[v * 3 + a]);
      }
    }
  const centre = [0, 0, 0];
  for (const v of mesh.rim)
    for (let a = 0; a < 3; a++) centre[a] += rest[v * 3 + a] / mesh.rim.length;
  for (let k = 0; k < mesh.rim.length; k++) {
    triangles.push(...centre);
    for (const v of [mesh.rim[k], mesh.rim[(k + 1) % mesh.rim.length]])
      for (let a = 0; a < 3; a++) triangles.push(rest[v * 3 + a]);
  }
  const rimLo = [Infinity, Infinity, Infinity],
    rimHi = [-Infinity, -Infinity, -Infinity];
  for (const v of mesh.rim)
    for (let a = 0; a < 3; a++) {
      rimLo[a] = Math.min(rimLo[a], rest[v * 3 + a]);
      rimHi[a] = Math.max(rimHi[a], rest[v * 3 + a]);
    }
  const axes = new Float64Array(9);
  // Which of a splat's 7 x 7 cells its footprint of radius 0..3 cells covers, worked out once
  // (Math.hypot per cell, per splat, per view was a quarter of this pass).
  const within = new Uint8Array(4 * 49);
  for (let rad = 0; rad <= 3; rad++)
    for (let dx = -3; dx <= 3; dx++)
      for (let dy = -3; dy <= 3; dy++)
        within[rad * 49 + (dx + 3) * 7 + dy + 3] = Number(Math.hypot(dx, dy) <= rad);
  const inside = (px: number, py: number, pz: number): boolean => {
    let angle = 0;
    for (let t = 0; t < triangles.length; t += 9) {
      const ax = triangles[t] - px,
        ay = triangles[t + 1] - py,
        az = triangles[t + 2] - pz;
      const bx = triangles[t + 3] - px,
        by = triangles[t + 4] - py,
        bz = triangles[t + 5] - pz;
      const cx = triangles[t + 6] - px,
        cy = triangles[t + 7] - py,
        cz = triangles[t + 8] - pz;
      // (a plain square root: Math.hypot was a third of this pass; the sum is compared with 2π, where
      // an inside point sums to 4π and an outside one to 0)
      const la = Math.sqrt(ax * ax + ay * ay + az * az),
        lb = Math.sqrt(bx * bx + by * by + bz * bz),
        lc = Math.sqrt(cx * cx + cy * cy + cz * cz);
      const num = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
      const den =
        la * lb * lc +
        (ax * bx + ay * by + az * bz) * lc +
        (bx * cx + by * cy + bz * cz) * la +
        (cx * ax + cy * ay + cz * az) * lb;
      angle += 2 * Math.atan2(num, den);
    }
    return Math.abs(angle) > 2 * Math.PI;
  };
  for (let i = 0; i < count; i++) {
    if (i % SLICE === SLICE - 1) yield;
    face.position(i, p);
    points.set(p, i * 3);
    opacity[i] = face.opacity(i);
    face.shape(i, q, sizes);
    const norm = Math.hypot(q[0], q[1], q[2], q[3]) || 1,
      w = q[0] / norm,
      x = q[1] / norm,
      y = q[2] / norm,
      z = q[3] / norm;
    // The rotation's rows (axes[k][a] = axes[k * 3 + a]), in one buffer for every point: a fresh
    // nested array per point was most of this pass's own time on a large build.
    axes[0] = 1 - 2 * (y * y + z * z);
    axes[1] = 2 * (x * y + z * w);
    axes[2] = 2 * (x * z - y * w);
    axes[3] = 2 * (x * y - z * w);
    axes[4] = 1 - 2 * (x * x + z * z);
    axes[5] = 2 * (y * z + x * w);
    axes[6] = 2 * (x * z + y * w);
    axes[7] = 2 * (y * z - x * w);
    axes[8] = 1 - 2 * (x * x + y * y);
    for (let a = 0; a < 3; a++)
      for (let b = a; b < 3; b++) {
        const lane = a === 0 ? b : a === 1 ? b + 2 : 5;
        for (let k = 0; k < 3; k++)
          covariance[i * 6 + lane] += axes[k * 3 + a] * axes[k * 3 + b] * sizes[k] * sizes[k];
      }
    if (omitted.has(i)) continue;
    const reach = 0.015 + 2 * Math.min(Math.max(sizes[0], sizes[1], sizes[2]), 0.03);
    // A point farther than its reach from the rim's box on any axis is near no rim vertex
    // (with a micrometre to spare, so rounding never decides it): skip the rim.
    const pad = reach + 1e-6;
    let near = false;
    if (
      p[0] >= rimLo[0] - pad &&
      p[0] <= rimHi[0] + pad &&
      p[1] >= rimLo[1] - pad &&
      p[1] <= rimHi[1] + pad &&
      p[2] >= rimLo[2] - pad &&
      p[2] <= rimHi[2] + pad
    )
      for (const v of mesh.rim)
        if (
          (p[0] - rest[v * 3]) ** 2 +
            (p[1] - rest[v * 3 + 1]) ** 2 +
            (p[2] - rest[v * 3 + 2]) ** 2 <
          reach * reach
        ) {
          near = true;
          break;
        }
    region[i] = Number(
      near ||
        (p[0] >= lo[0] &&
          p[0] <= hi[0] &&
          p[1] >= lo[1] &&
          p[1] <= hi[1] &&
          p[2] >= lo[2] &&
          p[2] <= hi[2] &&
          inside(p[0], p[1], p[2])),
    );
  }
  const fw = [...forward],
    u = [...up],
    fn = Math.hypot(...fw) || 1;
  for (let c = 0; c < 3; c++) fw[c] /= fn;
  const proj = u.reduce((s, v, c) => s + v * fw[c], 0);
  for (let c = 0; c < 3; c++) u[c] -= proj * fw[c];
  const un = Math.hypot(...u) || 1;
  for (let c = 0; c < 3; c++) u[c] /= un;
  const cross = (a: number[], b: number[]) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const left = cross(u, fw),
    along = (row: number, axis: number[]) =>
      points[row * 3] * axis[0] + points[row * 3 + 1] * axis[1] + points[row * 3 + 2] * axis[2];
  const cell = 0.0008,
    depth = new Float64Array(count),
    across = new Float64Array(count),
    vertical = new Float64Array(count);
  for (const [yaw, elev] of [
    [0, 0],
    [35, 0],
    [-35, 0],
    [0, 25],
    [0, -25],
  ]) {
    yield;
    const y = (yaw * Math.PI) / 180,
      e = (elev * Math.PI) / 180,
      d = fw.map(
        (v, c) => Math.cos(e) * (Math.cos(y) * v + Math.sin(y) * left[c]) + Math.sin(e) * u[c],
      );
    const a = cross(u, d),
      an = Math.hypot(...a) || 1;
    for (let c = 0; c < 3; c++) a[c] /= an;
    const b = cross(d, a);
    let xmin = Infinity,
      xmax = -Infinity,
      ymin = Infinity,
      ymax = -Infinity,
      tmax = -Infinity;
    for (let i = 0; i < count; i++) {
      across[i] = along(i, a);
      vertical[i] = along(i, b);
      depth[i] = -along(i, d);
      if (region[i]) {
        xmin = Math.min(xmin, across[i]);
        xmax = Math.max(xmax, across[i]);
        ymin = Math.min(ymin, vertical[i]);
        ymax = Math.max(ymax, vertical[i]);
        tmax = Math.max(tmax, depth[i]);
      }
    }
    if (!Number.isFinite(xmin)) continue;
    xmin -= 0.012;
    ymin -= 0.012;
    const width = Math.floor((xmax + 0.012 - xmin) / cell) + 2,
      height = Math.floor((ymax + 0.012 - ymin) / cell) + 2;
    const candidates: number[] = [];
    for (let i = 0; i < count; i++)
      if (
        across[i] >= xmin &&
        across[i] < xmin + width * cell &&
        vertical[i] >= ymin &&
        vertical[i] < ymin + height * cell &&
        depth[i] <= tmax + 0.002 &&
        opacity[i] > 0.02
      )
        candidates.push(i);
    // Sorting once front-to-back is equivalent to the studio's per-cell depth sort.
    candidates.sort((i, j) => depth[i] - depth[j]);
    yield;
    const trans = new Float64Array(width * height).fill(1),
      weight = new Float64Array(trans.length),
      sum = new Float64Array(trans.length);
    const bilinear = (i: number, v: number[], w: number[]) => {
      const at = i * 6,
        c00 = covariance[at],
        c01 = covariance[at + 1],
        c02 = covariance[at + 2],
        c11 = covariance[at + 3],
        c12 = covariance[at + 4],
        c22 = covariance[at + 5];
      return (
        v[0] * (c00 * w[0] + c01 * w[1] + c02 * w[2]) +
        v[1] * (c01 * w[0] + c11 * w[1] + c12 * w[2]) +
        v[2] * (c02 * w[0] + c12 * w[1] + c22 * w[2])
      );
    };
    let worked = 0;
    for (const i of candidates) {
      if (++worked % SLICE === 0) yield;
      const aa = bilinear(i, a, a) + (0.3 * cell) ** 2,
        ab = bilinear(i, a, b),
        bb = bilinear(i, b, b) + (0.3 * cell) ** 2,
        det = Math.max(aa * bb - ab * ab, 1e-20);
      const big = 0.5 * (aa + bb) + Math.sqrt(Math.max(0.25 * (aa - bb) ** 2 + ab * ab, 0)),
        rad = Math.min(3, Math.max(0, Math.round((2 * Math.sqrt(big)) / cell)));
      const ix = Math.floor((across[i] - xmin) / cell),
        iy = Math.floor((vertical[i] - ymin) / cell);
      for (let dx = -3; dx <= 3; dx++)
        for (let dy = -3; dy <= 3; dy++) {
          if (!within[rad * 49 + (dx + 3) * 7 + dy + 3]) continue;
          const at =
            Math.min(height - 1, Math.max(0, iy + dy)) * width +
            Math.min(width - 1, Math.max(0, ix + dx));
          const alpha = Math.min(
              0.99,
              opacity[i] *
                Math.exp(
                  (-0.5 * cell * cell * (bb * dx * dx - 2 * ab * dx * dy + aa * dy * dy)) / det,
                ),
            ),
            w = trans[at] * alpha;
          sum[at] += w * depth[i];
          weight[at] += w;
          trans[at] *= 1 - alpha;
        }
    }
    for (let i = 0; i < count; i++)
      if (region[i] && !seen[i]) {
        const at =
          Math.floor((vertical[i] - ymin) / cell) * width + Math.floor((across[i] - xmin) / cell);
        if (weight[at] <= 0.5 || depth[i] <= sum[at] / Math.max(weight[at], 1e-12) + 0.002)
          seen[i] = 1;
      }
  }
  for (let i = 0; i < count; i++) region[i] *= 1 - seen[i];
  return region;
}
