/**
 * The SKIN ATTACHMENT of a one-piece garment (a jumpsuit / boilersuit / overall).
 *
 * A one-piece hangs from its collar like a top, but a real boilersuit is also held at the WAIST (its waist seam / belt
 * sits on the hips) and its CROTCH seam sits close under the body's crotch: nothing else holds 1.5 m of cloth. Here every
 * particle of the trunk and the legs gets a MAX DISTANCE from its rest position skinned with the body (a cloth
 * "max distance" map; ClothSolver.applyAttachments): about a centimetre on the waist ring and at the crotch, opening up
 * with the distance from them (the legs below the knee swing and fold freely within a hand's width, the chest is
 * free), plus a weak spring back to that skinned rest shape so the hems settle back onto the shoes and the legs do not
 * drift at rest. The sleeves (cloth over the arm bones) are left alone. Chosen BY TYPE (the garment file's
 * `garmentType`), never per character: any future one-piece gets it.
 */

/** Garment types (the garment file's `garmentType`) that are one piece from the collar to the legs. */
export const ONE_PIECE_TYPES = new Set(['jumpsuit', 'overall', 'boilersuit']);

export interface AttachOptions {
  /** Max distance on the waist ring and at the crotch, metres. */
  base: number;
  /** Half-height of the waist ring / radius about the crotch held at `base`, metres. */
  band: number;
  /** Below the waist: the max distance grows by this per metre away from the waist ring / the crotch. */
  slopeBelow: number;
  /** Above the waist: growth per metre (the chest hangs from the collar, the waist only steadies it). */
  slopeAbove: number;
  /** Above the waist further than this: not attached at all. */
  freeAbove: number;
  /** Cap on the max distance, metres. */
  maxCap: number;
  /** The spring back to the skinned rest shape: the fraction of the gap closed per substep (0 = none). */
  spring: number;
  /** Within this distance of the crotch a particle's target blends into the crotch's own skin (1 at the crotch, 0 here). */
  crotchMixRadius: number;
  /** Mesh collision ignores a particle deeper than this behind its picked skin plane (ClothSolver.skinDepthCutoff). */
  depthCutoff: number;
}

export const DEFAULT_ATTACH: AttachOptions = {
  base: 0.012, band: 0.02, slopeBelow: 0.2, slopeAbove: 0.5, freeAbove: 0.25, maxCap: 0.12, spring: 0.002, crotchMixRadius: 0.15, depthCutoff: 0.02,
};

/**
 * The body's crotch in the rest pose: the lowest skin vertex within `half` of the midline x (the hips' x), between
 * `yMin` and the hips. Null when no skin vertex qualifies.
 */
export function findCrotch(skinRest: Float32Array, hipsX: number, hipsY: number, half = 0.015, yMin = 0.3): [number, number, number] | null {
  let best = -1, by = Infinity;
  for (let v = 0; v < skinRest.length / 3; v++) {
    const x = skinRest[v * 3], y = skinRest[v * 3 + 1];
    if (Math.abs(x - hipsX) > half || y < yMin || y >= hipsY || y >= by) continue;
    by = y; best = v;
  }
  return best < 0 ? null : [skinRest[best * 3], skinRest[best * 3 + 1], skinRest[best * 3 + 2]];
}

/**
 * The garment's waist: the height of its narrowest cross-section (width + depth of the rest vertices within `halfX`
 * of the hips' x, 1.2 cm slabs) between the hips joint and `above` higher. The arms hanging beside the trunk are kept
 * out by `halfX`.
 */
export function findWaist(rest: Float32Array, hipsX: number, hipsY: number, above = 0.15, halfX = 0.17, slab = 0.012): number {
  let bestY = hipsY + 0.05, best = Infinity;
  for (let y = hipsY; y <= hipsY + above + 1e-9; y += slab / 2) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, n = 0;
    for (let i = 0; i < rest.length / 3; i++) {
      const x = rest[i * 3];
      if (Math.abs(rest[i * 3 + 1] - y) > slab / 2 || Math.abs(x - hipsX) > halfX) continue;
      const z = rest[i * 3 + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
      n++;
    }
    if (n < 8) continue;
    const size = (x1 - x0) + (z1 - z0);
    if (size < best) { best = size; bestY = y; }
  }
  return bestY;
}

/**
 * Per particle: the max distance (Infinity = not attached) and the spring. `skip(i)` leaves a particle out (the
 * sleeves: cloth over the arm bones; the pinned band).
 */
export function attachmentMap(rest: Float32Array, crotch: [number, number, number], waistY: number,
                              skip: (i: number) => boolean, o: AttachOptions = DEFAULT_ATTACH): { maxDist: Float32Array; spring: Float32Array } {
  const n = rest.length / 3;
  const maxDist = new Float32Array(n).fill(Infinity), spring = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (skip(i)) continue;
    const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2];
    const dW = Math.abs(y - waistY);
    let d: number, slope: number;
    if (y > waistY) {
      if (dW > o.freeAbove) continue;
      d = dW; slope = o.slopeAbove;
    } else {
      const dC = Math.hypot(x - crotch[0], y - crotch[1], z - crotch[2]);
      d = Math.min(dW, dC); slope = o.slopeBelow;
    }
    maxDist[i] = Math.min(o.maxCap, o.base + slope * Math.max(0, d - o.band));
    spring[i] = o.spring;
  }
  return { maxDist, spring };
}

