/**
 * The sums that put a place where the package says: the file transform that
 * brings the place maker's own units to metres, and open ground's height map
 * as triangles the physics can stand a body on. Pure: tested in node.
 */
import type {
  Quadruple,
  Triple,
  WorldCollision,
  WorldFileTransform,
  WorldLayerTransform,
} from './format.js';

/** Where an object made from one of the place's files stands. */
export interface PlaceTransform {
  /** Metres. */
  readonly position: Triple;
  /** The turn, xyzw. */
  readonly quaternion: Quadruple;
  /** One scale on every axis. */
  readonly scale: number;
}

/**
 * Where the place's files stand, from the record's `fileTransform`:
 *
 *   p = (0, floorOffset, 0) + R (scale * p_file),  R = half a turn about x when `flipY`
 *
 * A half turn about x is how a file whose y points down is stood up: up
 * becomes up and what was in front stays in front (z changes sign with y), so
 * nothing is mirrored.
 *
 * A layer of a world made of several places (`backdrop`, each of `places`) also turns and
 * moves: `p = position + Q * ((0, floorOffset, 0) + R (scale * p_file))`, `Q` the layer's
 * `rotation` when it has one, else a turn of `yaw` degrees about y.
 *
 * @param transform The record's `place.fileTransform`, or a layer's.
 * @returns The position, turn and scale to give the object.
 *
 * @example
 * ```ts
 * import { placeTransformOf } from 'gameable/world';
 *
 * const t = placeTransformOf({ scale: 1.0856, flipY: true, floorOffset: 0.6354 });
 * console.log(t.position, t.quaternion, t.scale); // [0, 0.6354, 0] [1, 0, 0, 0] 1.0856
 * ```
 */
export function placeTransformOf(
  transform: WorldFileTransform &
    Partial<Pick<WorldLayerTransform, 'position' | 'yaw' | 'rotation'>>,
): PlaceTransform {
  const flip: Quadruple = transform.flipY ? [1, 0, 0, 0] : [0, 0, 0, 1];
  const [px, py, pz] = transform.position ?? [0, 0, 0];
  const yaw = transform.yaw ?? 0;
  const whole = transform.rotation ?? null;
  // The place's own transform, exactly as it always was: no turn, no move.
  if (whole === null && yaw === 0) {
    return {
      position: [px, py + transform.floorOffset, pz],
      quaternion: flip,
      scale: transform.scale,
    };
  }
  // The whole turn when the package gives one, else the heading: a turn about y, as three's
  // `rotation.y` of `yaw` degrees.
  const half = (yaw * Math.PI) / 360;
  const [qx, qy, qz, qw]: Quadruple = whole ?? [0, Math.sin(half), 0, Math.cos(half)];
  // The lift, turned with the layer (a layer that leans lifts along its own up).
  const f = transform.floorOffset;
  const lift: Triple = [
    2 * (qx * qy - qw * qz) * f,
    (1 - 2 * (qx * qx + qz * qz)) * f,
    2 * (qy * qz + qw * qx) * f,
  ];
  const [fx, fy, fz, fw] = flip;
  return {
    position: [px + lift[0], py + lift[1], pz + lift[2]],
    // The turn after the flip: Q * F.
    quaternion: [
      qw * fx + qx * fw + qy * fz - qz * fy,
      qw * fy - qx * fz + qy * fw + qz * fx,
      qw * fz + qx * fy - qy * fx + qz * fw,
      qw * fw - qx * fx - qy * fy - qz * fz,
    ],
    scale: transform.scale,
  };
}

/**
 * The same transform as one matrix, sixteen numbers column by column (three's order): what
 * takes a point of a layer's file to the world's frame. A layer's points are put through it
 * once, when they arrive, so every layer of a world is in one frame and sorts as one.
 *
 * @param transform A layer's `fileTransform` (or the place's own).
 * @returns The matrix.
 *
 * @example
 * ```ts
 * import { layerMatrixOf } from 'gameable/world';
 *
 * const m = layerMatrixOf({ scale: 2, flipY: false, floorOffset: 0, position: [10, 0, 0], yaw: 90 });
 * // the file's (0, 0, 1) stands at (12, 0, 0) in the world: +z turned to +x, twice as far, moved
 * console.log(m[8] + m[12], m[9] + m[13], m[10] + m[14]);
 * ```
 */
export function layerMatrixOf(
  transform: WorldFileTransform &
    Partial<Pick<WorldLayerTransform, 'position' | 'yaw' | 'rotation'>>,
): number[] {
  const { position, quaternion, scale } = placeTransformOf(transform);
  const [x, y, z, w] = quaternion;
  const xx = x * x;
  const yy = y * y;
  const zz = z * z;
  return [
    (1 - 2 * (yy + zz)) * scale,
    2 * (x * y + w * z) * scale,
    2 * (x * z - w * y) * scale,
    0,
    2 * (x * y - w * z) * scale,
    (1 - 2 * (xx + zz)) * scale,
    2 * (y * z + w * x) * scale,
    0,
    2 * (x * z + w * y) * scale,
    2 * (y * z - w * x) * scale,
    (1 - 2 * (xx + yy)) * scale,
    0,
    position[0],
    position[1],
    position[2],
    1,
  ];
}

