/**
 * THE SHAPE CHECK (made for Sasha's jacket, which was very billowy and wrinkly): how far the simulated cloth strays
 * from the captured garment as the studio carries it (its rest shape skinned with the capture's own bindings.bin: each
 * cloth vertex with the joints and weights of the captured gaussian nearest it at rest), how far it stands off the body
 * against that, and how crumpled it is. Sampled every `every` frames of a running clip.
 */

import type { SkinProxy } from '../body/skinProxy';
import { SkinGrid } from '../sim/skinCollider';

/** The capture's own skinning: every gaussian of the original splat with its four joints and weights, binned. */
export interface StudioSkin { centre: Float32Array; joints: ArrayLike<number>; weights: ArrayLike<number>; grid: SkinGrid }

export function studioSkin(d: { count: number; centre: Float32Array; joints: ArrayLike<number>; weights: ArrayLike<number> }): StudioSkin {
  const grid = new SkinGrid(0.04);
  grid.build({ positions: d.centre, previous: d.centre, normals: new Float32Array(d.count * 3), count: d.count });
  return { centre: d.centre, joints: d.joints, weights: d.weights, grid };
}

export interface ShapeGarment {
  name: string;
  /** The rest shape (what the capture built). */
  rest: Float32Array;
  /** The live solver positions. */
  pos: Float32Array;
  invMass: Float32Array;
  edges: Uint32Array; edgeRest: Float32Array;
  bendPairs: Uint32Array; bendRest: Float32Array;
}

export interface ShapeStats {
  name: string;
  /** Free particles measured (those with a captured gaussian within 5 cm at rest). */
  particles: number;
  /** Distance from the studio-skinned capture, mm: mean and p95 over particles and frames. */
  offShapeMm: number; offShapeP95Mm: number;
  /** Distance from the body (nearest skin vertex), mm: the cloth, and the studio-skinned capture. */
  offBodyMm: number; shapeOffBodyMm: number;
  /** Cloth further out than the studio-skinned capture (its distance off the body minus the capture's), mean of the positive part, mm. */
  billowMm: number;
  /** Bend pairs (corners across an edge) closer than 0.9 their rest, %: creases and crumples. */
  foldPct: number;
  /** Edges shorter than 0.9 their rest, %. */
  squeezePct: number;
}

export function shapeProbe(garments: ShapeGarment[], studio: StudioSkin, skin: SkinProxy, grid: SkinGrid, tick: () => void,
                           frames: number, every = 10): ShapeStats[] {
  const jobs = garments.map((g) => {
    const n = g.rest.length / 3;
    const J = new Uint16Array(n * 4), W = new Float32Array(n * 4), ids: number[] = [];
    for (let i = 0; i < n; i++) {
      if (g.invMass[i] === 0) continue;
      const v = studio.grid.nearest(g.rest[i * 3], g.rest[i * 3 + 1], g.rest[i * 3 + 2], 0.05);
      if (v < 0) continue;
      for (let c = 0; c < 4; c++) { J[i * 4 + c] = studio.joints[v * 4 + c]; W[i * 4 + c] = studio.weights[v * 4 + c]; }
      ids.push(i);
    }
    return { g, J, W, ids, T: new Float32Array(n * 3), off: [] as number[], body: 0, sbody: 0, billow: 0, samples: 0, fold: 0, squeeze: 0, frames: 0 };
  });
  const S = skin.positions;
  const bodyDist = (x: number, y: number, z: number): number => {
    const v = grid.nearest(x, y, z, 0.3);
    return v < 0 ? 0.3 : Math.hypot(x - S[v * 3], y - S[v * 3 + 1], z - S[v * 3 + 2]);
  };
  for (let f = 0; f < frames; f++) {
    tick();
    if (f % every !== every - 1) continue;
    for (const j of jobs) {
      const { g, J, W, T } = j, P = g.pos, R = g.rest;
      for (const i of j.ids) {
        skin.skinPointWith(J, W, i * 4, R[i * 3], R[i * 3 + 1], R[i * 3 + 2], T, i * 3);
        j.off.push(Math.hypot(P[i * 3] - T[i * 3], P[i * 3 + 1] - T[i * 3 + 1], P[i * 3 + 2] - T[i * 3 + 2]));
        const dc = bodyDist(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]), ds = bodyDist(T[i * 3], T[i * 3 + 1], T[i * 3 + 2]);
        j.body += dc; j.sbody += ds; j.billow += Math.max(0, dc - ds); j.samples++;
      }
      let fold = 0, sq = 0;
      const B = g.bendPairs, E = g.edges;
      for (let e = 0; e < g.bendRest.length; e++) {
        const a = B[e * 2], b = B[e * 2 + 1];
        if (Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]) < 0.9 * g.bendRest[e]) fold++;
      }
      for (let e = 0; e < g.edgeRest.length; e++) {
        const a = E[e * 2], b = E[e * 2 + 1];
        if (Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]) < 0.9 * g.edgeRest[e]) sq++;
      }
      j.fold += fold / Math.max(1, g.bendRest.length); j.squeeze += sq / Math.max(1, g.edgeRest.length); j.frames++;
    }
  }
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return jobs.map((j) => {
    const o = Float64Array.from(j.off).sort();
    const mean = o.length ? o.reduce((a, b) => a + b, 0) / o.length : 0;
    const k = Math.max(1, j.samples), fr = Math.max(1, j.frames);
    return {
      name: j.g.name, particles: j.ids.length,
      offShapeMm: r1(mean * 1000), offShapeP95Mm: r1((o[Math.floor(o.length * 0.95)] ?? 0) * 1000),
      offBodyMm: r1((j.body / k) * 1000), shapeOffBodyMm: r1((j.sbody / k) * 1000), billowMm: r1((j.billow / k) * 1000),
      foldPct: r1((j.fold / fr) * 100), squeezePct: r1((j.squeeze / fr) * 100),
    };
  });
}
