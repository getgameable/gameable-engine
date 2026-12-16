import type { GameContext } from '../../../defineGame';
import { requireRuntime } from '../../../state';
import { setYaw } from '../../../facing';
import type { ActorHandle } from '../../types';
import type { GridDirection, GridMovementOptions, GridState, GridTile } from './gridMovementTypes';

/**
 * Internal per-instance storage.
 *
 * @example const records = new Map<number, GridRecord>();
 */
export interface GridRecord {
  self: ActorHandle;
  ctx: GameContext;
  options: GridMovementOptions;
  state: GridState;
  target: GridTile;
  requested: GridDirection | undefined;
  previous: GridDirection | undefined;
  frame: number;
  run: boolean;
  held: number;
  duration: number;
  size: number;
  ox: number;
  oz: number;
  y: number;
  reservations: Map<number, number>;
  reserved: number | undefined;
}
const worlds = new WeakMap<object, Map<number, GridRecord>>();
const walkers = new WeakMap<object, GridRecord[]>();
/**
 * Get world-local records, creating only at spawn.
 *
 * @param world Guest world.
 * @returns World-local walker records.
 * @example const records = gridRecords(ctx.world);
 */
export function gridRecords(world: object): Map<number, GridRecord> {
  let records = worlds.get(world);
  if (!records) {
    records = new Map();
    worlds.set(world, records);
    walkers.set(world, []);
  }
  return records;
}
/**
 * Borrow the preallocated walker list for allocation-free occupancy checks.
 *
 * @param world Initialized guest world.
 * @returns World-local walker list.
 * @example const walkers = gridWalkers(ctx.world);
 */
export function gridWalkers(world: object): GridRecord[] {
  const list = walkers.get(world);
  if (!list) throw new Error('Grid world has not been initialized');
  return list;
}
/**
 * Resolve an active walker.
 *
 * @param entity Walker entity.
 * @returns Active walker record.
 * @example const record = gridRecord(1);
 */
export function gridRecord(entity: number): GridRecord {
  const record = worlds.get(requireRuntime().world)?.get(entity);
  if (!record) throw new Error('Entity has no gridMovement');
  return record;
}
/**
 * Collision-free numeric pairing within the supported tile range.
 *
 * @param x Integer X tile coordinate.
 * @param z Integer Z tile coordinate.
 * @returns Unique numeric tile key.
 * @example const key = gridKey(2, -3);
 */
export function gridKey(x: number, z: number): number {
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(z) ||
    Math.abs(x) > 1000000 ||
    Math.abs(z) > 1000000
  )
    throw new Error('Grid coordinates must be integers within +/-1000000');
  return (x + 1000000) * 2000001 + z + 1000000;
}
/**
 * Reusable compass lookup.
 *
 * @example const delta = gridDirections.north;
 */
export const gridDirections: Record<GridDirection, readonly [number, number, number]> = {
  north: [0, -1, Math.PI],
  south: [0, 1, 0],
  east: [1, 0, Math.PI / 2],
  west: [-1, 0, -Math.PI / 2],
  northeast: [1, -1, Math.PI * 0.75],
  northwest: [-1, -1, -Math.PI * 0.75],
  southeast: [1, 1, Math.PI / 4],
  southwest: [-1, 1, -Math.PI / 4],
};
/**
 * Face a direction in place.
 *
 * @param r Walker record.
 * @param dir Compass direction.
 * @example faceGrid(gridRecord(1), 'north');
 */
export function faceGrid(r: GridRecord, dir: GridDirection): void {
  r.state.facing = dir;
  setYaw(r.self.entity, gridDirections[dir][2]);
}
/**
 * Request this tick's direction; repeat while held, from an actor tick or system.
 *
 * @param entity Walker entity.
 * @param dir Compass direction.
 * @param run Use the run multiplier.
 * @example requestGridMove(hero.entity, 'east', true);
 */
export function requestGridMove(entity: number, dir: GridDirection, run = false): void {
  const r = gridRecord(entity);
  if (!Object.hasOwn(gridDirections, dir) || ((r.options.directions ?? 4) === 4 && dir.length > 5))
    throw new Error('Unsupported grid direction');
  r.requested = dir;
  r.run = run;
  r.frame = r.ctx.frame;
}
/**
 * Read borrowed state.
 *
 * @param entity Walker entity.
 * @returns Current state.
 * @example const moving = gridStateOf(hero.entity).moving;
 */
export function gridStateOf(entity: number): Readonly<GridState> {
  return gridRecord(entity).state;
}
/**
 * Turn toward a tile without stepping.
 *
 * @param entity Walker entity.
 * @param tile Target tile.
 * @example faceTile(hero.entity, { x: 3, z: 0 });
 */
export function faceTile(entity: number, tile: Readonly<GridTile>): void {
  const r = gridRecord(entity),
    dx = tile.x - r.state.tile.x,
    dz = tile.z - r.state.tile.z;
  if (dx === 0 && dz === 0) return;
  if ((r.options.directions ?? 4) === 8 && dx !== 0 && dz !== 0) {
    faceGrid(r, dz < 0 ? (dx > 0 ? 'northeast' : 'northwest') : dx > 0 ? 'southeast' : 'southwest');
    return;
  }
  faceGrid(
    r,
    Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'east' : 'west') : dz > 0 ? 'south' : 'north',
  );
}
const position = { x: 0, y: 0, z: 0 };
/**
 * Place on a tile, cancelling a step and releasing its reservation. Destination must be clear.
 *
 * @param entity Walker entity.
 * @param tile Destination tile.
 * @example teleportToTile(hero.entity, { x: 0, z: 0 });
 */
export function teleportToTile(entity: number, tile: Readonly<GridTile>): void {
  const r = gridRecord(entity);
  gridKey(tile.x, tile.z);
  if (r.reserved !== undefined) r.reservations.delete(r.reserved);
  r.reserved = undefined;
  r.state.tile.x = tile.x;
  r.state.tile.z = tile.z;
  r.state.moving = false;
  r.state.progress = 0;
  r.state.bumped = false;
  r.requested = undefined;
  r.previous = undefined;
  r.held = 0;
  position.x = r.ox + tile.x * r.size;
  position.z = r.oz + tile.z * r.size;
  position.y = r.y;
  r.self.setPosition(r.ctx, position);
}
