/** Load-only sheet evidence, isolated from the live skin-motion and visibility lists. */
import type { FaceSplats, MouthMesh } from './mouth.js';
import type { MouthHidden } from './mouthHidden.js';
import { buildMouthOpeningSheet, SHEET_STEP_M } from './mouthOpening.js';
import { mouthRestOccluded } from './mouthSurface.js';
const dot = (a: ArrayLike<number>, at: number, v: readonly number[]): number =>
  a[at] * v[0] + a[at + 1] * v[1] + a[at + 2] * v[2];
const median = (a: number[]): number => {
  a.sort((x, y) => x - y);
  const k = a.length >> 1;
  return a.length & 1 ? a[k] : (a[k - 1] + a[k]) / 2;
};

/**
 * Reconstruct face_splat.py's anatomical seam and photometric offset, independently of the fill sheet.
 *
 * @param hidden Package mouth rows, used for the axes and fallback line.
 * @param face Rest points, opacities and luminance.
 * @param rest Rest head vertices in character space.
 * @param interior Interior vertices excluded from a fallback seam.
 * @param skinKind Canonical studio vertex semantics, when available.
 * @returns Rest axes, lip ids, interpolated seam and photometric height offset.
 * @example
 * const { at, offset } = mouthRestLine(hidden, face, rest, mesh.ids, skinKind);
 * const height = at(across, 1) + offset;
 */
export function mouthRestLine(
  hidden: MouthHidden,
  face: FaceSplats,
  rest: ArrayLike<number>,
  interior?: ArrayLike<number>,
  skinKind?: ArrayLike<number>,
) {
  const sheet = buildMouthOpeningSheet(hidden, face);
  const excluded = new Set(Array.from(interior ?? []));
  const upper = skinKind
    ? Array.from({ length: skinKind.length }, (_, v) => v).filter((v) => (skinKind[v] & 4) !== 0)
    : [...new Set(hidden.upper)].filter((v) => !excluded.has(v));
  const lower = skinKind
    ? Array.from({ length: skinKind.length }, (_, v) => v).filter((v) => (skinKind[v] & 8) !== 0)
    : [...new Set(hidden.lower)].filter((v) => !excluded.has(v));
  let origin = 0,
    bindable = 0;
  if (skinKind)
    for (let v = 0; v < skinKind.length; v++)
      if (skinKind[v] & 3) {
        origin += dot(rest, v * 3, sheet.across);
        bindable++;
      }
  origin /= Math.max(1, bindable);
  const bins = new Map<number, number[][]>();
  for (const u of upper) {
    let nearest = -1,
      distance = Infinity;
    for (const l of lower) {
      const d =
        (rest[u * 3] - rest[l * 3]) ** 2 +
        (rest[u * 3 + 1] - rest[l * 3 + 1]) ** 2 +
        (rest[u * 3 + 2] - rest[l * 3 + 2]) ** 2;
      if (d < distance) {
        distance = d;
        nearest = l;
      }
    }
    if (nearest < 0 || distance >= 0.0025 ** 2) continue; // face_splat.py LIP_PAIR_M
    const p = [0, 1, 2].map((c) => (rest[u * 3 + c] + rest[nearest * 3 + c]) / 2);
    const bin = Math.round((dot(p, 0, sheet.across) - origin) / 0.002);
    const list = bins.get(bin) ?? [];
    list.push(p);
    bins.set(bin, list);
  }
  const line = [...bins.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, points]) => {
      const p = [0, 1, 2].map((c) => points.reduce((s, p) => s + p[c], 0) / points.length);
      return [dot(p, 0, sheet.across), dot(p, 0, sheet.up), dot(p, 0, sheet.forward)];
    });
  const at = (across: number, component: number): number => {
    if (!line.length) {
      const col = Math.max(
        0,
        Math.min(sheet.n - 1, Math.floor((across - sheet.lo) / SHEET_STEP_M)),
      );
      return dot(sheet.line, col * 3, component === 1 ? sheet.up : sheet.forward);
    }
    let i = 1;
    while (i < line.length && line[i][0] < across) i++;
    if (i === line.length) return line[i - 1][component];
    if (across <= line[0][0]) return line[0][component];
    const t = (across - line[i - 1][0]) / (line[i][0] - line[i - 1][0]);
    return line[i - 1][component] + t * (line[i][component] - line[i - 1][component]);
  };
  // The darkest 0.5 mm height bin, smoothed over its neighbours: splat_lip_offset.
  let offset = 0;
  if (line.length && face.luma) {
    const totals = new Float64Array(16),
      weights = new Float64Array(16),
      counts = new Uint32Array(16),
      around: number[] = [];
    const p: [number, number, number] = [0, 0, 0];
    const lo = line[0][0],
      hi = line[line.length - 1][0],
      mid = (lo + hi) / 2;
    for (let row = 0; row < face.count; row++) {
      face.position(row, p);
      const x = dot(p, 0, sheet.across),
        rel = dot(p, 0, sheet.up) - at(x, 1);
      if (
        Math.abs(x - mid) >= 0.4 * (hi - lo) ||
        Math.abs(rel) >= 0.012 ||
        dot(p, 0, sheet.forward) < at(x, 2) - 0.02
      )
        continue;
      const lum = face.luma(row);
      if (Math.abs(rel) > 0.004) around.push(lum);
      const bin = Math.floor((rel + 0.004) / 0.0005);
      if (bin < 0 || bin >= 16) continue;
      const w = face.opacity(row);
      totals[bin] += lum * w;
      weights[bin] += w;
      counts[bin]++;
    }
    const profile = Array.from(totals, (v, i) =>
      counts[i] >= 3 && weights[i] > 1e-6 ? v / weights[i] : NaN,
    );
    const finite = profile.filter(Number.isFinite);
    if (finite.length) {
      const high = Math.max(...finite),
        filled = profile.map((v) => (Number.isFinite(v) ? v : high));
      let best = Infinity,
        bin = 0;
      for (let i = 0; i < 16; i++) {
        const smooth = (filled[Math.max(0, i - 1)] + filled[i] + filled[Math.min(15, i + 1)]) / 3;
        if (smooth < best) {
          best = smooth;
          bin = i;
        }
      }
      if (best < 0.6 * (around.length ? median(around) : high))
        offset = -0.004 + (bin + 0.5) * 0.0005;
    }
  }
  return {
    sheet,
    upper,
    lower,
    at,
    offset,
    lo: line.length ? line[0][0] : sheet.lo,
    hi: line.length ? line[line.length - 1][0] : sheet.lo + sheet.n * SHEET_STEP_M,
  };
}

