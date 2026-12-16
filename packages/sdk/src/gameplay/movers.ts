import { moverPose, moverCarry } from './moverModel';
import { activeRuntime } from '../runtime';
import { query, RigidBody, Transform } from '../ecs';
import { prefab } from '../prefab';
import type { GameContext, SpawnSpec } from '../defineGame';
import type { GameplayModule, MatchModule } from './match';
import { storage } from './internal';
/**
 * Explicit course bodies, motion and contact policies.
 *
 * @example
 * ```ts
 * import type { MoverModuleOptions } from 'gameable';
 * const inspect = (options: MoverModuleOptions) => options.movers.length;
 * console.log(inspect);
 * ```
 */
export interface MoverModuleOptions {
  floors: readonly (readonly number[])[];
  movers: readonly {
    id: string;
    position: readonly number[];
    bounds: readonly number[];
    collider: { shape: 'box' | 'capsule'; dims: readonly number[]; rotation: readonly number[] };
    motion:
      | { kind: 'rotate-y'; angularRate: number }
      | { kind: 'sine-x'; amplitude: number; angularRate: number; phase: number };
    carry: boolean;
    knock: 'rotating-tangent' | 'toward-center' | 'none';
  }[];
  contact: { foot: number; carryTolerance: number };
  knock: { speed: number; duration: number; cooldown: number; margin: number };
  palette: readonly (readonly number[])[];
}
/**
 * Kinematic authority system and declarative course spawns.
 *
 * @example
 * ```ts
 * import type { MoverModule } from 'gameable';
 * const inspect = (movers: MoverModule) => movers.spawns.length;
 * console.log(inspect);
 * ```
 */
export interface MoverModule extends GameplayModule {
  readonly spawns: readonly SpawnSpec[];
}
/**
 * Build course prefabs at construction, then update poses using authority time.
 *
 * @param match Shared match state.
 * @param options Immutable module configuration.
 * @returns The configured module with reusable state.
 * @example
 * ```ts
 * import { createMoverModule, type MatchModule, type MoverModuleOptions } from 'gameable';
 * const configure = (match: MatchModule, options: MoverModuleOptions) => createMoverModule(match, options);
 * console.log(configure);
 * ```
 */
export function createMoverModule(match: MatchModule, options: MoverModuleOptions): MoverModule {
  const race = match.state,
    MAX_PLAYERS = race.entity.length,
    emit = storage(match).emit;
  const FloorTags = options.floors.map(() => ({})),
    MoverTags = options.movers.map(() => ({}));
  const spawns: SpawnSpec[] = [
    ...options.floors.map((p, i) => ({
      prefab: prefab({
        name: `floor-${String(i)}`,
        components: [FloorTags[i]],
        body: {
          shape: 'box',
          dims: [p[3], p[4], p[5]],
          kind: 'fixed',
          layer: { defaultLayer: true },
          mask: { player: true, character: true, user4: true },
        },
      }),
      position: [p[0], p[1], p[2]],
    })),
    ...options.movers.map((p, i) => ({
      prefab: prefab({
        name: p.id,
        components: [MoverTags[i]],
        body: {
          shape: p.collider.shape,
          dims: p.collider.dims,
          kind: 'kinematic',
          layer: { defaultLayer: true },
          mask: { player: true, character: true, user4: true },
        },
      }),
      position: p.position,
    })),
  ];
  const obstacles = new Uint32Array(options.movers.length);
  const moverQueries = MoverTags.map((tag) => [tag]);
  const floorQueries = FloorTags.map((tag) => [tag]);
  const pose = { x: 0, y: 0, z: 0, yaw: 0 };
  /**
   *
   * @param entity The entity to paint.
   * @param index The palette index.
   */
  function paint(entity: number, index: number): void {
    const c = options.palette[index % options.palette.length];
    activeRuntime().commands.setMaterialParam(entity, 'color', {
      tag: 'color',
      val: { r: c[0], g: c[1], b: c[2], a: 1 },
    });
  }
  /**
   *
   * @param ctx The current guest context.
   */
  function init(ctx: GameContext): void {
    obstacles.fill(0);
    for (let i = 0; i < options.movers.length; i += 1) {
      for (const e of query(ctx.world, moverQueries[i])) {
        obstacles[i] = e;
        paint(e, 1);
      }
    }
    for (let i = 0; i < options.floors.length; i += 1)
      for (const e of query(ctx.world, floorQueries[i])) paint(e, i % options.palette.length);
  }
  /**
   *
   * @param ctx The current guest context.
   */
  function system(ctx: GameContext): void {
    for (let i = 0; i < options.movers.length; i += 1) {
      const e = obstacles[i];
      if (e === 0) continue;
      moverPose(options.movers[i], ctx.elapsed - ctx.dt, pose);
      const oldX = pose.x;
      moverPose(options.movers[i], ctx.elapsed, pose);
      const half = pose.yaw * 0.5;
      activeRuntime().commands.setBodyTransform(
        RigidBody.handle[e],
        pose.x,
        pose.y,
        pose.z,
        options.movers[i].collider.rotation[0],
        options.movers[i].motion.kind === 'rotate-y'
          ? Math.sin(half)
          : options.movers[i].collider.rotation[1],
        options.movers[i].collider.rotation[2],
        options.movers[i].motion.kind === 'rotate-y'
          ? Math.cos(half)
          : options.movers[i].collider.rotation[3],
        false,
      );
      if (race.phase !== 'racing') continue;
      const p = options.movers[i];
      for (let seat = 0; seat < MAX_PLAYERS; seat += 1) {
        const player = race.entity[seat];
        if (player === 0 || race.place[seat] > 0 || race.spectator[seat]) continue;
        const dx = Transform.x[player] - pose.x,
          dz = Transform.z[player] - pose.z;
        if (p.carry) {
          // setTransform supplies no ground velocity. Carry supported feet explicitly.
          const shift = moverCarry(
            p,
            options.contact,
            oldX,
            pose.x,
            Transform.x[player],
            Transform.y[player],
            Transform.z[player],
            ctx.physics.isGrounded(player),
          );
          if (shift !== undefined) {
            activeRuntime().commands.setBodyTransform(
              RigidBody.handle[player],
              // Preserve the authority's original floating-point addition order.
              Transform.x[player] + pose.x - oldX,
              Transform.y[player],
              Transform.z[player],
              0,
              0,
              0,
              1,
              false,
            );
          }
          continue;
        }
        if (p.knock === 'none') continue;
        const c = Math.cos(pose.yaw),
          s = Math.sin(pose.yaw);
        const localX = c * dx - s * dz,
          localZ = s * dx + c * dz;
        if (
          Math.abs(localX) > p.bounds[0] + options.knock.margin ||
          Math.abs(localZ) > p.bounds[2] + options.knock.margin ||
          Math.abs(Transform.y[player] - pose.y) > p.bounds[1] + options.contact.foot ||
          ctx.elapsed < race.hitAfter[seat]
        )
          continue;
        emit(seat, 'bump');
        race.hitAfter[seat] = ctx.elapsed + options.knock.cooldown;
        race.knockUntil[seat] = ctx.elapsed + options.knock.duration;
        race.knockX[seat] =
          p.knock === 'rotating-tangent'
            ? Math.sin(pose.yaw) * options.knock.speed
            : (pose.x < 0 ? 1 : -1) * options.knock.speed;
        race.knockZ[seat] =
          p.knock === 'rotating-tangent' ? Math.cos(pose.yaw) * options.knock.speed : 0;
      }
    }
  }
  return { init, system, spawns };
}