/**
 * Bring points from one of the place's files to the package's metres, in place.
 *
 * @param transform The record's `place.fileTransform`.
 * @param positions Points, three numbers each; changed in place.
 * @returns Nothing.
 *
 * @example
 * ```ts
 * import { applyFileTransform } from 'gameable/world';
 *
 * const points = new Float32Array([0, 1, 2]);
 * applyFileTransform({ scale: 2, flipY: true, floorOffset: 0.5 }, points);
 * console.log([...points]); // [0, -1.5, -4]
 * ```
 */
export function applyFileTransform(transform: WorldFileTransform, positions: Float32Array): void {
  const { scale, floorOffset } = transform;
  const sign = transform.flipY ? -1 : 1;
  for (let i = 0; i + 2 < positions.length; i += 3) {
    positions[i] = (positions[i] ?? 0) * scale;
    positions[i + 1] = (positions[i + 1] ?? 0) * scale * sign + floorOffset;
    positions[i + 2] = (positions[i + 2] ?? 0) * scale * sign;
  }
}

/**
 * Open ground's height map as triangles, facing up, in metres.
 *
 * The map is `rows` rows of `columns` heights, row by row; sample (column, row)
 * stands at `origin + (column * cell, height, row * cell)`.
 *
 * @param heights The heights, `columns * rows` of them.
 * @param map The record's `place.collision` for a height map.
 * @returns Points and triangle indices for a static collision mesh.
 * @throws {Error} When there are fewer heights than the record says.
 *
 * @example
 * ```ts
 * import { heightsToMesh } from 'gameable/world';
 *
 * const mesh = heightsToMesh(new Float32Array([0, 0, 0, 1]), {
 *   shape: 'heightfield', file: 'place/heights.bin', columns: 2, rows: 2, cell: 1, origin: [0, 0, 0],
 * });
 * console.log(mesh.positions.length / 3, mesh.indices.length / 3); // 4 points, 2 triangles
 * ```
 */
export function heightsToMesh(
  heights: Float32Array,
  map: Extract<WorldCollision, { shape: 'heightfield' }>,
): { positions: Float32Array; indices: Uint32Array } {
  const { columns, rows, cell, origin } = map;
  if (heights.length < columns * rows) {
    throw new Error(
      `world: the height map holds ${String(heights.length)} heights and the record says ` +
        `${String(columns)} by ${String(rows)}`,
    );
  }
  const positions = new Float32Array(columns * rows * 3);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const at = row * columns + column;
      positions[at * 3] = origin[0] + column * cell;
      positions[at * 3 + 1] = origin[1] + (heights[at] ?? 0);
      positions[at * 3 + 2] = origin[2] + row * cell;
    }
  }
  const indices = new Uint32Array((columns - 1) * (rows - 1) * 6);
  let w = 0;
  for (let row = 0; row + 1 < rows; row += 1) {
    for (let column = 0; column + 1 < columns; column += 1) {
      const a = row * columns + column;
      const b = a + 1;
      const d = a + columns;
      const e = d + 1;
      indices[w++] = a;
      indices[w++] = d;
      indices[w++] = b;
      indices[w++] = b;
      indices[w++] = d;
      indices[w++] = e;
    }
  }
  return { positions, indices };
}

/** Half the width of a level floor's solid slab, and how far along +x its middle stands, metres. */
const SLAB_HALF = 4000;
const SLAB_ASIDE = 2000;

/**
 * The solid slab under a level floor without end: a box far wider than any walk limit, its
 * top at the floor's height.
 *
 * Its middle stands 2 km to one side of the world's middle, on purpose. A wheel that crosses
 * one of a very wide box's corner-to-corner lines is, once in some hundreds of crossings,
 * told the ground is a few centimetres higher than it is: a bike pulling away over the middle
 * of a slab 4 km wide was thrown up 3 cm and counted a knock (8 of 3,001 pull-aways; none on
 * a slab 1 km wide, which is too small for a thing that drives). Set aside, the slab's
 * corner-to-corner lines pass 1.4 km from the world's middle and it still reaches 2 km every
 * way (none of 3,001 pull-aways).
 *
 * @param height The floor's height, metres.
 * @returns The box's half sizes and where its middle is.
 *
 * @example
 * ```ts
 * import { plainSlab } from './plain.js';
 *
 * const slab = plainSlab(0); // { dims: [4000, 1, 4000], position: [2000, -1, 0] }
 * ```
 */
export function plainSlab(height: number): {
  dims: [number, number, number];
  position: [number, number, number];
} {
  return { dims: [SLAB_HALF, 1, SLAB_HALF], position: [SLAB_ASIDE, height - 1, 0] };
}
