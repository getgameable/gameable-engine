/**
 * Relative fit: a garment authored for one body is scaled and placed to suit whatever body it is put on
 * (clothing must scale to fit different kinds of bodies, with an automatic relative fit). Nothing here
 * knows which body the garment was made for; it reads the garment's own size (its waistband or torso girth,
 * its length) and the body's (girth at the height the band will sit, the length the garment should cover), and
 * matches them with an ease.
 *
 * Girths are perimeters of the 2D convex hull of the points in a thin horizontal slab, measured on the
 * BIND pose: for the body that is the authored mesh (the skin's geometry as loaded, no skinning), for
 * the garment its rest shape. Everything is metres, Y up.
 *
 * Pure functions, no three.js types in the data they return, so the same code can run in a worker or
 * in the exporter one day.
 */

export type GarmentKind = 'upper' | 'lower';

export interface Slab {
  y: number;
  /** Hull perimeter in XZ, metres. 0 when the slab is empty. */
  girth: number;
  /** Hull centre (mean of hull vertices) in XZ. */
  cx: number;
  cz: number;
  width: number;
  depth: number;
  count: number;
}

export interface BodyMeasures {
  /** Joint heights in the bind pose. */
  hipsY: number;
  chestY: number;
  shoulderY: number;
  ankleY: number;
  /** Where a waistband sits: a little above the hip joints. */
  waistY: number;
  /** Slabs at those heights. */
  hips: Slab;
  waist: Slab;
  chest: Slab;
  /** Distance between the two upper-arm joints, metres. */
  shoulderWidth: number;
  /** Lowest skin vertex, metres (the floor in a well-made asset). */
  floorY: number;
}

export interface GarmentMeasures {
  kind: GarmentKind;
  topY: number;
  bottomY: number;
  length: number;
  /** The band that is matched to the body: the waistband (lower) or the torso below the sleeves (upper). */
  band: Slab;
}

export interface FitOptions {
  /** Girth multiplier: 1 is skin tight. Trousers about 1.05, a t-shirt about 1.12. */
  ease: number;
  /** Length multiplier on the body's reference length (1 = a t-shirt to the hip joints, trousers to the ankle). */
  lengthScale: number;
}

export interface FitResult {
  kind: GarmentKind;
  scaleXZ: number;
  scaleY: number;
  /** Translation applied after scaling. */
  dx: number;
  dy: number;
  dz: number;
  bodyGirth: number;
  garmentGirth: number;
  bodyLength: number;
  garmentLength: number;
}

export const DEFAULT_FIT: Record<GarmentKind, FitOptions> = {
  lower: { ease: 1.06, lengthScale: 1.0 },
  upper: { ease: 1.14, lengthScale: 1.0 },
};

/** "Cargo joggers" -> lower; everything else is a top unless the name says otherwise. */
export function guessKind(name: string): GarmentKind {
  return /jogger|pant|trouser|skirt|short|legging|jean/i.test(name) ? 'lower' : 'upper';
}

// ---------------------------------------------------------------- slabs and hulls

/**
 * Perimeter and centre of the XZ convex hull of the points with |y - y0| <= half. A slab too thin for the
 * mesh's vertex spacing (fewer than 12 points) is widened up to four times before giving up.
 */
export function measureSlab(positions: ArrayLike<number>, y0: number, half = 0.02): Slab {
  let pts: number[] = [];
  for (let attempt = 0; attempt < 4; attempt++) {
    pts = [];
    const h = half * 2 ** attempt;
    for (let i = 0; i < positions.length; i += 3) {
      const y = positions[i + 1];
      if (y >= y0 - h && y <= y0 + h) pts.push(positions[i], positions[i + 2]);
    }
    if (pts.length / 2 >= 12) break;
  }
  const n = pts.length / 2;
  if (n < 3) return { y: y0, girth: 0, cx: 0, cz: 0, width: 0, depth: 0, count: n };
  const hull = convexHull(pts);
  let per = 0, cx = 0, cz = 0;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < hull.length; i += 2) {
    const x = hull[i], z = hull[i + 1];
    const j = (i + 2) % hull.length;
    per += Math.hypot(hull[j] - x, hull[j + 1] - z);
    cx += x; cz += z;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const h = hull.length / 2;
  return { y: y0, girth: per, cx: cx / h, cz: cz / h, width: maxX - minX, depth: maxZ - minZ, count: n };
}

/** Andrew's monotone chain on a flat [x, z, x, z, ...] array; returns the hull the same way, counter-clockwise. */
export function convexHull(flat: number[]): number[] {
  const n = flat.length / 2;
  const idx = Array.from({ length: n }, (_, i) => i);
  idx.sort((a, b) => flat[a * 2] - flat[b * 2] || flat[a * 2 + 1] - flat[b * 2 + 1]);
  const cross = (o: number, a: number, b: number) =>
    (flat[a * 2] - flat[o * 2]) * (flat[b * 2 + 1] - flat[o * 2 + 1]) -
    (flat[a * 2 + 1] - flat[o * 2 + 1]) * (flat[b * 2] - flat[o * 2]);
  const lower: number[] = [];
  for (const i of idx) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], i) <= 0) lower.pop();
    lower.push(i);
  }
  const upper: number[] = [];
  for (let k = idx.length - 1; k >= 0; k--) {
    const i = idx[k];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], i) <= 0) upper.pop();
    upper.push(i);
  }
  lower.pop(); upper.pop();
  const out: number[] = [];
  for (const i of lower.concat(upper)) out.push(flat[i * 2], flat[i * 2 + 1]);
  return out;
}

