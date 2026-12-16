/** Made-world collision for hosts without a renderer. */
import { gameUrl } from '@gameable/assets';
import {
  loadJolt,
  meshShapeFromGeometry,
  type BodyArgs,
  type PhysicsOptions,
  type PhysicsService,
} from '@gameable/physics-jolt';
import { cutCollision, readCollisionFile } from './collision-pieces.js';
import { readWorld } from './format.js';
import { applyFileTransform, heightsToMesh, plainSlab } from './place.js';

/** A world folder and a reader of URLs resolved within it. */
export interface HeadlessWorldOptions {
  readonly dir: string;
  readonly readFile?: (url: string) => Promise<ArrayBuffer>;
}

type Mesh = { positions: Float32Array; indices: Uint32Array };
/** Prepared collision; no Jolt resources are held until installed. */
export interface HeadlessWorldCollision {
  readonly id: string;
  readonly meshes: readonly Mesh[];
  readonly slab: { dims: [number, number, number]; position: [number, number, number] } | null;
}

/**
 * Read the world's own format, mesh parser and transforms without loading three.js.
 * Tile files are loaded eagerly; headless hosts have no camera to stream around.
 * Unsupported GLBs fail explicitly rather than simulating a missing floor.
 *
 * @param options World folder and byte reader (default fetch).
 * @returns Collision in world metres, ready to install before guest init.
 * @example
 * ```ts
 * const collision = await readHeadlessWorld({ dir: 'worlds/attic/' });
 * console.log(collision.id);
 * ```
 */
export async function readHeadlessWorld(
  options: HeadlessWorldOptions,
): Promise<HeadlessWorldCollision> {
  const dir =
    typeof document !== 'undefined' || typeof location !== 'undefined'
      ? gameUrl(options.dir)
      : options.dir;
  const base = dir.replace(/world\.json$/, '').replace(/\/?$/, '/');
  const read =
    options.readFile ??
    (async (url: string): Promise<ArrayBuffer> => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`world: HTTP ${String(response.status)} loading ${url}`);
      return response.arrayBuffer();
    });
  const record = readWorld(
    JSON.parse(new TextDecoder().decode(await read(base + 'world.json'))) as unknown,
  );
  const { collision, fileTransform } = record.place;
  const meshes: Mesh[] = [];
  let slab: HeadlessWorldCollision['slab'] = null;
  if (collision.shape === 'mesh') {
    const files = collision.tiles?.files.map((tile) => tile.file) ?? [collision.file];
    for (const file of files) {
      const parsed = readCollisionFile(await read(base + file));
      if (parsed === null || parsed.length === 0)
        throw new Error(
          `world ${record.id}: headless collision cannot load ${file}; requires a plain collision GLB`,
        );
      for (const mesh of parsed) {
        applyFileTransform(fileTransform, mesh.positions);
        const cut = cutCollision(
          mesh.positions,
          mesh.indices,
          collision.tiles?.size ?? 16,
          collision.tiles?.cap ?? 1500,
        );
        for (const pieces of cut.pieces) meshes.push(...pieces);
      }
    }
  } else if (collision.shape === 'heightfield') {
    // Heightfield coordinates are already in world metres, exactly as in the page.
    meshes.push(heightsToMesh(new Float32Array(await read(base + collision.file)), collision));
  } else if (collision.shape === 'plane') {
    slab = plainSlab(collision.height);
  } else {
    // The page's fallback when the package declares no collision.
    slab = { dims: [60, 0.5, 60], position: [0, -0.5, 0] };
  }
  return { id: record.id, meshes, slab };
}

/**
 * Install prepared collision in the host-owned body range. The world retains shapes.
 *
 * @param world Headless physics.
 * @param collision Prepared world.
 * @param firstId First free host body id.
 * @param options Physics WASM location.
 * @returns Resolves when every static body is installed.
 * @example
 * ```ts
 * await addHeadlessWorld(physics, await readHeadlessWorld({ dir: 'worlds/attic/' }), 4097);
 * ```
 */
export async function addHeadlessWorld(
  world: PhysicsService,
  collision: HeadlessWorldCollision,
  firstId: number,
  options?: PhysicsOptions,
): Promise<void> {
  const body: BodyArgs = {
    id: firstId,
    shape: 'box',
    dims: [],
    position: [0, 0, 0],
    rotation: [0, 0, 0, 1],
    mass: 0,
    kind: 'static',
    layer: 1 << 1,
    mask: 0xffff,
    friction: 0.8,
    restitution: 0,
  };
  if (collision.slab !== null) world.addBody({ ...body, ...collision.slab });
  if (collision.meshes.length === 0) return;
  const jolt = await loadJolt({ wasmUrl: options?.wasmUrl });
  for (const [i, mesh] of collision.meshes.entries()) {
    const shape = meshShapeFromGeometry(jolt, mesh.positions, mesh.indices);
    try {
      world.addBody({ ...body, id: firstId + i, shape: 'mesh', geometry: shape });
    } finally {
      shape.Release();
    }
  }
}
