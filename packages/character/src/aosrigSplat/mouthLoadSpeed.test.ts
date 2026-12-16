import { describe, expect, it } from 'vitest';
import type { FaceSplats, MouthMesh } from './mouth.js';
import { mouthDonorIndex, studioMouthDonors } from './mouthMotion.js';
import { mouthRestOccluded, mouthRestOccludedSliced } from './mouthSurface.js';
import { nearestVertices, take } from './nearestVertices.js';

/**
 * The mouth's load-time passes ran on the main thread for about 8 s on a 641k-point build (the
 * page stood still for 10 s between the last file and the first draw). Their faster forms must give
 * the very same bytes; these tests hold them to the forms they replaced.
 */
function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe('the mouth donors read only the vertices around a point', () => {
  // A head-like cloud: dense near the mouth, sparse around it, with vertices on a 1 mm lattice so
  // equal distances (ties) happen, and a quarter of the vertices not eligible.
  const rnd = random(7);
  const vertexCount = 40_000;
  const rest = new Float32Array(vertexCount * 3);
  const kinds = new Uint8Array(vertexCount);
  for (let v = 0; v < vertexCount; v++) {
    const spread = v % 3 === 0 ? 0.2 : 0.04;
    for (let a = 0; a < 3; a++) {
      const x = (rnd() - 0.5) * spread;
      rest[v * 3 + a] = v % 5 === 0 ? Math.round(x * 1000) / 1000 : x;
    }
    const r = rnd();
    kinds[v] = r < 0.25 ? 0 : r < 0.5 ? 1 : r < 0.6 ? 2 : r < 0.8 ? 5 : 9;
  }
  const points = Array.from({ length: 3000 }, (_, i) => {
    const spread = i % 4 === 0 ? 0.3 : 0.05;
    const p = [0, 1, 2].map(() => (rnd() - 0.5) * spread);
    return i % 7 === 0 ? p.map((x) => Math.round(x * 1000) / 1000) : p;
  });
  const index = mouthDonorIndex(rest, kinds);

  it('gives the same donors and weights as the scan over every vertex, ties included', () => {
    let bound = 0;
    for (const [i, p] of points.entries()) {
      const side = [0, 4, 8][i % 3];
      const all = studioMouthDonors(p, rest, kinds, side);
      const near = studioMouthDonors(p, rest, kinds, side, index);
      expect(near.vertices).toEqual(all.vertices);
      expect(near.weights).toEqual(all.weights);
      if (all.weights[0] > 0) bound++;
    }
    expect(bound).toBeGreaterThan(1000);
  }, 30_000);

  it('reads a small share of the head per point', () => {
    let reads = 0;
    const counted = new Proxy(rest, {
      get(target, key) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
        const value: unknown = Reflect.get(target, key);
        return value;
      },
    });
    const p = points[1];
    studioMouthDonors(p, counted, kinds, 4);
    const everyVertex = reads;
    reads = 0;
    studioMouthDonors(p, counted, kinds, 4, index);
    expect(everyVertex).toBeGreaterThan(80_000);
    expect(reads).toBeLessThan(everyVertex / 20);
  });
});

describe('the rest-occluded mouth rows', () => {
  it('are the same rows as the pass it replaced, on a mouth with a bag and a rim', async () => {
    const rnd = random(11);
    const rimCount = 16;
    const rest: number[] = [];
    for (let k = 0; k < rimCount; k++) {
      const t = (2 * Math.PI * k) / rimCount;
      rest.push(0.02 * Math.cos(t), 0.008 * Math.sin(t), 0);
    }
    rest.push(0, 0, -0.02); // the bag's far end
    const tris: number[] = [];
    for (let k = 0; k < rimCount; k++) tris.push(k, (k + 1) % rimCount, rimCount);
    const mesh = {
      rim: Uint32Array.from({ length: rimCount }, (_, k) => k),
      ids: Uint32Array.from({ length: rimCount + 1 }, (_, k) => k),
      tris: Uint32Array.from(tris),
      partStart: Uint32Array.of(0, rimCount),
      bag: 0,
    } as unknown as MouthMesh;
    const count = 4000;
    const pos = Float64Array.from({ length: count * 3 }, (_, i) =>
      i % 3 === 2 ? (rnd() - 0.6) * 0.05 : (rnd() - 0.5) * 0.1,
    );
    const quat = Float32Array.from({ length: count * 4 }, () => rnd() - 0.5);
    const size = Float32Array.from({ length: count * 3 }, () => 0.0005 + rnd() * 0.006);
    const alpha = Float32Array.from({ length: count }, () => rnd());
    const face: FaceSplats = {
      count,
      bindings: new Float32Array(count * 28),
      position(i, out) {
        out[0] = pos[i * 3];
        out[1] = pos[i * 3 + 1];
        out[2] = pos[i * 3 + 2];
      },
      opacity: (i) => alpha[i],
      shape(i, q, sizes) {
        q.set(quat.subarray(i * 4, i * 4 + 4));
        sizes.set(size.subarray(i * 3, i * 3 + 3));
      },
    };
    const plugs = [3, 50, 900];
    const before = mouthRestOccludedBefore(face, rest, mesh, [0, 1, 0], [0, 0, 1], plugs);
    const now = mouthRestOccluded(face, rest, mesh, [0, 1, 0], [0, 0, 1], plugs);
    expect(now).toEqual(before);
    expect(before.reduce((n, x) => n + x, 0)).toBeGreaterThan(10);
    // in slices, the page given back between them: the same rows
    let pauses = 0;
    const sliced = await mouthRestOccludedSliced(
      face,
      rest,
      mesh,
      [0, 1, 0],
      [0, 0, 1],
      plugs,
      () => {
        pauses++;
        return Promise.resolve();
      },
    );
    expect(sliced).toEqual(before);
    expect(pauses).toBeGreaterThan(5);
  });
});