/**
 * The plug rows the sheet's rest-surface evidence leaves out (`mouthRestOccluded`'s `plugs`).
 *
 * @param hidden Original package list.
 * @returns Row ids of its plugs.
 * @example
 * const occluded = mouthRestOccluded(face, rest, mesh, hidden.up, hidden.forward, mouthSheetPlugs(hidden));
 */
export function mouthSheetPlugs(hidden: MouthHidden): number[] {
  return Array.from(hidden.row).filter((_r, i) => hidden.kind[i] === 1);
}

/**
 * Recover the round-3 sheet's inside-row evidence from package band rows.
 * This list is ONLY for buildMouthOpeningSheet: never pack it or use it for skin
 * motion, caps or visibility. The package's original kinds and pairs remain intact.
 *
 * @param hidden Original package list.
 * @param face Rest splats, shapes and DC luminance.
 * @param rest Rest head vertices.
 * @param interior Head mouth vertices, excluded from the anatomical seam.
 * @param skinKind Canonical lip semantics when available.
 * @param mesh Mouth geometry for the sheet's rest-surface evidence.
 * @param restOccluded That evidence already worked out (`mouthRestOccludedSliced` with the same face,
 *   rest, mesh and `hidden`'s up, forward and plug rows), so a build can work it out in slices.
 * @returns A separate sheet-source list; the original list is unchanged.
 * @example
 * ```ts
 * const sources = mouthSheetSources(hidden, face, rest, mesh.ids, skinKind, mesh);
 * const sheet = buildMouthOpeningSheet(sources, face);
 * ```
 */
export function mouthSheetSources(
  hidden: MouthHidden,
  face: FaceSplats,
  rest: ArrayLike<number>,
  interior?: ArrayLike<number>,
  skinKind?: ArrayLike<number>,
  mesh?: MouthMesh,
  restOccluded?: Uint8Array,
): MouthHidden {
  if (!face.shape) return hidden;
  const { sheet, at, offset } = mouthRestLine(hidden, face, rest, interior, skinKind);
  if (!sheet.n) return hidden;
  const kind = new Uint8Array(hidden.kind),
    q = new Float32Array(4),
    sizes = new Float32Array(3);
  const p: [number, number, number] = [0, 0, 0];
  const occluded =
    restOccluded ??
    (mesh
      ? mouthRestOccluded(face, rest, mesh, hidden.up, hidden.forward, mouthSheetPlugs(hidden))
      : null);
  let band = hidden.band;
  for (let i = 0; i < hidden.count; i++) {
    if (kind[i] !== 3) continue;
    const row = hidden.row[i];
    face.position(row, p);
    face.shape(row, q, sizes);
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
    const sigma = Math.sqrt(
      axes.reduce((s, a, k) => s + (dot(a, 0, hidden.up) * sizes[k]) ** 2, 0),
    );
    sizes.sort();
    const rel = Math.abs(dot(p, 0, sheet.up) - at(dot(p, 0, sheet.across), 1) - offset);
    // face_gnm.py seam_points: centre, opacity-qualified 2-sigma footprint, or 3-sigma needle.
    if (
      occluded?.[row] === 1 ||
      rel <= 0.0015 ||
      (rel <= 0.0015 + 2 * sigma && sigma <= 0.008 && face.opacity(row) >= 0.15) ||
      (sizes[2] >= 3 * Math.max(sizes[1], 1e-6) && rel <= 0.0015 + 3 * sigma)
    ) {
      kind[i] = 2;
      band--;
    }
  }
  return { ...hidden, kind, band };
}