// ---------------------------------------------------------------- the body

/**
 * `jointY(name)` gives a joint's bind-pose world position or null. The aosrig names are used; a body that
 * lacks one falls back to proportions of the mesh height, so a strange rig still gets a usable fit.
 */
export function measureBody(
  all: ArrayLike<number>,
  joint: (name: string) => [number, number, number] | null,
  mask?: ArrayLike<number>,
): BodyMeasures {
  // Drop the masked-out vertices (arms, hands) before any slab is cut.
  let positions: ArrayLike<number> = all;
  if (mask) {
    const kept: number[] = [];
    for (let v = 0; v < all.length / 3; v++) {
      if (mask[v]) kept.push(all[v * 3], all[v * 3 + 1], all[v * 3 + 2]);
    }
    positions = kept;
  }
  let minY = Infinity, maxY = -Infinity;
  for (let i = 1; i < positions.length; i += 3) {
    const y = positions[i];
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const height = maxY - minY;
  const hips = joint('Hips');
  const chest = joint('Chest');
  const lArm = joint('LeftArm'), rArm = joint('RightArm');
  const foot = joint('LeftFoot') ?? joint('RightFoot');
  const hipsY = hips ? hips[1] : minY + 0.53 * height;
  const chestY = chest ? chest[1] : minY + 0.72 * height;
  const shoulderY = lArm && rArm ? (lArm[1] + rArm[1]) / 2 : minY + 0.8 * height;
  const ankleY = foot ? foot[1] : minY + 0.05 * height;
  const waistY = hipsY + 0.06;
  const shoulderWidth = lArm && rArm ? Math.hypot(lArm[0] - rArm[0], lArm[1] - rArm[1], lArm[2] - rArm[2]) : 0.22 * height;
  return {
    hipsY, chestY, shoulderY, ankleY, waistY,
    hips: measureSlab(positions, hipsY, 0.02),
    waist: measureSlab(positions, waistY, 0.02),
    // The chest slab sits a little under the armpits so the arms (bind pose, hanging) do not join the hull.
    chest: measureSlab(positions, chestY - 0.02, 0.015),
    shoulderWidth,
    floorY: minY,
  };
}

// ---------------------------------------------------------------- the garment

export function measureGarment(positions: ArrayLike<number>, kind: GarmentKind): GarmentMeasures {
  let minY = Infinity, maxY = -Infinity;
  for (let i = 1; i < positions.length; i += 3) {
    const y = positions[i];
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const length = maxY - minY;
  // Trousers: the waistband is the top 4 cm. A top: the torso 60 % down, under the sleeves of a garment
  // authored on an A-pose body (a sleeve in the slab would make the hull far too wide).
  const band = kind === 'lower'
    ? measureSlab(positions, maxY - 0.02, 0.02)
    : measureSlab(positions, maxY - 0.6 * length, 0.02);
  return { kind, topY: maxY, bottomY: minY, length, band };
}

// ---------------------------------------------------------------- the fit

/**
 * Scales `positions` in place (XZ about the band centre, Y about the top) and moves the garment so its band
 * sits where the body's matching band is. Returns what was done, for the panel and the log.
 */
export function fitGarment(
  positions: Float32Array, g: GarmentMeasures, b: BodyMeasures, opts: FitOptions,
): FitResult {
  const lower = g.kind === 'lower';
  // A top's band (60 % down) sits around the waist on most bodies; the chest is only the fallback.
  const bodyBand = lower ? b.waist : (b.waist.girth > 0 ? b.waist : b.chest);
  const bodyGirth = bodyBand.girth > 0 ? bodyBand.girth : (lower ? b.hips.girth : b.hips.girth * 1.05);
  const garmentGirth = g.band.girth;
  const scaleXZ = garmentGirth > 0 && bodyGirth > 0 ? (bodyGirth * opts.ease) / garmentGirth : 1;

  // Trousers reach the ankle from the waist; a top reaches the hip joints from just above the shoulders.
  const bandTopY = lower ? b.waistY + 0.03 : b.shoulderY + 0.04;
  const bodyLength = (lower ? bandTopY - b.ankleY : bandTopY - (b.hipsY - 0.01)) * opts.lengthScale;
  const scaleY = g.length > 0 ? bodyLength / g.length : 1;

  const cx = g.band.cx, cz = g.band.cz, topY = g.topY;
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = (positions[i] - cx) * scaleXZ + cx;
    positions[i + 1] = (positions[i + 1] - topY) * scaleY + topY;
    positions[i + 2] = (positions[i + 2] - cz) * scaleXZ + cz;
  }
  // The band centre lands on the body's band centre; the top on the band's top height.
  const dx = bodyBand.cx - cx;
  const dz = bodyBand.cz - cz;
  const dy = bandTopY - topY;
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] += dx;
    positions[i + 1] += dy;
    positions[i + 2] += dz;
  }
  return { kind: g.kind, scaleXZ, scaleY, dx, dy, dz, bodyGirth, garmentGirth, bodyLength, garmentLength: g.length };
}
