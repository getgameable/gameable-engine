import type { JoltModule, JoltShape } from './jolt.js';

/** Options shared by the geometry shape builders. */
export interface MeshShapeOptions {
  /**
   * Triangles per BVH leaf. Higher builds faster and uses less memory, lower
   * queries faster. Jolt's own default is 8.
   */
  maxTrianglesPerLeaf?: number;
}

/** Options for {@link convexHullFromPoints}. */
export interface ConvexHullOptions {
  /** Distance, in metres, below which the hull builder merges coplanar faces. */
  hullTolerance?: number;
  /** Maximum convex radius used to round the hull off. */
  maxConvexRadius?: number;
  /**
   * Move the shape's centre of mass by this much, metres, in the shape's own frame: a
   * vehicle's weight sits low, well under the middle of its outline.
   */
  centreOfMassOffset?: readonly [number, number, number];
}

/**
 * Turn indexed triangle geometry into a Jolt `MeshShape`.
 *
 * A `MeshShape` is a triangle soup with a BVH over it: it can only back a
 * **static** body, which is exactly what splat-environment colliders and
 * baked level geometry are. Building one is expensive (it constructs a tree),
 * so build it once at load time and share it across every body that needs it.
 *
 * The returned shape carries one reference owned by *you*. `addBody` takes its
 * own reference, so the shape survives bodies being removed; call
 * `shape.Release()` when the geometry itself is gone.
 *
 * @param jolt The initialised Jolt module.
 * @param positions Vertex positions, stride 3 (x, y, z), in metres.
 * @param indices Triangle indices, three per triangle, into `positions`.
 * @param options Build tuning.
 * @returns A shape with a reference count of one.
 * @throws {Error} When the arrays are malformed or Jolt rejects the mesh.
 *
 * @example
 * ```ts
 * import { loadJolt, meshShapeFromGeometry } from 'gameable/physics';
 *
 * const jolt = await loadJolt();
 * const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1]);
 * const indices = new Uint32Array([0, 1, 2]);
 * const shape = meshShapeFromGeometry(jolt, positions, indices);
 * shape.Release();
 * ```
 */
export function meshShapeFromGeometry(
  jolt: JoltModule,
  positions: Float32Array,
  indices: Uint32Array,
  options: MeshShapeOptions = {},
): JoltShape {
  if (positions.length % 3 !== 0) {
    throw new Error(`positions length ${String(positions.length)} is not a multiple of 3`);
  }
  if (indices.length % 3 !== 0) {
    throw new Error(`indices length ${String(indices.length)} is not a multiple of 3`);
  }
  const vertexCount = positions.length / 3;

  const vertices = new jolt.VertexList();
  const triangles = new jolt.IndexedTriangleList();
  const settings = new jolt.MeshShapeSettings();
  // `push_back` copies into the list, so one scratch vertex and one scratch
  // triangle are enough for the whole mesh. Building a wasm object per vertex
  // is what made baking a splat collider take seconds.
  const vertex = new jolt.Float3(0, 0, 0);
  const triangle = new jolt.IndexedTriangle(0, 0, 0, 0);
  try {
    vertices.reserve(vertexCount);
    for (let i = 0; i < vertexCount; i += 1) {
      vertex.x = positions[i * 3] ?? 0;
      vertex.y = positions[i * 3 + 1] ?? 0;
      vertex.z = positions[i * 3 + 2] ?? 0;
      vertices.push_back(vertex);
    }
    const triangleCount = indices.length / 3;
    triangles.reserve(triangleCount);
    for (let t = 0; t < triangleCount; t += 1) {
      const a = indices[t * 3] ?? 0;
      const b = indices[t * 3 + 1] ?? 0;
      const c = indices[t * 3 + 2] ?? 0;
      if (a >= vertexCount || b >= vertexCount || c >= vertexCount) {
        throw new Error(`triangle ${String(t)} indexes past the ${String(vertexCount)} vertices`);
      }
      triangle.set_mIdx(0, a);
      triangle.set_mIdx(1, b);
      triangle.set_mIdx(2, c);
      triangles.push_back(triangle);
    }
    settings.mTriangleVertices = vertices;
    settings.mIndexedTriangles = triangles;
    settings.mMaxTrianglesPerLeaf = options.maxTrianglesPerLeaf ?? 8;
    settings.Sanitize();
    return createShape(settings, 'mesh');
  } finally {
    jolt.destroy(triangle);
    jolt.destroy(vertex);
    jolt.destroy(settings);
    jolt.destroy(triangles);
    jolt.destroy(vertices);
  }
}

