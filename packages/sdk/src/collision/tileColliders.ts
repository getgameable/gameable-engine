import type { GameContext } from '../defineGame';
import { prefab } from '../prefab';
import type { Vec3 } from '../types';
import type { CollisionSetup } from './channels';
import type { ProfileName } from './profiles';

/**
 * Solid grid cell, with height measured from ground y=0 in metres.
 *
 * @example const cell: CollisionCell = { x: 0, z: 0, height: 2 };
 */
export interface CollisionCell {
  x: number;
  z: number;
  height: number;
}
/**
 * Merged tile collision box in world metres.
 *
 * @example const boxes: TileCollisionBox[] = mergeTileColliders([{ x: 0, z: 0, height: 1 }]);
 */
export interface TileCollisionBox {
  center: Vec3;
  halfExtents: readonly [number, number, number];
}
/**
 * Greedily merge identical-height cells, scanning z then x and extending x first.
 * Duplicate cells collapse; conflicting duplicate heights throw. This deterministic
 * greedy cover reduces seams but is not a globally minimum rectangle partition.
 * Cell (x,z) covers [x,x+1] by [z,z+1], scaled by cellSize.
 *
 * @param cells Occupied integer grid coordinates and positive heights.
 * @param cellSize Horizontal grid spacing in metres, default one.
 * @returns Disjoint boxes preserving occupied volume.
 * @example const boxes = mergeTileColliders([{ x: 0, z: 0, height: 1 }, { x: 1, z: 0, height: 1 }]);
 */
export function mergeTileColliders(
  cells: readonly CollisionCell[],
  cellSize = 1,
): TileCollisionBox[] {
  if (!Number.isFinite(cellSize) || cellSize <= 0)
    throw new Error('cellSize must be positive and finite');
  const grid = new Map<string, number>();
  for (const c of cells) {
    if (
      !Number.isSafeInteger(c.x) ||
      !Number.isSafeInteger(c.z) ||
      !Number.isFinite(c.height) ||
      c.height <= 0
    )
      throw new Error('Cells require integer coordinates and positive finite height');
    const key = `${String(c.x)},${String(c.z)}`,
      previous = grid.get(key);
    if (previous !== undefined && previous !== c.height)
      throw new Error('Conflicting heights at the same cell');
    grid.set(key, c.height);
  }
  const out: TileCollisionBox[] = [];
  const ordered = [...cells].sort((a, b) => a.z - b.z || a.x - b.x);
  for (const c of ordered) {
    if (!grid.has(`${String(c.x)},${String(c.z)}`)) continue;
    let width = 1,
      depth = 1;
    while (grid.get(`${String(c.x + width)},${String(c.z)}`) === c.height) width++;
    let extend = true;
    while (extend) {
      for (let x = 0; x < width; x++)
        if (grid.get(`${String(c.x + x)},${String(c.z + depth)}`) !== c.height) {
          extend = false;
          break;
        }
      if (extend) depth++;
    }
    for (let z = 0; z < depth; z++)
      for (let x = 0; x < width; x++) grid.delete(`${String(c.x + x)},${String(c.z + z)}`);
    out.push({
      center: { x: (c.x + width / 2) * cellSize, y: c.height / 2, z: (c.z + depth / 2) * cellSize },
      halfExtents: [(width * cellSize) / 2, c.height / 2, (depth * cellSize) / 2],
    });
  }
  return out;
}
/**
 * Tile collider spawning configuration.
 *
 * @example const options: TileColliderOptions = { collision: 'BlockAll', cellSize: 2 };
 */
export interface TileColliderOptions {
  cellSize?: number;
  collision?: ProfileName | CollisionSetup;
}
/**
 * Spawn merged tile boxes as fixed bodies. The current SDK has no aggregate-body
 * spawn command: each merged rectangle is one body, rather than Paper2D's compound.
 * Call during initialization, never each tick.
 *
 * @param ctx Game context providing spawn.
 * @param cells Solid cells to merge.
 * @param options Horizontal spacing and collision policy (default BlockAll).
 * @returns Spawned entity ids.
 * @example const entities = spawnTileColliders(ctx, [{ x: 0, z: 0, height: 1 }]);
 */
export function spawnTileColliders(
  ctx: Pick<GameContext, 'spawn'>,
  cells: readonly CollisionCell[],
  options: TileColliderOptions = {},
): number[] {
  return mergeTileColliders(cells, options.cellSize).map((box) =>
    ctx.spawn(
      prefab({
        body: {
          shape: 'box',
          dims: box.halfExtents,
          kind: 'fixed',
          collision: options.collision ?? 'BlockAll',
        },
      }),
      box.center,
    ),
  );
}
