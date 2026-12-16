/**
 * SKIN HOLD: a per-particle MAX-DISTANCE map that holds part of a garment to the body as if skinned (a
 * cloth max-distance map: 0 follows the skin, a larger value lets the cloth move that far from its skinned rest
 * position, Infinity is free cloth) and ramps it SMOOTHLY into free simulation along the cloth. Decided from geometry,
 * never per character. Two uses (main.ts applyAttachment):
 *  - THE TUCK: a top tucked into the lower garment under it (the garment file's `tucked`, garment_param.py THE TUCK)
 *    has its hem band held: the hem ends at the waistband's top and must not ride up out of it.
 *  - COVERED AND CLOSE (for Sasha's dress under her open puffer): an inner garment's cloth that the
 *    garment over it always covers at rest and that lies close to the skin is held (skinned); the cloth near its own
 *    visible free edges (a hem below the jacket) is simulated; between the two the max distance ramps up along the cloth.
 * The page applies the map with Garment.setSkinAttachment (each held particle bound to the blend of its nearest skin
 * vertices, a weak spring back to its skinned rest position).
 */

export interface HoldOptions {
  /** Max distance (m) where the cloth is held. */
  base: number;
  /** Along the cloth (m) from the held set to free cloth: the max distance grows as base + ramp * (d / ramp)^2, then free. */
  ramp: number;
  /** The spring back to the skinned rest position (fraction of the gap per substep) at the held set, fading over the ramp. */
  spring: number;
}

export const DEFAULT_HOLD: HoldOptions = { base: 0.004, ramp: 0.10, spring: 0.01 };

/**
 * Shortest distance ALONG THE CLOTH (its edges, rest lengths from `rest`) from the `seed` vertices, up to `limit`.
 * The search runs in Float64: with the distances kept in Float32, a vertex whose distance rounded down on
 * storage read as stale when popped (`dv > d[v]`) and was never expanded, so the flood died out part-way (from Sasha's
 * jacket cuff, half the sleeve came back unreachable; the tuck, covered-and-close and rigid-ring ramps were cut short).
 */
export function clothDistance(rest: Float32Array, edges: Uint32Array, seed: ArrayLike<number>, limit: number): Float32Array {
  const n = rest.length / 3;
  const nb: number[][] = Array.from({ length: n }, () => []);
  for (let e = 0; e < edges.length; e += 2) { nb[edges[e]].push(edges[e + 1]); nb[edges[e + 1]].push(edges[e]); }
  const d = new Float64Array(n).fill(Infinity);
  const heap: [number, number][] = [];
  const push = (dv: number, v: number) => {
    heap.push([dv, v]);
    let i = heap.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
  };
  const pop = (): [number, number] => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  for (let k = 0; k < seed.length; k++) { const v = seed[k]; if (d[v] > 0) { d[v] = 0; push(0, v); } }
  while (heap.length) {
    const [dv, v] = pop();
    if (dv > d[v] || dv > limit) continue;
    for (const u of nb[v]) {
      const du = dv + Math.hypot(rest[u * 3] - rest[v * 3], rest[u * 3 + 1] - rest[v * 3 + 1], rest[u * 3 + 2] - rest[v * 3 + 2]);
      if (du < d[u] && du <= limit) { d[u] = du; push(du, u); }
    }
  }
  return Float32Array.from(d);
}

/**
 * The map from each particle's distance along the cloth to the held set (`dHeld`, 0 inside it): base there, growing
 * quadratically (no kink where it starts) to base + ramp at `ramp`, free beyond. `spring` fades linearly to 0 over the
 * ramp. Particles with Infinity are free.
 */
export function holdMap(dHeld: Float32Array, o: HoldOptions = DEFAULT_HOLD): { maxDist: Float32Array; spring: Float32Array; held: number; ramped: number } {
  const n = dHeld.length;
  const maxDist = new Float32Array(n).fill(Infinity), spring = new Float32Array(n);
  let held = 0, ramped = 0;
  for (let i = 0; i < n; i++) {
    const d = dHeld[i];
    if (!(d < o.ramp)) continue;
    const u = d / o.ramp;
    maxDist[i] = o.base + o.ramp * u * u;
    spring[i] = o.spring * (1 - u);
    if (d === 0) held++; else ramped++;
  }
  return { maxDist, spring, held, ramped };
}

/**
 * THE HOLD SPANS THE CLOTH: which tethered particles keep their tether. A tether (ClothSolver.buildTethers)
 * keeps a particle within its rest distance of its nearest PIN (the collar band) and is projected after the hold in every
 * substep; on cloth that the skin hold anchors at its other end (a tucked hem) the two disagree as soon as the body
 * between them lengthens. In the walk Orla's back, collar to tucked hem, grows 14 % (35 -> 40 cm): the tethers pulled
 * the soft ramp just above the hem 4 cm up while the hard-held hem was put back on the waist after the frame, and the
 * band between them tore 5x (her sweater's gaussians a see-through lattice). Every particle nearer along the cloth to
 * the held cloth (`held`: every particle the hold reaches) than to any pin is anchored by the hold and drops its tether;
 * the cloth nearer the collar and everything the hold does not reach (sleeves) keep theirs. Returns per tether whether
 * it stays (1).
 */
export function tethersKept(rest: Float32Array, edges: Uint32Array, pins: ArrayLike<number>, held: ArrayLike<number>,
  tetherVertex: ArrayLike<number>): Uint8Array {
  const keep = new Uint8Array(tetherVertex.length).fill(1);
  if (!pins.length || !held.length) return keep;
  const far = 1e3, dPin = clothDistance(rest, edges, pins, far), dHeld = clothDistance(rest, edges, held, far);
  for (let t = 0; t < tetherVertex.length; t++) { const v = tetherVertex[t]; if (dHeld[v] < dPin[v]) keep[t] = 0; }
  return keep;
}

/** Combine two maps: per particle the tighter max distance (and the stronger spring). */
export function minMap(a: { maxDist: Float32Array; spring: Float32Array } | null, b: { maxDist: Float32Array; spring: Float32Array } | null):
  { maxDist: Float32Array; spring: Float32Array } | null {
  if (!a) return b;
  if (!b) return a;
  const maxDist = new Float32Array(a.maxDist.length), spring = new Float32Array(a.maxDist.length);
  for (let i = 0; i < maxDist.length; i++) { maxDist[i] = Math.min(a.maxDist[i], b.maxDist[i]); spring[i] = Math.max(a.spring[i], b.spring[i]); }
  return { maxDist, spring };
}