/** How much of particle `i`'s binding is the crotch's own skin: 1 at the crotch, falling linearly to 0 at `crotchMixRadius`. */
export function crotchShare(rest: Float32Array, i: number, crotch: [number, number, number], o: AttachOptions = DEFAULT_ATTACH): number {
  const d = Math.hypot(rest[i * 3] - crotch[0], rest[i * 3 + 1] - crotch[1], rest[i * 3 + 2] - crotch[2]);
  return Math.max(0, 1 - d / o.crotchMixRadius);
}

/**
 * THE OPEN FRONT (Sasha's puffer swung far open in the walk): a garment whose neck opening runs down below
 * the chest (a jacket, a cardigan, a coat worn open; the V of a shirt ends above it) has two FRONT EDGES. Each front-edge
 * vertex of the left side (the loop's front half, below its top `collarDrop`) is paired with the right side's vertex
 * nearest its mirror image across x = `centreX`; the solver keeps each pair within its rest distance x slack
 * (ClothSolver.setPairTethers): the fronts may close, not swing further apart than a little more than at rest. Chosen
 * from the geometry, never per character; a garment with no such loop gets no pairs.
 * A garment built with an OPEN FRONT (garment_param.py spec `front`: its neck, front edges and hem are one loop, named
 * 'neck + front edges + hem (open front)') names its two front edges itself (`frontEdgeLeft` / `frontEdgeRight`, collar
 * to hem): those are paired along their full length (no collar drop, the hem left out), except THE HEM CORNERS:
 * each named edge's last vertex, where the front edge turns into the hem, is left to the cloth. The
 * marching cut and the snap leave 1-2 mm slivers at those corners, and the tether pulling that one particle toward the
 * other front stretched its sliver 11-12x its rest in Sasha's walk (the jacket's worst edge, "spikes between the legs");
 * left out, her worst edge moved to the underarm crease (8.7x), the fronts held as before (worst pair 1.12x its rest).
 */
export function frontEdgePairs(rest: Float32Array,
                               loops: { name?: string; vertices: number[]; yMin: number; yMax: number; frontEdgeLeft?: number[]; frontEdgeRight?: number[] }[],
                               chestY: number, centreX: number, collarDrop = 0.08, maxGap = 0.3): { a: Uint32Array; b: Uint32Array; rest: Float32Array; loop: string | null } {
  const empty = { a: new Uint32Array(0), b: new Uint32Array(0), rest: new Float32Array(0), loop: null };
  // (an off-the-shoulder neckline runs round the upper arms, below the chest's height at the sides: not an open front)
  // a loop that names its front edges first (a jacket's neck + front edges + hem; a coat's hem open up to the waist)
  const loop = loops.find((l) => !!(l.frontEdgeLeft?.length && l.frontEdgeRight?.length))
    ?? loops.find((l) => (l.name ?? '').startsWith('neck') && !(l.name ?? '').includes('off the shoulder') && l.yMin < chestY);
  if (!loop) return empty;
  let zMin = Infinity, zMax = -Infinity;
  for (const v of loop.vertices) { const z = rest[v * 3 + 2]; zMin = Math.min(zMin, z); zMax = Math.max(zMax, z); }
  const zMid = 0.5 * (zMin + zMax), yTop = loop.yMax - collarDrop;
  let left: number[] = [], right: number[] = [];
  if (loop.frontEdgeLeft?.length && loop.frontEdgeRight?.length) {
    left = loop.frontEdgeLeft.slice(0, -1); right = loop.frontEdgeRight.slice(0, -1);   // the hem corners left out
  } else {
    for (const v of loop.vertices) {
      if (rest[v * 3 + 2] < zMid || rest[v * 3 + 1] > yTop) continue;
      (rest[v * 3] > centreX ? left : right).push(v);
    }
  }
  const a: number[] = [], b: number[] = [], r: number[] = [];
  for (const v of left) {
    const mx = 2 * centreX - rest[v * 3], my = rest[v * 3 + 1], mz = rest[v * 3 + 2];
    let best = -1, bd = Infinity;
    for (const u of right) {
      const d = Math.hypot(rest[u * 3] - mx, rest[u * 3 + 1] - my, rest[u * 3 + 2] - mz);
      if (d < bd) { bd = d; best = u; }
    }
    if (best < 0) continue;
    const d = Math.hypot(rest[v * 3] - rest[best * 3], rest[v * 3 + 1] - rest[best * 3 + 1], rest[v * 3 + 2] - rest[best * 3 + 2]);
    if (d > maxGap) continue;
    a.push(v); b.push(best); r.push(d);
  }
  return { a: Uint32Array.from(a), b: Uint32Array.from(b), rest: Float32Array.from(r), loop: loop.name ?? null };
}
