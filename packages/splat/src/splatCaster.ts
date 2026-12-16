/**
 * A mesh that stands in for a splat in the shadow maps. A splat has no triangles to draw into a
 * depth map, so its opaque gaussians are sorted into small cubes, once, and the cubes' outer faces
 * become one mesh in the splat's own space. From there it casts as any other mesh does.
 */
import { BufferAttribute, BufferGeometry } from 'three/webgpu';

/** What {@link casterGeometryFromGaussians} reads of a splat. */
export interface CasterCloud {
  /** Centres, three per gaussian, in the splat's own space. */
  readonly positions: ArrayLike<number>;
  /** RGBA per gaussian (alpha = opacity), multiplied by `colorScale` to reach 0..1. */
  readonly colors: ArrayLike<number>;
  /** Multiplier on `colors`. Defaults to 1/255. */
  readonly colorScale?: number;
}

/** Options for {@link casterGeometryFromGaussians}. */
export interface CasterGeometryOptions {
  /** The cubes' side, in the splat's units. Defaults to 0.05. */
  readonly voxelSize?: number;
  /** Gaussians fainter than this opacity are left out. Defaults to 0.5. */
  readonly minOpacity?: number;
  /** A cube needs this many gaussians, so a stray floater casts nothing. Defaults to 2. */
  readonly minPerVoxel?: number;
  /**
   * The most triangles the mesh may have. Counted before anything is allocated: over it, a
   * {@link CasterTooLargeError} is thrown instead of building the mesh. Defaults to no limit.
   */
  readonly maxTriangles?: number;
}

/** Thrown by {@link casterGeometryFromGaussians} when the mesh would pass `maxTriangles`. */
export class CasterTooLargeError extends RangeError {
  /**
   * @param triangles How many triangles the mesh would have had.
   * @param max The limit it passed.
   */
  constructor(
    readonly triangles: number,
    readonly max: number,
  ) {
    super(`the stand-in mesh would have ${String(triangles)} triangles, over ${String(max)}`);
    this.name = 'CasterTooLargeError';
  }
}

/** Each face of a cube: the way to the neighbour that hides it, and its corners, wound outward. */
const FACES: readonly (readonly [
  readonly [number, number, number],
  readonly (readonly [number, number, number])[],
])[] = [
  [
    [1, 0, 0],
    [
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
      [1, 0, 1],
    ],
  ],
  [
    [-1, 0, 0],
    [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0],
    ],
  ],
  [
    [0, 1, 0],
    [
      [0, 1, 0],
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
    ],
  ],
  [
    [0, -1, 0],
    [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
    ],
  ],
  [
    [0, 0, 1],
    [
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
  ],
  [
    [0, 0, -1],
    [
      [0, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
      [1, 0, 0],
    ],
  ],
];

/**
 * Build the stand-in mesh for a splat's shadow: the outer faces of the cubes its opaque gaussians
 * fill.
 *
 * @param cloud The splat's gaussians.
 * @param options Cube size, and which gaussians count.
 * @returns The geometry, in the splat's own space, or null when no cube is filled.
 *
 * @example
 * ```ts
 * import { casterGeometryFromGaussians } from 'gameable/splat';
 *
 * const geometry = casterGeometryFromGaussians({ positions, colors }, { voxelSize: 0.08 });
 * console.log(geometry?.index?.count);
 * ```
 */
export function casterGeometryFromGaussians(
  cloud: CasterCloud,
  options: CasterGeometryOptions = {},
): BufferGeometry | null {
  const voxel = options.voxelSize ?? 0.05;
  if (!(voxel > 0)) throw new RangeError('voxelSize must be above 0');
  const minOpacity = options.minOpacity ?? 0.5;
  const minPerVoxel = options.minPerVoxel ?? 2;
  const scale = cloud.colorScale ?? 1 / 255;
  const { positions, colors } = cloud;
  const count = Math.floor(positions.length / 3);

  // The opaque gaussians' box, so a cube's number stays small and exact.
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i += 1) {
    if (colors[i * 4 + 3] * scale < minOpacity) continue;
    for (let axis = 0; axis < 3; axis += 1) {
      const value = positions[i * 3 + axis];
      if (value < min[axis]) min[axis] = value;
      if (value > max[axis]) max[axis] = value;
    }
  }
  if (!Number.isFinite(min[0])) return null;
  const nx = Math.floor((max[0] - min[0]) / voxel) + 1;
  const ny = Math.floor((max[1] - min[1]) / voxel) + 1;
  const nz = Math.floor((max[2] - min[2]) / voxel) + 1;

  const counts = new Map<number, number>();
  for (let i = 0; i < count; i += 1) {
    if (colors[i * 4 + 3] * scale < minOpacity) continue;
    const x = Math.floor((positions[i * 3] - min[0]) / voxel);
    const y = Math.floor((positions[i * 3 + 1] - min[1]) / voxel);
    const z = Math.floor((positions[i * 3 + 2] - min[2]) / voxel);
    const key = x + nx * (y + ny * z);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const filled = (x: number, y: number, z: number): boolean => {
    if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) return false;
    return (counts.get(x + nx * (y + ny * z)) ?? 0) >= minPerVoxel;
  };

  /**
   * A cube's cell, from its key.
   *
   * @param key The cube's key in `counts`.
   * @returns Its x, y and z.
   */
  const cell = (key: number): [number, number, number] => {
    const z = Math.floor(key / (nx * ny));
    const y = Math.floor((key - z * nx * ny) / nx);
    return [key - nx * (y + ny * z), y, z];
  };

  // Count the faces first, so a place is refused before its mesh is allocated.
  let faces = 0;
  for (const [key, inCube] of counts) {
    if (inCube < minPerVoxel) continue;
    const [x, y, z] = cell(key);
    for (const [[dx, dy, dz]] of FACES) if (!filled(x + dx, y + dy, z + dz)) faces += 1;
  }
  if (faces === 0) return null;
  const maxTriangles = options.maxTriangles ?? Infinity;
  if (faces * 2 > maxTriangles) throw new CasterTooLargeError(faces * 2, maxTriangles);

  const vertices = new Float32Array(faces * 12);
  const indices = new Uint32Array(faces * 6);
  let face = 0;
  for (const [key, inCube] of counts) {
    if (inCube < minPerVoxel) continue;
    const [x, y, z] = cell(key);
    for (const [[dx, dy, dz], corners] of FACES) {
      if (filled(x + dx, y + dy, z + dz)) continue;
      const first = face * 4;
      corners.forEach(([cx, cy, cz], corner) => {
        const at = (first + corner) * 3;
        vertices[at] = min[0] + (x + cx) * voxel;
        vertices[at + 1] = min[1] + (y + cy) * voxel;
        vertices[at + 2] = min[2] + (z + cz) * voxel;
      });
      indices.set([first, first + 1, first + 2, first, first + 2, first + 3], face * 6);
      face += 1;
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(vertices, 3));
  geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();
  return geometry;
}
