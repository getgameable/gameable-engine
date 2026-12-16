/** Topology helpers: turn a triangle soup into the constraint lists the solver wants. */

import type { ClothGeometry } from '../sim/types';

/**
 * Build unique edges (stretch constraints) and opposite-corner pairs (bending).
 *
 * Bending is modelled as a plain distance constraint between the two corners that the
 * triangles of an interior edge do not share. It is the cheapest bending model that
 * still resists folding, it needs no dihedral angle and no extra state, and with XPBD
 * compliance it is soft enough to let cloth crease. Rest length is taken from the
 * geometry as given, so a garment exported in its rest shape keeps its drape.
 */
export function buildClothGeometry(
  positions: Float32Array,
  indices: Uint32Array,
  uvs: Float32Array,
): ClothGeometry {
  const triCount = indices.length / 3;
  const edgeMap = new Map<number, number>();   // key -> edge index
  const edgeA: number[] = [];
  const edgeB: number[] = [];
  const edgeOpposite: number[] = [];           // first triangle's opposite corner
  const bendA: number[] = [];
  const bendB: number[] = [];

  const vCount = positions.length / 3;
  const key = (a: number, b: number) => (a < b ? a * vCount + b : b * vCount + a);

  const addEdge = (a: number, b: number, opp: number) => {
    const k = key(a, b);
    const existing = edgeMap.get(k);
    if (existing === undefined) {
      edgeMap.set(k, edgeA.length);
      edgeA.push(a); edgeB.push(b); edgeOpposite.push(opp);
    } else {
      // Second triangle on this edge: the two opposite corners form a bend pair.
      const other = edgeOpposite[existing];
      if (other !== opp) { bendA.push(other); bendB.push(opp); }
    }
  };

  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3], i1 = indices[t * 3 + 1], i2 = indices[t * 3 + 2];
    addEdge(i0, i1, i2);
    addEdge(i1, i2, i0);
    addEdge(i2, i0, i1);
  }

  const edges = new Uint32Array(edgeA.length * 2);
  const edgeRest = new Float32Array(edgeA.length);
  for (let e = 0; e < edgeA.length; e++) {
    edges[e * 2] = edgeA[e]; edges[e * 2 + 1] = edgeB[e];
    edgeRest[e] = dist(positions, edgeA[e], edgeB[e]);
  }
  const bendPairs = new Uint32Array(bendA.length * 2);
  const bendRest = new Float32Array(bendA.length);
  for (let b = 0; b < bendA.length; b++) {
    bendPairs[b * 2] = bendA[b]; bendPairs[b * 2 + 1] = bendB[b];
    bendRest[b] = dist(positions, bendA[b], bendB[b]);
  }

  return { positions, indices, uvs, edges, edgeRest, bendPairs, bendRest };
}

function dist(p: Float32Array, a: number, b: number): number {
  const dx = p[a * 3] - p[b * 3], dy = p[a * 3 + 1] - p[b * 3 + 1], dz = p[a * 3 + 2] - p[b * 3 + 2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** Triangulate a quad list as (0,1,2) (0,2,3) — the convention of the asset contract. */
export function triangulateQuads(quads: Uint32Array): Uint32Array {
  const q = quads.length / 4;
  const tris = new Uint32Array(q * 6);
  for (let i = 0; i < q; i++) {
    const a = quads[i * 4], b = quads[i * 4 + 1], c = quads[i * 4 + 2], d = quads[i * 4 + 3];
    tris[i * 6] = a; tris[i * 6 + 1] = b; tris[i * 6 + 2] = c;
    tris[i * 6 + 3] = a; tris[i * 6 + 4] = c; tris[i * 6 + 5] = d;
  }
  return tris;
}