describe('the nearest vertices by cells', () => {
  it.each([
    [4, Infinity],
    [12, 0.03 ** 2],
    [1, Infinity],
  ])(
    'keep the same %s nearest (cut %s) as a scan of every vertex, ties and far points included',
    (k, cut) => {
      const rnd = random(3);
      const rest = Float64Array.from(
        { length: 30_000 },
        () => Math.round((rnd() - 0.5) * 80) / 1000,
      );
      const ids = Array.from({ length: 10_000 }, (_, v) => v).filter((v) => v % 4 !== 1);
      const index = nearestVertices(rest, ids, 0.004);
      for (let n = 0; n < 1500; n++) {
        const spread = n % 5 === 0 ? 0.5 : 0.09;
        const p = [0, 1, 2].map(() => Math.round((rnd() - 0.5) * spread * 2000) / 2000);
        const scanned = {
          closest: new Uint32Array(k),
          distances: new Float64Array(k).fill(Infinity),
        };
        for (const v of ids) {
          const d =
            (p[0] - rest[v * 3]) ** 2 +
            (p[1] - rest[v * 3 + 1]) ** 2 +
            (p[2] - rest[v * 3 + 2]) ** 2;
          // the scan as the passes wrote it: strict, in ascending ids
          if (d >= cut || d >= scanned.distances[k - 1]) continue;
          let at = k - 1;
          while (at > 0 && d < scanned.distances[at - 1]) {
            scanned.distances[at] = scanned.distances[at - 1];
            scanned.closest[at] = scanned.closest[at - 1];
            at--;
          }
          scanned.distances[at] = d;
          scanned.closest[at] = v;
        }
        const closest = new Uint32Array(k),
          distances = new Float64Array(k).fill(Infinity);
        index.nearest(p, closest, distances, cut);
        expect(closest).toEqual(scanned.closest);
        expect(distances).toEqual(scanned.distances);
      }
    },
  );

  it('take never lets an equal distance displace a lower vertex id', () => {
    const closest = new Uint32Array(2),
      distances = new Float64Array(2).fill(Infinity);
    for (const v of [9, 4, 7, 2]) take(v, 1, closest, distances, Infinity);
    expect([...closest]).toEqual([2, 4]);
  });
});

/** mouthSurface.ts mouthRestOccluded as it was on engine main 8572ab27, word for word. */
function mouthRestOccludedBefore(
  face: FaceSplats,
  rest: ArrayLike<number>,
  mesh: MouthMesh,
  up: readonly number[],
  forward: readonly number[],
  plugs: readonly number[],
): Uint8Array {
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
      const la = Math.hypot(ax, ay, az),
        lb = Math.hypot(bx, by, bz),
        lc = Math.hypot(cx, cy, cz);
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
    face.position(i, p);
    points.set(p, i * 3);
    opacity[i] = face.opacity(i);
    face.shape(i, q, sizes);
    const norm = Math.hypot(...q) || 1,
      w = q[0] / norm,
      x = q[1] / norm,
      y = q[2] / norm,
      z = q[3] / norm;
    const axes = [
      [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)],
      [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)],
      [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)],
    ];
    for (let a = 0; a < 3; a++)
      for (let b = a; b < 3; b++) {
        const lane = a === 0 ? b : a === 1 ? b + 2 : 5;
        for (let k = 0; k < 3; k++)
          covariance[i * 6 + lane] += axes[k][a] * axes[k][b] * sizes[k] * sizes[k];
      }
    if (omitted.has(i)) continue;
    const reach = 0.015 + 2 * Math.min(Math.max(...sizes), 0.03);
    let near = false;
    for (const v of mesh.rim)
      if (
        (p[0] - rest[v * 3]) ** 2 + (p[1] - rest[v * 3 + 1]) ** 2 + (p[2] - rest[v * 3 + 2]) ** 2 <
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
    for (const i of candidates) {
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
          if (Math.hypot(dx, dy) > rad) continue;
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
