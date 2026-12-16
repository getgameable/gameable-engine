import type { Quat, Vec3 } from '../types';

/**
 * Fitted primitive with local center and capsule orientation (engine local Y).
 *
 * @example const shape: FittedShape = fitBox(new Float32Array([-1,-1,-1,1,1,1]));
 */
export interface FittedShape {
  shape: 'box' | 'sphere' | 'capsule';
  dims: readonly number[];
  center: Vec3;
  rotation: Quat;
}

const identity: Quat = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });

// Shared validation and AABB calculation, all in pre-baked mesh-local metres.
/**
 * Validate mesh vertices and calculate local bounds.
 *
 * @param vertices Packed xyz vertices.
 * @returns Bounds and their center and half-extents.
 */
function bounds(vertices: Float32Array): {
  lo: number[];
  hi: number[];
  center: number[];
  extents: number[];
} {
  if (!vertices.length || vertices.length % 3) throw new Error('Expected nonempty xyz vertices');
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vertices.length; i++) {
    const v = vertices[i];
    if (!Number.isFinite(v)) throw new Error('Vertices must be finite');
    const axis = i % 3;
    lo[axis] = Math.min(lo[axis], v);
    hi[axis] = Math.max(hi[axis], v);
  }
  return {
    lo,
    hi,
    center: lo.map((v, i) => (v + hi[i]) / 2),
    extents: lo.map((v, i) => (hi[i] - v) / 2),
  };
}
/**
 * Convert an xyz array to an engine vector.
 *
 * @param v Three vector coordinates.
 * @returns Engine vector.
 */
function vec(v: number[]): Vec3 {
  return { x: v[0], y: v[1], z: v[2] };
}

/**
 * Fit the local AABB; scale must already be baked into vertices.
 *
 * @param vertices Mesh-local xyz points in metres.
 * @returns Box half-extents and center, with identity rotation.
 * @example const box = fitBox(new Float32Array([-1,-1,-1,1,1,1]));
 */
export function fitBox(vertices: Float32Array): FittedShape {
  const b = bounds(vertices);
  return { shape: 'box', dims: b.extents, center: vec(b.center), rotation: identity };
}

/**
 * Choose the smaller of the incremental sphere and AABB-center sphere.
 *
 * @param vertices Mesh-local xyz points, with scale pre-baked.
 * @returns Enclosing sphere; zero-radius meshes fail.
 * @example const sphere = fitSphere(new Float32Array([-1,0,0,1,0,0]));
 */
export function fitSphere(vertices: Float32Array): FittedShape {
  const b = bounds(vertices);
  const minima = [0, 0, 0],
    maxima = [0, 0, 0];
  for (let i = 3; i < vertices.length; i += 3)
    for (let a = 0; a < 3; a++) {
      if (vertices[i + a] < vertices[minima[a] + a]) minima[a] = i;
      if (vertices[i + a] > vertices[maxima[a] + a]) maxima[a] = i;
    }
  let pair = 0,
    separation = -1;
  for (let a = 0; a < 3; a++) {
    let d = 0;
    for (let k = 0; k < 3; k++) d += (vertices[maxima[a] + k] - vertices[minima[a] + k]) ** 2;
    if (d > separation) {
      separation = d;
      pair = a;
    }
  }
  let center = [0, 1, 2].map((a) => (vertices[minima[pair] + a] + vertices[maxima[pair] + a]) / 2);
  let radius = Math.max(...b.extents),
    other = 0;
  for (let i = 0; i < vertices.length; i += 3) {
    const d = Math.hypot(
      vertices[i] - center[0],
      vertices[i + 1] - center[1],
      vertices[i + 2] - center[2],
    );
    if (d > radius) {
      const next = (radius + d) / 2;
      for (let a = 0; a < 3; a++) center[a] += ((d - next) / d) * (vertices[i + a] - center[a]);
      radius = next;
    }
    other = Math.max(
      other,
      Math.hypot(
        vertices[i] - b.center[0],
        vertices[i + 1] - b.center[1],
        vertices[i + 2] - b.center[2],
      ),
    );
  }
  if (other <= radius) {
    radius = other;
    center = b.center;
  }
  if (radius <= 0) throw new Error('Cannot fit a zero-radius sphere');
  return { shape: 'sphere', dims: [radius], center: vec(center), rotation: identity };
}

/**
 * Fit a longest-bounds-axis capsule, ties X then Y then Z.
 * Expand the radial heuristic to enclose every vertex before applying the length rule.
 *
 * @param vertices Mesh-local xyz points, with scale pre-baked.
 * @returns Capsule radius and cylindrical half-height, with local Y rotated onto its axis.
 * @example const capsule = fitCapsule(new Float32Array([0,-2,0,1,2,0,-1,2,0]));
 */
export function fitCapsule(vertices: Float32Array): FittedShape {
  const b = bounds(vertices);
  let axis = 0;
  for (let a = 1; a < 3; a++) if (b.extents[a] > b.extents[axis]) axis = a;
  const radial = [0, 1, 2].filter((a) => a !== axis);
  let radius = Math.max(b.extents[radial[0]], b.extents[radial[1]]);
  let maxRadial = 0;
  for (let i = 0; i < vertices.length; i += 3) {
    const rho = Math.hypot(
      vertices[i + radial[0]] - b.center[radial[0]],
      vertices[i + radial[1]] - b.center[radial[1]],
    );
    if (rho > radius) radius = (radius + rho) / 2;
    maxRadial = Math.max(maxRadial, rho);
  }
  if (radius <= 0) throw new Error('Cannot fit a zero-radius capsule');
  radius = Math.max(radius, maxRadial);
  let halfHeight = Math.max(0, b.extents[axis] - radius);
  for (let i = 0; i < vertices.length; i += 3) {
    const rho2 = radial.reduce((sum, a) => sum + (vertices[i + a] - b.center[a]) ** 2, 0);
    const z = Math.abs(vertices[i + axis] - b.center[axis]);
    if (rho2 + Math.max(0, z - halfHeight) ** 2 > radius ** 2)
      halfHeight += Math.max(z - Math.sqrt(Math.max(0, radius ** 2 - rho2)) - halfHeight, 1e-8);
  }
  const s = Math.SQRT1_2;
  const rotation =
    axis === 0 ? { x: 0, y: 0, z: -s, w: s } : axis === 2 ? { x: s, y: 0, z: 0, w: s } : identity;
  return {
    shape: 'capsule',
    dims: [radius, Math.max(halfHeight, 1e-8)],
    center: vec(b.center),
    rotation,
  };
}

export { fitKDop } from './kdop';
export { shapeForQuery, shapeForSimulation } from './traceShapes';
export type { CollisionTraceFlag, CollisionShapeSetup } from './traceShapes';
