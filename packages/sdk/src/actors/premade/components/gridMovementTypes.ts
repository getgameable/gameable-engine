import type { GameContext } from '../../../defineGame';
import type { CollisionSetup } from '../../../collision/channels';
import type { ProfileName } from '../../../collision/profiles';
import type { CollisionLayers } from '../../../types';
import type { ActorHandle } from '../../types';

/**
 * Compass direction; north is world -Z.
 *
 * @example const dir: GridDirection = 'north';
 */
export type GridDirection =
  'north' | 'south' | 'east' | 'west' | 'northeast' | 'northwest' | 'southeast' | 'southwest';
/**
 * Integer tile coordinates.
 *
 * @example const tile: GridTile = { x: 2, z: 3 };
 */
export interface GridTile {
  x: number;
  z: number;
}
/**
 * Borrowed grid state; read without retaining or mutating.
 *
 * @example const moving: GridState['moving'] = false;
 */
export interface GridState {
  tile: GridTile;
  facing: GridDirection;
  moving: boolean;
  progress: number;
  bumped: boolean;
}
/**
 * Tile stepping settings and synchronous callbacks; callback tiles are borrowed.
 *
 * @example const options: GridMovementOptions = { tileSize: 1, stepSeconds: 0.22 };
 */
export interface GridMovementOptions {
  tileSize?: number;
  origin?: GridTile;
  stepSeconds?: number;
  runMultiplier?: number;
  directions?: 4 | 8;
  turnInPlaceSeconds?: number;
  interpolation?: 'linear' | 'smoothstep';
  blockMask?: CollisionLayers;
  collision?: ProfileName | CollisionSetup;
  /**
   * Capsule radius/straight half height, or box half extents.
   */
  dims?: readonly [number, number] | readonly [number, number, number];
  onStepStart?(self: ActorHandle, tile: Readonly<GridTile>, ctx: GameContext): void;
  onStepEnd?(self: ActorHandle, tile: Readonly<GridTile>, ctx: GameContext): void;
  onBump?(
    self: ActorHandle,
    tile: Readonly<GridTile>,
    hitEntity: number | undefined,
    ctx: GameContext,
  ): void;
}
