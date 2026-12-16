/**
 * A body made of a creature's own points, for the shadows. A shadow is cast by a mesh, and a creature rigged by hand
 * comes without one (its package has no `body.glb`): it stood in a lit place with nothing on the floor but a small
 * patch under each foot. Here its points are sorted into small cubes, the cubes' outer faces become one mesh, and the
 * mesh is skinned to the joints its points move with, so the shadow walks, waves and turns with the creature. It is
 * never drawn.
 */
import { BufferAttribute, BufferGeometry } from 'three/webgpu';
import type { CreaturePoints } from '../ragdoll/creature.js';

/** Cubes along the creature's longest side: 2.7 cm each on a creature 1.75 m tall. */
const CUBES = 64;
/** A cube needs this many points, so a stray one casts nothing. */
const MIN_POINTS = 2;
/** The most points read: a cube of the surface holds many, so one in a few says the same. */
const POINTS_READ = 250_000;

/**
 * One point in how many to read of a creature with this many.
 *
 * @param points How many it has.
 * @returns The step, 1 or more.
 * @example
 * ```ts
 * console.log(pointsStep(900_000)); // 3
 * ```
 */
export const pointsStep = (points: number): number => Math.max(1, Math.floor(points / POINTS_READ));

/**
 * The body: the outer faces of the cubes the points fill, every corner carried by the joints of the points round it.
 *
 * @param points The creature's points at rest in its own frame, each with the joint that carries most of it.
 * @returns The geometry (`position`, `skinIndex`, `skinWeight`, an index), or null when the points fill nothing.
 * @example
 * ```ts
 * const geometry = bodyOfPoints({ count, centers, joint });
 * // new SkinnedMesh(geometry, material).bind(skeleton)
 * ```
 */
export function bodyOfPoints(points: CreaturePoints): BufferGeometry | null {
  const { count, centers, joint } = points;
  if (count === 0) return null;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  let joints = 0;
  for (let i = 0; i < count; i++) {
    for (let a = 0; a < 3; a++) {
      const v = centers[i * 3 + a];
      if (v < lo[a]) lo[a] = v;
      if (v > hi[a]) hi[a] = v;
    }
    if (joint[i] >= joints) joints = joint[i] + 1;
  }
  const cube = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / CUBES;
  if (!(cube > 0) || !Number.isFinite(cube)) return null;
  // One empty cube all round, so a neighbour is always inside the grid.
  const size = [0, 1, 2].map((a) => Math.floor((hi[a] - lo[a]) / cube) + 3);
  const stride = [1, size[0], size[0] * size[1]];
  const cells = size[0] * size[1] * size[2];
  const cellOf = (i: number): number =>
    (Math.floor((centers[i * 3] - lo[0]) / cube) + 1) * stride[0] +
    (Math.floor((centers[i * 3 + 1] - lo[1]) / cube) + 1) * stride[1] +
    (Math.floor((centers[i * 3 + 2] - lo[2]) / cube) + 1) * stride[2];

  const inCell = new Uint32Array(cells);
  for (let i = 0; i < count; i++) inCell[cellOf(i)]++;
  // Each filled cube's place in the tally of its points' joints, plus one; 0 for an empty cube.
  const slot = new Uint32Array(cells);
  let filled = 0;
  for (let c = 0; c < cells; c++) if (inCell[c] >= MIN_POINTS) slot[c] = ++filled;
  if (filled === 0) return null;
  const tally = new Uint32Array(filled * joints);
  for (let i = 0; i < count; i++) {
    const s = slot[cellOf(i)];
    if (s > 0) tally[(s - 1) * joints + joint[i]]++;
  }

  const positions: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const index: number[] = [];
  /** A corner's vertex, plus one: the corner of a cell nearest the grid's start stands for the cell. */
  const vertexAt = new Uint32Array(cells);
  const sums = new Float64Array(joints);
  const corner = (c: number): number => {
    if (vertexAt[c] > 0) return vertexAt[c] - 1;
    const z = Math.floor(c / stride[2]);
    const y = Math.floor((c - z * stride[2]) / stride[1]);
    const x = c - z * stride[2] - y * stride[1];
    positions.push(lo[0] + (x - 1) * cube, lo[1] + (y - 1) * cube, lo[2] + (z - 1) * cube);
    // The points of the (up to) eight cubes that meet here say which joints carry it.
    sums.fill(0);
    for (let k = 0; k < 8; k++) {
      const s = slot[c - (k & 1) - ((k >> 1) & 1) * stride[1] - ((k >> 2) & 1) * stride[2]];
      if (s > 0) for (let j = 0; j < joints; j++) sums[j] += tally[(s - 1) * joints + j];
    }
    const carried: [number, number][] = [];
    for (let k = 0; k < 4; k++) {
      let best = 0;
      for (let j = 1; j < joints; j++) if (sums[j] > sums[best]) best = j;
      carried.push([best, sums[best]]);
      sums[best] = 0;
    }
    const whole = carried.reduce((a, [, w]) => a + w, 0);
    for (const [j, w] of carried) {
      skinIndex.push(w > 0 ? j : 0);
      skinWeight.push(w / whole);
    }
    vertexAt[c] = positions.length / 3;
    return vertexAt[c] - 1;
  };
  for (let c = 0; c < cells; c++) {
    if (slot[c] === 0) continue;
    for (let a = 0; a < 3; a++) {
      const u = stride[(a + 1) % 3];
      const v = stride[(a + 2) % 3];
      for (const out of [1, 0]) {
        if (slot[c + (out ? stride[a] : -stride[a])] > 0) continue;
        // The face's four corners, wound so it faces out.
        const at = c + (out ? stride[a] : 0);
        const [p, q, r, s] = [corner(at), corner(at + u), corner(at + u + v), corner(at + v)];
        if (out) index.push(p, q, r, p, r, s);
        else index.push(p, r, q, p, s, r);
      }
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(skinIndex), 4));
  geometry.setAttribute('skinWeight', new BufferAttribute(new Float32Array(skinWeight), 4));
  geometry.setIndex(new BufferAttribute(new Uint32Array(index), 1));
  return geometry;
}
