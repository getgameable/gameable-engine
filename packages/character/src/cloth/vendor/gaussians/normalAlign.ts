/**
 * Normal-aligned clothing gaussians: the gaussians align with the geometry's normals so they do not look spiky.
 *
 * A garment's gaussians are the capture's own: their covariances were fitted to pictures, not to the cloth, so many are
 * discs tilted off the cloth or needles standing out of it. At rest they add up to the captured look; once the cloth
 * moves, each rides its own triangle or patch and the tilted ones stand out as shards. The studio's reference
 * (companion/body/level_clean.py, "normals laid loosely") turns each gaussian's
 * thinnest axis toward the surface normal by a strength x a smoothstep of its tilt, then caps the thin size at a share
 * of the smaller in-plane size. The same idea here, at LOAD time and on one slider `v` (0 = as captured, 1 = fully
 * aligned and flattened), per gaussian in its anchor's frame (the face or patch frame the shader rebuilds it in):
 *
 *   1. TURN: the thinnest axis t (sign toward the normal n) is turned toward n about t x n by  v x ramp(tilt) x tilt,
 *      ramp = smoothstep(tilt / (RAMP_DEG (1 - v))): at v = 1 every gaussian is turned all the way; below, a disc that is
 *      nearly flat already is turned less (a disc 15 degrees off is left). One rotation of all three axes: the
 *      in-plane extents are kept. A needle (long axis out of the cloth) is laid into the plane by the same turn, since
 *      its thin axis is square to its long one.
 *   2. FLATTEN: the extent along n is capped at  (CAP_FULL / v) x  the smaller in-plane extent (the 2 x 2 tangent block of
 *      the covariance, unchanged by the cap): a scale along n only, so the footprint seen face-on stays. At v = 1 the
 *      cap is CAP_FULL; 0.5 when v = 0.5; above 1 (no effect on a disc) below v = 0.25, where it still
 *      clamps the needles the partial turn left standing.
 *   3. Centres, opacities, colours and SH are untouched. The SH needs nothing: capturedSplats.ts evaluates it with the
 *      view direction taken back into the REST frame through D = R_now R_rest^T (the anchor's rotation), never through
 *      the gaussian's own axes, so turning a covariance cannot change a view-dependent colour.
 *
 * Axes are stored as three columns scaled by their sigmas (9 floats a gaussian); the shader only uses A A^T, so the
 * cap may leave the columns non-orthogonal.
 */

/** Degrees: at v -> 0 the turn ramps in over tilts 0..RAMP_DEG; the ramp narrows to nothing as v -> 1. */
export const RAMP_DEG = 45;
/**
 * The page's default (Rob / Orla / Jamila on walk, smooth walk and run): the out-of-plane extent p95 down to
 * about a third and the share over 5 mm 4-40x lower, the needles gone, for a rest A/B of 0.19-0.54 / 255 (v = 1: 0.28-0.98);
 * at 0.5 and above the rest showed streaks at the hems and sleeve edges, at 0.25 the shorts and dress kept 3-4 % over 5 mm.
 */
export const DEFAULT_NORMAL_ALIGN = 0.35;
/** The thin-to-in-plane ratio at v = 1. */
export const CAP_FULL = 0.25;
/** A needle: its long sigma over its middle one above this. */
export const NEEDLE = 3;
export type NeedleMode = 'turn' | 'project';
/** How a needle is laid into the plane (see alignAxes). */
export let NEEDLE_MODE: NeedleMode = 'turn';
export function setNeedleMode(m: NeedleMode): void { NEEDLE_MODE = m; }

function smoothstep(x: number): number {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
}

/**
 * Align `count` gaussians: `src` and `dst` 9 floats each (three sigma-scaled columns), `normal` 3 floats each (unit, in
 * the same frame as the axes). `dst` may not alias `src`. Returns how many were turned and how many were capped.
 */
