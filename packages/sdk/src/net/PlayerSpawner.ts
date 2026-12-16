/**
 * `definition.player`, spawned once per joined player on the authority, and
 * once for seat 0 in a single-player game.
 */
import { setYaw } from '../facing';
import { requireRuntime } from '../state';
import { despawn, spawn, type PrefabDef } from '../prefab';
import type { GameContext, PlayerSpec } from '../defineGame';
import type { PlayerSpawning } from './PlayerTable';
import type { Vec3, Quat } from '../types';

/**
 * Library spawn-form resolver. Resolve writes the reused position and returns
 * borrowed rotation; spawned handles library-specific entity setup. Hooks must
 * allocate nothing during joins. afterInit defers solo spawn until level init.
 *
 * @example playerSpawnResolvers.set('checkpoint', checkpointResolver);
 */
export interface PlayerSpawnResolver {
  afterInit: boolean;
  resolve(ctx: GameContext, seat: number, form: unknown, at: Vec3): Quat | undefined;
  spawned?(ctx: GameContext, entity: number): void;
}

/**
 * Module-import registry keyed by a string spawn form or an object's key.
 * Core point/function forms need no registration. Libraries own their forms.
 *
 * @example playerSpawnResolvers.set('checkpoint', checkpointResolver);
 */
export const playerSpawnResolvers = new Map<string, PlayerSpawnResolver>();

/**
 * @param form Spawn declaration.
 * @returns Registered library resolver, if any.
 */
function resolverFor(form: unknown): PlayerSpawnResolver | undefined {
  if (typeof form === 'string') return playerSpawnResolvers.get(form);
  if (form && typeof form === 'object' && !Array.isArray(form))
    for (const [key, resolver] of playerSpawnResolvers) if (key in form) return resolver;
  return undefined;
}

/** Spawns the declared player prefab at the seat's declared spawn point. */
export class PlayerSpawner implements PlayerSpawning {
  /** Reused spawn position, so a join allocates nothing here. */
  private readonly at: Vec3 = { x: 0, y: 0, z: 0 };

  /** Resolve library forms once, outside the frame and join hot paths. */
  private readonly resolver: PlayerSpawnResolver | undefined;

  /** Private spawn definition, reused without changing the declared prefab. */
  private readonly prefab: PrefabDef | undefined;

  /**
   * @param spec The game's `player` block; nothing spawns without a prefab.
   * @param ctx The context a spawn function is handed.
   */
  constructor(
    private readonly spec: PlayerSpec | undefined,
    private readonly ctx: GameContext,
  ) {
    this.resolver = resolverFor(spec?.spawn);
    this.prefab = spec?.character && spec.prefab ? { ...spec.prefab } : spec?.prefab;
  }

  /**
   * Whether a registered spawn form needs actors placed by game init.
   *
   * @returns Whether solo spawning waits until after game init.
   */
  get afterInit(): boolean {
    return this.resolver?.afterInit ?? false;
  }

  /**
   * Spawn the player prefab for one seat: at the single point, at
   * `list[seat % list.length]`, or where the spawn function says.
   *
   * @param seat The seat (player id); 0 in a single-player game.
   * @returns The new entity, or 0 when the game declares no player prefab.
   */
  spawn(seat: number): number {
    const spec = this.spec;
    if (!spec?.prefab) return 0;
    const at = this.at;
    const where = spec.spawn;
    const resolver = this.resolver;
    let rotation: Quat | undefined;
    if (resolver) {
      rotation = resolver.resolve(this.ctx, seat, where, at);
    } else if (typeof where === 'function') {
      const p = where(seat, this.ctx);
      at.x = p.x;
      at.y = p.y;
      at.z = p.z;
    } else {
      const points = Array.isArray(where)
        ? (where as readonly number[] | readonly (readonly number[])[])
        : undefined;
      const point = isList(points) ? points[seat % points.length] : points;
      at.x = point?.[0] ?? 0;
      at.y = point?.[1] ?? 0;
      at.z = point?.[2] ?? 0;
    }
    const prefab = this.prefab ?? spec.prefab;
    if (spec.character) prefab.character = spec.character(seat);
    const entity = spawn(prefab, at, rotation);
    resolver?.spawned?.(this.ctx, entity);
    if (rotation) {
      const yaw = 2 * Math.atan2(rotation.y, rotation.w);
      setYaw(entity, yaw);
      const rt = requireRuntime();
      if (rt.net.role === 'solo') rt.look.yaw = yaw;
      const player = rt.players.handle(seat);
      if (player && rt.net.role === 'authority') {
        player.setEntity(entity);
        player.camera.look.yaw = yaw;
      }
    }
    return entity;
  }

  /** @param entity The leaving player's entity. */
  despawn(entity: number): void {
    despawn(entity);
  }
}

/**
 * @param where A `player.spawn` that is not a function.
 * @returns True for a non-empty list of points rather than one point.
 */
function isList(
  where: readonly number[] | readonly (readonly number[])[] | undefined,
): where is readonly (readonly number[])[] {
  return where !== undefined && where.length > 0 && Array.isArray(where[0]);
}