/**
 * Copy a cooked mesh's triangles into an origin-relative buffer for debug drawing.
 *
 * @param jolt The initialised Jolt module.
 * @param shape The cooked mesh shape.
 * @returns Three packed XYZ vertices per triangle.
 *
 * @example
 * ```ts
 * const positions = readCookedMeshTriangles(jolt, shape);
 * console.log(positions.length / 9);
 * ```
 */
export function readCookedMeshTriangles(jolt: JoltModule, shape: JoltShape): Float32Array {
  const rotation = new jolt.Quat(0, 0, 0, 1);
  const scale = new jolt.Vec3(1, 1, 1);
  try {
    // The iterator takes a centre-of-mass pose. Placing the COM at its local
    // offset produces vertices relative to the body origin used by readBodyPose.
    const triangles = new jolt.ShapeGetTriangles(
      shape,
      jolt.AABox.prototype.sBiggest(),
      shape.GetCenterOfMass(),
      rotation,
      scale,
    );
    try {
      // The binding returns the WASM byte address of tightly packed Float3s.
      const address = triangles.GetVerticesData() as number;
      const first = address / Float32Array.BYTES_PER_ELEMENT;
      return jolt.HEAPF32.slice(first, first + triangles.GetNumTriangles() * 9);
    } finally {
      jolt.destroy(triangles);
    }
  } finally {
    jolt.destroy(scale);
    jolt.destroy(rotation);
  }
}

/**
 * Wrap a point cloud in its convex hull.
 *
 * Unlike a mesh shape a convex hull can back a dynamic body, so this is the
 * right shape for props lifted out of a splat scene: feed it the point cloud
 * of the region you want solid and Jolt builds the tightest convex volume
 * around it.
 *
 * The returned shape carries one reference owned by you; see
 * {@link meshShapeFromGeometry}.
 *
 * @param jolt The initialised Jolt module.
 * @param points Point positions, stride 3 (x, y, z), in metres.
 * @param options Hull build tuning.
 * @returns A shape with a reference count of one.
 * @throws {Error} When there are fewer than four points or Jolt cannot build a hull.
 *
 * @example
 * ```ts
 * import { convexHullFromPoints, loadJolt } from 'gameable/physics';
 *
 * const jolt = await loadJolt();
 * const cube = new Float32Array([
 *   -1, -1, -1, 1, -1, -1, -1, 1, -1, 1, 1, -1,
 *   -1, -1, 1, 1, -1, 1, -1, 1, 1, 1, 1, 1,
 * ]);
 * const hull = convexHullFromPoints(jolt, cube);
 * hull.Release();
 * ```
 */
export function convexHullFromPoints(
  jolt: JoltModule,
  points: Float32Array,
  options: ConvexHullOptions = {},
): JoltShape {
  if (points.length % 3 !== 0) {
    throw new Error(`points length ${String(points.length)} is not a multiple of 3`);
  }
  const count = points.length / 3;
  if (count < 4) {
    throw new Error(`a convex hull needs at least 4 points, got ${String(count)}`);
  }

  const settings = new jolt.ConvexHullShapeSettings();
  // The settings are counted: a wrapper that takes them (the lowered centre of mass below)
  // holds a count of its own and frees them when it lets go. One count is taken here so that
  // they are freed once, by the release at the end, whoever else held them meanwhile.
  settings.AddRef();
  try {
    const list = settings.mPoints;
    list.clear();
    list.reserve(count);
    const v = new jolt.Vec3(0, 0, 0);
    for (let i = 0; i < count; i += 1) {
      v.Set(points[i * 3] ?? 0, points[i * 3 + 1] ?? 0, points[i * 3 + 2] ?? 0);
      list.push_back(v);
    }
    jolt.destroy(v);
    if (options.hullTolerance !== undefined) settings.mHullTolerance = options.hullTolerance;
    if (options.maxConvexRadius !== undefined) settings.mMaxConvexRadius = options.maxConvexRadius;
    const offset = options.centreOfMassOffset;
    if (offset !== undefined) {
      const by = new jolt.Vec3(offset[0], offset[1], offset[2]);
      const lowered = new jolt.OffsetCenterOfMassShapeSettings(by, settings);
      jolt.destroy(by);
      lowered.AddRef();
      try {
        return createShape(lowered, 'convex hull');
      } finally {
        lowered.Release();
      }
    }
    return createShape(settings, 'convex hull');
  } finally {
    settings.Release();
  }
}

