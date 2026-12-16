/**
 * Bodies fitted to a model: the shape built from the model's own geometry.
 *
 * A guest asks for one with an `add-body` whose `shape.asset` names a model (the
 * SDK's `body.fit`). The page draws that model, so it is the one host that can
 * read its triangles; these helpers turn them into the points the physics
 * module builds a `convex` or `mesh` body from. Everything here runs when a
 * body is fitted, a structural change like a spawn, so allocating is fine.
 */
import { Matrix4, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Object3D } from 'three/webgpu';

/** The ways a body can be fitted, in the physics module's spelling. */
export type FitKind = 'box' | 'convex' | 'mesh';

/** A model's triangles in its own frame. */
export interface ModelGeometry {
  /** Vertex positions, stride 3, metres. */
  positions: Float32Array;
  /** Three indices per triangle into {@link ModelGeometry.positions}. */
  indices: Uint32Array;
}

/** The physics module's arguments for a fitted shape. */
export interface FittedShape {
  /** `convex` for a box or a hull, `mesh` for triangles. */
  shape: 'convex' | 'mesh';
  /** Points in the body's own frame, stride 3. */
  points: Float32Array;
  /** Triangles, for a `mesh`. */
  indices?: Uint32Array;
}

/** The thinnest a fitted box is on any axis, metres: a flat model still collides. */
export const MIN_FIT_THICKNESS = 0.02;

/** Points a hull is built from at most; a denser model is sampled evenly. */
export const MAX_HULL_POINTS = 4096;

/**
 * Every mesh under a model, as triangles in the model's parent frame.
 *
 * The model's own transform is included, as it is when the model hangs under an
 * entity, and the entity's scale is applied on top, so the result is in the
 * body's frame: the entity's position and rotation, not its scale.
 *
 * @param model The model's root, as the asset loaded it.
 * @param sx The entity's scale on x.
 * @param sy The entity's scale on y.
 * @param sz The entity's scale on z.
 * @returns The triangles, or null when the model has no mesh.
 */
export function modelGeometry(
  model: Object3D,
  sx: number,
  sy: number,
  sz: number,
): ModelGeometry | null {
  const meshes: { geometry: BufferGeometry; matrix: Matrix4 }[] = [];
  let vertices = 0;
  let triangles = 0;
  model.traverse((node) => {
    const mesh = node as Object3D & { isMesh?: boolean; geometry?: BufferGeometry };
    const position = mesh.geometry?.getAttribute('position');
    if (mesh.isMesh !== true || mesh.geometry === undefined || position === undefined) return;
    // Up to the model's root, which is included: that is the frame it is drawn in.
    const matrix = new Matrix4();
    const local = new Matrix4();
    for (let at: Object3D | null = node; at !== null; at = at === model ? null : at.parent) {
      local.compose(at.position, at.quaternion, at.scale);
      matrix.premultiply(local);
    }
    meshes.push({ geometry: mesh.geometry, matrix });
    vertices += position.count;
    const index = mesh.geometry.getIndex();
    triangles += Math.floor((index === null ? position.count : index.count) / 3);
  });
  if (vertices === 0) return null;

  const positions = new Float32Array(vertices * 3);
  const indices = new Uint32Array(triangles * 3);
  const v = new Vector3();
  let base = 0;
  let t = 0;
  for (const { geometry, matrix } of meshes) {
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i += 1) {
      v.fromBufferAttribute(position, i).applyMatrix4(matrix);
      positions[(base + i) * 3] = v.x * sx;
      positions[(base + i) * 3 + 1] = v.y * sy;
      positions[(base + i) * 3 + 2] = v.z * sz;
    }
    const index = geometry.getIndex();
    const count = Math.floor((index === null ? position.count : index.count) / 3) * 3;
    for (let i = 0; i < count; i += 1) indices[t + i] = base + (index === null ? i : index.getX(i));
    t += count;
    base += position.count;
  }
  return { positions, indices };
}

/**
 * The eight corners of the points' bounds, at least {@link MIN_FIT_THICKNESS} on every axis.
 *
 * @param positions Points, stride 3.
 * @returns The corners, stride 3.
 */
export function boundsCorners(positions: Float32Array): Float32Array {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < positions.length; i += 3) {
    for (let axis = 0; axis < 3; axis += 1) {
      const value = positions[i + axis];
      if (value < min[axis]) min[axis] = value;
      if (value > max[axis]) max[axis] = value;
    }
  }
  for (let axis = 0; axis < 3; axis += 1) {
    const short = MIN_FIT_THICKNESS - (max[axis] - min[axis]);
    if (short > 0) {
      min[axis] -= short / 2;
      max[axis] += short / 2;
    }
  }
  const corners = new Float32Array(24);
  for (let corner = 0; corner < 8; corner += 1) {
    corners[corner * 3] = (corner & 1) === 0 ? min[0] : max[0];
    corners[corner * 3 + 1] = (corner & 2) === 0 ? min[1] : max[1];
    corners[corner * 3 + 2] = (corner & 4) === 0 ? min[2] : max[2];
  }
  return corners;
}

/**
 * The shape a body is fitted with.
 *
 * A box is the hull of the model's bounds, so it keeps the model's own origin
 * (a house stands on its base, not on its middle). A hull of a dense model is
 * built from an even sample of its points. A model too small for what was asked
 * (too few points for a hull, no triangles for a mesh) gets its bounds.
 *
 * @param kind How the body is fitted.
 * @param model The model's triangles in the body's frame.
 * @returns The physics module's arguments.
 */
export function fitShape(kind: FitKind, model: ModelGeometry): FittedShape {
  const count = model.positions.length / 3;
  if (kind === 'mesh' && model.indices.length >= 3) {
    return { shape: 'mesh', points: model.positions, indices: model.indices };
  }
  if (kind === 'convex' && count >= 4) {
    if (count <= MAX_HULL_POINTS) return { shape: 'convex', points: model.positions };
    // An even sample, plus the furthest point each of 26 ways, so the sample
    // keeps the model's corners and its hull is not cut short at the eaves.
    const step = count / MAX_HULL_POINTS;
    const sample = new Float32Array((MAX_HULL_POINTS + 26) * 3);
    for (let i = 0; i < MAX_HULL_POINTS; i += 1) {
      const from = Math.floor(i * step) * 3;
      sample[i * 3] = model.positions[from];
      sample[i * 3 + 1] = model.positions[from + 1];
      sample[i * 3 + 2] = model.positions[from + 2];
    }
    let o = MAX_HULL_POINTS * 3;
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dz = -1; dz <= 1; dz += 1) {
          if (dx === 0 && dy === 0 && dz === 0) continue;
          let best = 0;
          let furthest = -Infinity;
          for (let i = 0; i < model.positions.length; i += 3) {
            const reach =
              dx * model.positions[i] + dy * model.positions[i + 1] + dz * model.positions[i + 2];
            if (reach > furthest) {
              furthest = reach;
              best = i;
            }
          }
          sample[o] = model.positions[best];
          sample[o + 1] = model.positions[best + 1];
          sample[o + 2] = model.positions[best + 2];
          o += 3;
        }
      }
    }
    return { shape: 'convex', points: sample };
  }
  return { shape: 'convex', points: boundsCorners(model.positions) };
}