export function alignAxes(src: Float32Array, dst: Float32Array, normal: Float32Array, count: number, v: number,
  needles: NeedleMode = NEEDLE_MODE): { turned: number; capped: number } {
  if (v <= 0) { dst.set(src.subarray(0, count * 9)); return { turned: 0, capped: 0 }; }
  const vv = Math.min(1, v);
  const rampEnd = (RAMP_DEG * Math.PI / 180) * (1 - vv);
  const capRatio = CAP_FULL / vv;
  let turned = 0, capped = 0;
  const a = new Float64Array(9);
  for (let g = 0; g < count; g++) {
    const o = g * 9;
    for (let k = 0; k < 9; k++) a[k] = src[o + k];
    let nx = normal[g * 3], ny = normal[g * 3 + 1], nz = normal[g * 3 + 2];
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!(nl > 1e-9)) { for (let k = 0; k < 9; k++) dst[o + k] = a[k]; continue; }
    nx /= nl; ny /= nl; nz /= nl;
    // 1. the turn of the thinnest axis toward n
    const s0 = a[0] * a[0] + a[1] * a[1] + a[2] * a[2], s1 = a[3] * a[3] + a[4] * a[4] + a[5] * a[5], s2 = a[6] * a[6] + a[7] * a[7] + a[8] * a[8];
    const k = s0 <= s1 && s0 <= s2 ? 0 : s1 <= s2 ? 1 : 2;
    const sk = Math.sqrt(k === 0 ? s0 : k === 1 ? s1 : s2);
    // a needle (long > NEEDLE x mid) has no meaningful thin axis: 'project' leaves its direction and lets the cap squash
    // it onto the plane (its footprint seen along the normal), 'turn' lays it down at full length like a disc
    const big = Math.max(s0, s1, s2), mid = s0 + s1 + s2 - big - sk * sk;
    const needle = big > NEEDLE * NEEDLE * mid;
    if (sk > 0 && !(needle && needles === 'project')) {
      let tx = a[k * 3] / sk, ty = a[k * 3 + 1] / sk, tz = a[k * 3 + 2] / sk;
      let c = tx * nx + ty * ny + tz * nz;
      if (c < 0) { tx = -tx; ty = -ty; tz = -tz; c = -c; }
      const tilt = Math.acos(Math.min(1, c));
      const ramp = rampEnd < 1e-6 ? 1 : smoothstep(tilt / rampEnd);
      const ang = vv * ramp * tilt;
      let ux = ty * nz - tz * ny, uy = tz * nx - tx * nz, uz = tx * ny - ty * nx;
      const ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
      if (ang > 1e-5 && ul > 1e-9) {
        ux /= ul; uy /= ul; uz /= ul;
        const cs = Math.cos(ang), sn = Math.sin(ang);
        for (let col = 0; col < 3; col++) {
          const x = a[col * 3], y = a[col * 3 + 1], z = a[col * 3 + 2];
          const d = ux * x + uy * y + uz * z;
          const cx = uy * z - uz * y, cy = uz * x - ux * z, cz = ux * y - uy * x;
          a[col * 3] = x * cs + cx * sn + ux * d * (1 - cs);
          a[col * 3 + 1] = y * cs + cy * sn + uy * d * (1 - cs);
          a[col * 3 + 2] = z * cs + cz * sn + uz * d * (1 - cs);
        }
        turned++;
      }
    }
    // 2. the cap on the extent along n, against the smaller in-plane extent
    // a tangent basis e1, e2 of n
    let e1x: number, e1y: number, e1z: number;
    if (Math.abs(nx) < 0.9) { e1x = 0; e1y = nz; e1z = -ny; } else { e1x = -nz; e1y = 0; e1z = nx; }
    const el = Math.sqrt(e1x * e1x + e1y * e1y + e1z * e1z);
    e1x /= el; e1y /= el; e1z /= el;
    const e2x = ny * e1z - nz * e1y, e2y = nz * e1x - nx * e1z, e2z = nx * e1y - ny * e1x;
    let sn2 = 0, m11 = 0, m22 = 0, m12 = 0;
    for (let col = 0; col < 3; col++) {
      const x = a[col * 3], y = a[col * 3 + 1], z = a[col * 3 + 2];
      const dn = x * nx + y * ny + z * nz, d1 = x * e1x + y * e1y + z * e1z, d2 = x * e2x + y * e2y + z * e2z;
      sn2 += dn * dn; m11 += d1 * d1; m22 += d2 * d2; m12 += d1 * d2;
    }
    const half = 0.5 * (m11 + m22), rad = Math.sqrt(0.25 * (m11 - m22) * (m11 - m22) + m12 * m12);
    const minIn = Math.sqrt(Math.max(half - rad, 0));
    const cap = capRatio * minIn, sn = Math.sqrt(sn2);
    if (sn > cap && sn > 0) {
      const f = cap / sn - 1;
      for (let col = 0; col < 3; col++) {
        const x = a[col * 3], y = a[col * 3 + 1], z = a[col * 3 + 2];
        const dn = (x * nx + y * ny + z * nz) * f;
        a[col * 3] = x + dn * nx; a[col * 3 + 1] = y + dn * ny; a[col * 3 + 2] = z + dn * nz;
      }
      capped++;
    }
    for (let q = 0; q < 9; q++) dst[o + q] = a[q];
  }
  return { turned, capped };
}

