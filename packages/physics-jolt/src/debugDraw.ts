/**
 * The physics wireframe. It names `three/webgpu` for types only: `module.ts`
 * loads this file and three itself with two dynamic `import()`s and hands
 * three's classes in. A static import here would be hoisted to the top of a
 * server bundle (esbuild does that with an external module), so a room server
 * would load three at startup; the bundle test in `packages/cli` checks it.
 */
import type {
  BufferAttribute,
  BufferGeometry,
  LineBasicNodeMaterial,
  LineSegments,
  Scene,
} from 'three/webgpu';

import type { JoltModule, JoltShape } from './jolt.js';
import { readCookedMeshTriangles } from './mesh.js';
import type { PhysicsWorld } from './world.js';

/** Corners of a unit box, the 12 edges of an AABB as 24 line endpoints. */
const EDGES: readonly number[] = [
  0, 1, 1, 3, 3, 2, 2, 0, 4, 5, 5, 7, 7, 6, 6, 4, 0, 4, 1, 5, 2, 6, 3, 7,
];

/** Floats per body written by `readBodyBounds`. */
const BOUNDS_STRIDE = 13;

/** The wireframe view of one {@link PhysicsWorld}. */
export interface DebugDraw {
  /** Add the lines to a scene and schedule a rebuild. */
  attach(scene: Scene): void;
  /** Remove the lines from their scene and free the geometry. */
  detach(): void;
  /** Rebuild when the body set changed, then refresh the body transforms. */
  update(): void;
  /** Free everything. */
  dispose(): void;
}

/** The three classes the wireframe builds, as `import('three/webgpu')` gives them. */
export interface DebugDrawThree {
  readonly BufferAttribute: typeof BufferAttribute;
  readonly BufferGeometry: typeof BufferGeometry;
  readonly LineBasicNodeMaterial: typeof LineBasicNodeMaterial;
  readonly LineSegments: typeof LineSegments;
}

interface MeshGeometry {
  readonly geometry: BufferGeometry;
  revision: number;
}

interface MeshLines {
  readonly id: number;
  readonly lines: LineSegments;
  revision: number;
}

/**
 * Create the wireframe view for a world.
 *
 * @param world The world whose bodies are drawn.
 * @param three three's classes, from a dynamic `import('three/webgpu')`.
 * @returns A view that draws nothing until `attach` is called.
 */