/**
 * Several convex shapes as one shape: a table's four legs and its top, not the block round them.
 *
 * Each set of points is wrapped in its own convex hull and the hulls are held together as
 * one static compound, in the frame the points are given in. Like a single hull it can back a
 * dynamic body, and what is open between the hulls stays open: a thing can pass under the
 * top and between the legs. A set too small or too flat to make a hull is left out.
 *
 * The returned shape carries one reference owned by you; see
 * {@link meshShapeFromGeometry}.
 *
 * @param jolt The initialised Jolt module.
 * @param hulls One array of point positions for each hull, stride 3 (x, y, z), in metres.
 * @param options Hull build tuning, used for every hull (the centre-of-mass offset is not).
 * @returns A shape with a reference count of one: the one hull itself when only one could be built.
 * @throws {Error} When no hull could be built.
 *
 * @example
 * ```ts
 * import { compoundShapeFromHulls, loadJolt } from 'gameable/physics';
 *
 * const jolt = await loadJolt();
 * const box = (x: number): Float32Array =>
 *   new Float32Array([0, 1].flatMap((a) => [0, 1].flatMap((b) => [0, 1].flatMap((c) => [x + a, b, c]))));
 * const twoLegs = compoundShapeFromHulls(jolt, [box(-2), box(2)]);
 * twoLegs.Release();
 * ```
 */
export function compoundShapeFromHulls(
  jolt: JoltModule,
  hulls: readonly Float32Array[],
  options: Omit<ConvexHullOptions, 'centreOfMassOffset'> = {},
): JoltShape {
  const built: JoltShape[] = [];
  for (const points of hulls) {
    try {
      built.push(convexHullFromPoints(jolt, points, options));
    } catch {
      // Too few points, or all in one plane: this one is left out.
    }
  }
  if (built.length === 0)
    throw new Error('could not build a compound shape: no hull could be built');
  if (built.length === 1) return built[0];
  const settings = new jolt.StaticCompoundShapeSettings();
  settings.AddRef();
  const at = new jolt.Vec3(0, 0, 0);
  const turn = new jolt.Quat(0, 0, 0, 1);
  try {
    for (const shape of built) settings.AddShapeShape(at, turn, shape, 0);
    return createShape(settings, 'compound');
  } finally {
    jolt.destroy(at);
    jolt.destroy(turn);
    settings.Release();
    // The compound holds its own count of each hull.
    for (const shape of built) shape.Release();
  }
}

/** The `ShapeSettings.Create()` surface both builders use. */
interface BuildableSettings {
  /**
   * Build the shape.
   *
   * @returns Jolt's shape result, which carries either a shape or an error.
   */
  Create(): { HasError(): boolean; GetError(): { c_str(): string }; Get(): JoltShape };
}

/**
 * Run a `ShapeSettings` through `Create()` and take a reference on the result.
 *
 * @param settings Settings to build from.
 * @param what Label used in the error message.
 * @returns The built shape, reference count one.
 * @throws {Error} When Jolt reports a build error.
 */
function createShape(settings: BuildableSettings, what: string): JoltShape {
  const result = settings.Create();
  if (result.HasError()) {
    throw new Error(`could not build ${what} shape: ${result.GetError().c_str()}`);
  }
  const shape = result.Get();
  shape.AddRef();
  return shape;
}