/** One gaussian's shape against its anchor normal: the eigen-sigmas of A A^T and the thin and long directions. */
export interface AxisShape { thinDeg: number; long: number; mid: number; thin: number; longOutDeg: number }

/** Eigen-decomposition of the symmetric 3 x 3 covariance A A^T (Jacobi), then the angles against `n` (unit). */
export function axisShape(A: ArrayLike<number>, o: number, nx: number, ny: number, nz: number, out: AxisShape): AxisShape {
  // covariance
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let col = 0; col < 3; col++) {
    const x = A[o + col * 3], y = A[o + col * 3 + 1], z = A[o + col * 3 + 2];
    m[0] += x * x; m[1] += x * y; m[2] += x * z; m[4] += y * y; m[5] += y * z; m[8] += z * z;
  }
  m[3] = m[1]; m[6] = m[2]; m[7] = m[5];
  const V = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  for (let sweep = 0; sweep < 8; sweep++) {
    const off = m[1] * m[1] + m[2] * m[2] + m[5] * m[5];
    if (off < 1e-30) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      const apq = m[p * 3 + q];
      if (Math.abs(apq) < 1e-30) continue;
      const app = m[p * 3 + p], aqq = m[q * 3 + q];
      const theta = (aqq - app) / (2 * apq);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) {
        const mkp = m[k * 3 + p], mkq = m[k * 3 + q];
        m[k * 3 + p] = c * mkp - s * mkq; m[k * 3 + q] = s * mkp + c * mkq;
      }
      for (let k = 0; k < 3; k++) {
        const mpk = m[p * 3 + k], mqk = m[q * 3 + k];
        m[p * 3 + k] = c * mpk - s * mqk; m[q * 3 + k] = s * mpk + c * mqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = V[k * 3 + p], vkq = V[k * 3 + q];
        V[k * 3 + p] = c * vkp - s * vkq; V[k * 3 + q] = s * vkp + c * vkq;
      }
    }
  }
  const ev = [m[0], m[4], m[8]];
  const ord = [0, 1, 2].sort((i, j) => ev[i] - ev[j]);
  const [ti, mi, li] = ord;
  const dotN = (i: number) => Math.abs(V[i] * nx + V[3 + i] * ny + V[6 + i] * nz);
  out.thin = Math.sqrt(Math.max(ev[ti], 0)); out.mid = Math.sqrt(Math.max(ev[mi], 0)); out.long = Math.sqrt(Math.max(ev[li], 0));
  out.thinDeg = Math.acos(Math.min(1, dotN(ti))) * 180 / Math.PI;
  out.longOutDeg = Math.asin(Math.min(1, dotN(li))) * 180 / Math.PI;
  return out;
}