export function createDebugDraw(world: PhysicsWorld, three: DebugDrawThree): DebugDraw {
  const { BufferAttribute, BufferGeometry, LineBasicNodeMaterial, LineSegments } = three;
  let scene: Scene | null = null;
  let lines: LineSegments | null = null;
  let material: LineBasicNodeMaterial | null = null;
  let positions = new Float32Array(0);
  let bounds = new Float32Array(0);
  let drawnRevision = -1;
  const boundsIds: number[] = [];
  const meshGeometry = new Map<JoltShape, MeshGeometry>();
  const meshLines = new Map<number, MeshLines>();
  const drawnMeshes: MeshLines[] = [];
  const meshPose = new Float32Array(7);

  /** Release the GPU resources. */
  function free(): void {
    if (lines !== null) {
      lines.removeFromParent();
      lines.geometry.dispose();
      lines = null;
    }
    for (const mesh of meshLines.values()) mesh.lines.removeFromParent();
    for (const [shape, mesh] of meshGeometry) {
      mesh.geometry.dispose();
      shape.Release();
    }
    meshLines.clear();
    meshGeometry.clear();
    if (material !== null) {
      material.dispose();
      material = null;
    }
    drawnMeshes.length = 0;
    boundsIds.length = 0;
    positions = new Float32Array(0);
    bounds = new Float32Array(0);
    drawnRevision = -1;
  }

  /**
   * Store cooked vertices once per visible shape and index each triangle's three edges.
   *
   * @param jolt The module that owns the mesh.
   * @param shape The mesh shape.
   * @returns The cached line geometry and its revision marker.
   */
  function geometryForMesh(jolt: JoltModule, shape: JoltShape): MeshGeometry {
    let mesh = meshGeometry.get(shape);
    if (mesh === undefined) {
      const vertices = readCookedMeshTriangles(jolt, shape);
      const indices = new Uint32Array((vertices.length / 9) * 6);
      for (let i = 0, v = 0; i < indices.length; i += 6, v += 3) {
        indices[i] = v;
        indices[i + 1] = v + 1;
        indices[i + 2] = v + 1;
        indices[i + 3] = v + 2;
        indices[i + 4] = v + 2;
        indices[i + 5] = v;
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(vertices, 3));
      geometry.setIndex(new BufferAttribute(indices, 1));
      geometry.computeBoundingSphere();
      mesh = { geometry, revision: -1 };
      // Keep the native shape alive until the cache entry is pruned, so Jolt
      // cannot recycle its pointer between removal and the next debug update.
      shape.AddRef();
      meshGeometry.set(shape, mesh);
    }
    return mesh;
  }

  /**
   * Reconcile mesh objects and rebuild the primitive bounds batch.
   *
   * @param target Scene that displays the wireframe.
   * @param boundsLines The primitive bounds batch.
   * @param sharedMaterial The wireframe material shared by all line objects.
   */
  function rebuild(
    target: Scene,
    boundsLines: LineSegments,
    sharedMaterial: LineBasicNodeMaterial,
  ): void {
    const revision = world.revision;
    boundsIds.length = 0;
    drawnMeshes.length = 0;
    for (const id of world.bodyIds()) {
      const mesh = world.withBodyMesh(id, geometryForMesh);
      if (mesh === undefined) {
        boundsIds.push(id);
        continue;
      }
      mesh.revision = revision;
      let drawn = meshLines.get(id);
      if (drawn?.lines.geometry !== mesh.geometry) {
        drawn?.lines.removeFromParent();
        const meshObject = new LineSegments(mesh.geometry, sharedMaterial);
        drawn = { id, lines: meshObject, revision };
        meshLines.set(id, drawn);
        target.add(meshObject);
      }
      drawn.revision = revision;
      drawnMeshes.push(drawn);
    }
    for (const [id, mesh] of meshLines) {
      if (mesh.revision === revision) continue;
      mesh.lines.removeFromParent();
      meshLines.delete(id);
    }
    for (const [shape, mesh] of meshGeometry) {
      if (mesh.revision === revision) continue;
      mesh.geometry.dispose();
      meshGeometry.delete(shape);
      shape.Release();
    }

    const count = boundsIds.length;
    const floats = count * EDGES.length * 3;
    if (positions.length !== floats) {
      positions = new Float32Array(floats);
      bounds = new Float32Array(count * BOUNDS_STRIDE);
      boundsLines.geometry.dispose();
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(positions, 3));
      boundsLines.geometry = geometry;
    }
    // A shape is immutable, so its local bounds are read here — once per
    // structural change — and never again in the per-frame path.
    for (let i = 0; i < count; i += 1) {
      world.readBodyBounds(boundsIds[i], bounds, i * BOUNDS_STRIDE);
    }
    drawnRevision = revision;
  }

  /**
   * Transform the cached local bounds into the primitive line buffer.
   *
   * @param boundsLines The primitive bounds batch.
   */
  function refreshBounds(boundsLines: LineSegments): void {
    if (boundsIds.length === 0) return;
    let cursor = 0;
    for (let i = 0; i < boundsIds.length; i += 1) {
      const base = i * BOUNDS_STRIDE;
      // Bounds were cached by `rebuild`; only the pose can have moved.
      if (!world.readBodyPose(boundsIds[i], bounds, base + 6)) continue;
      const minX = bounds[base];
      const minY = bounds[base + 1];
      const minZ = bounds[base + 2];
      const maxX = bounds[base + 3];
      const maxY = bounds[base + 4];
      const maxZ = bounds[base + 5];
      const px = bounds[base + 6];
      const py = bounds[base + 7];
      const pz = bounds[base + 8];
      const qx = bounds[base + 9];
      const qy = bounds[base + 10];
      const qz = bounds[base + 11];
      const qw = bounds[base + 12];
      for (let edge = 0; edge < EDGES.length; edge += 1) {
        const corner = EDGES[edge];
        const lx = (corner & 1) === 0 ? minX : maxX;
        const ly = (corner & 2) === 0 ? minY : maxY;
        const lz = (corner & 4) === 0 ? minZ : maxZ;
        // q * v * q^-1, written out so nothing allocates.
        const ix = qw * lx + qy * lz - qz * ly;
        const iy = qw * ly + qz * lx - qx * lz;
        const iz = qw * lz + qx * ly - qy * lx;
        const iw = -qx * lx - qy * ly - qz * lz;
        positions[cursor] = px + ix * qw + iw * -qx + iy * -qz - iz * -qy;
        positions[cursor + 1] = py + iy * qw + iw * -qy + iz * -qx - ix * -qz;
        positions[cursor + 2] = pz + iz * qw + iw * -qz + ix * -qy - iy * -qx;
        cursor += 3;
      }
    }
    positions.fill(0, cursor);
    boundsLines.geometry.attributes.position.needsUpdate = true;
  }

  /** Keep mesh vertices local and move only their scene objects. */
  function refreshMeshes(): void {
    for (let i = 0; i < drawnMeshes.length; i += 1) {
      const mesh = drawnMeshes[i];
      if (!world.readBodyPose(mesh.id, meshPose, 0)) continue;
      mesh.lines.position.set(meshPose[0], meshPose[1], meshPose[2]);
      mesh.lines.quaternion.set(meshPose[3], meshPose[4], meshPose[5], meshPose[6]);
    }
  }

  return {
    attach(target: Scene): void {
      if (scene === target) return;
      scene = target;
      if (lines === null) {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(positions, 3));
        material = new LineBasicNodeMaterial({ color: 0x44ff88, depthTest: true });
        lines = new LineSegments(geometry, material);
        lines.frustumCulled = false;
      }
      target.add(lines);
      for (const mesh of drawnMeshes) target.add(mesh.lines);
    },

    detach(): void {
      scene = null;
      free();
    },

    update(): void {
      if (scene === null || lines === null || material === null) return;
      if (world.revision !== drawnRevision) rebuild(scene, lines, material);
      refreshBounds(lines);
      refreshMeshes();
    },

    dispose(): void {
      scene = null;
      free();
    },
  };
}
