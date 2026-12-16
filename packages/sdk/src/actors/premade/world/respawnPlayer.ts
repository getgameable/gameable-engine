import { afterGameplayInit } from '../../../gameplay/hooks';
import { playerSpawnResolvers } from '../../../net/PlayerSpawner';
import type { GameContext } from '../../../defineGame';
import { Player, Transform as T, Velocity, hasComponent, addComponent } from '../../../ecs';
import { setYaw } from '../../../facing';
import { markMoved, TRANSFORM_FLAGS } from '../../../packing';
import { activeRuntime } from '../../../runtime';
import { actors } from '../../query';
import { resetVehicle, vehicleMovementOf } from '../components/vehicleMovement';
import type { ActorHandle } from '../../types';
import type { Vec3 } from '../../../types';
import { characterMovementState } from '../components/characterMovementState';
import { requireRuntime } from '../../../state';
import { PlayerStart } from './PlayerStart';
import { worldState } from './state';

/**
 * Choose a start: matching tag when available, free starts before occupied ones,
 * explicit seat before seat modulo candidate count. Ties use actor spawn order.
 *
 * @param ctx Current context.
 * @param seat Player seat.
 * @param tag Preferred tag; falls back to all starts if none match.
 * @param ignore Entity being respawned, ignored for occupancy.
 * @returns Chosen marker, or null when no starts exist (origin fallback).
 * @example const start = choosePlayerStart(ctx, 0, 'red');
 */
export function choosePlayerStart(
  ctx: GameContext,
  seat: number,
  tag = '',
  ignore = 0,
): ActorHandle<{ tag: string; seat: number | null }> | null {
  const starts = actors.ofClass(PlayerStart);
  let tagged = false;
  for (let i = 0; i < starts.length; i++) if (tag && starts[i].props.tag === tag) tagged = true;
  let clear = false;
  for (let i = 0; i < starts.length; i++) {
    const a = starts[i];
    if ((!tagged || a.props.tag === tag) && clearAt(ctx, a.position, ignore)) clear = true;
  }
  let free = false;
  for (let i = 0; i < starts.length; i++) {
    const a = starts[i];
    if (
      (!tagged || a.props.tag === tag) &&
      (!clear || clearAt(ctx, a.position, ignore)) &&
      !occupied(ctx, a.entity, ignore)
    )
      free = true;
  }
  let count = 0;
  for (let i = 0; i < starts.length; i++) {
    const a = starts[i];
    if (
      (tagged && a.props.tag !== tag) ||
      (clear && !clearAt(ctx, a.position, ignore)) ||
      (free && occupied(ctx, a.entity, ignore))
    )
      continue;
    if (a.props.seat === seat) return a;
    count++;
  }
  if (!count) return null;
  let index = ((seat % count) + count) % count;
  for (let i = 0; i < starts.length; i++) {
    const a = starts[i];
    if (
      (tagged && a.props.tag !== tag) ||
      (clear && !clearAt(ctx, a.position, ignore)) ||
      (free && occupied(ctx, a.entity, ignore))
    )
      continue;
    if (index-- === 0) return a;
  }
  return null;
}
/**
 * Check all live player entities, including joins not yet in ctx.players.
 *
 * @param ctx Current context.
 * @param start Marker entity.
 * @param ignore Respawning player.
 * @returns True within one metre of another player.
 */
function occupied(ctx: GameContext, start: number, ignore: number): boolean {
  for (let e = 1; e < T.x.length; e++) {
    if (e === ignore || !hasComponent(ctx.world, e, T)) continue;
    const player = e === ctx.player || hasComponent(ctx.world, e, Player);
    if (!player) continue;
    const x = T.x[e] - T.x[start],
      y = T.y[e] - T.y[start],
      z = T.z[e] - T.z[start];
    if (x * x + y * y + z * z < 1) return true;
  }
  return false;
}
/**
 * Remember a checkpoint for this entity, honoured before PlayerStarts. Yaw is radians.
 * Call inside init or a system. Checkpoints are saved with defineGame snapshots.
 *
 * @param entity Player entity.
 * @param position World position (copied).
 * @param yaw Facing in radians, zero faces +Z.
 * @example setRespawnPoint(ctx.player, { x: 2, y: 0, z: 3 }, Math.PI);
 */
export function setRespawnPoint(entity: number, position: Vec3, yaw: number): void {
  const rt = activeRuntime();
  worldState(rt).checkpoints.set(entity, { position: { ...position }, yaw });
}
/**
 * The checkpoint `setRespawnPoint` stored for this entity, or null before it has one.
 * Call inside init or a system.
 *
 * @param entity Player entity.
 * @returns The stored point (do not mutate), or null.
 * @example const point = respawnPointOf(ctx.player);
 */
export function respawnPointOf(
  entity: number,
): { readonly position: Readonly<Vec3>; readonly yaw: number } | null {
  return worldState(activeRuntime()).checkpoints.get(entity) ?? null;
}
/**
 * Teleport a player to its checkpoint or chosen PlayerStart, clear velocity and reset facing.
 * An explicit tag selects a PlayerStart instead of the checkpoint. No starts probes the ground under the origin.
 *
 * @param ctx Current context.
 * @param entity Player entity.
 * @param options Optional preferred marker tag.
 * @param options.tag Preferred PlayerStart tag, overriding a checkpoint.
 * @example respawnPlayer(ctx, ctx.player, { tag: 'red' });
 */
export function respawnPlayer(
  ctx: GameContext,
  entity: number,
  options: { tag?: string } = EMPTY_OPTIONS,
): void {
  if (ctx.net.role === 'client' || !hasComponent(ctx.world, entity, T)) return;
  let seat = 0;
  let player;
  for (let i = 0; i < ctx.players.list.length; i++) {
    const candidate = ctx.players.list[i];
    if (candidate.entity === entity) {
      player = candidate;
      seat = candidate.id;
      break;
    }
  }
  const checkpoint =
    options.tag === undefined ? worldState(ctx).checkpoints.get(entity) : undefined;
  const start = checkpoint
    ? null
    : choosePlayerStart(ctx, seat, options.tag ?? worldState(ctx).spawnTag, entity);
  const p = checkpoint?.position ?? safePosition(ctx, start, entity);
  const yaw = checkpoint?.yaw ?? (start ? 2 * Math.atan2(start.rotation.y, start.rotation.w) : 0);
  T.x[entity] = p.x;
  T.y[entity] = p.y;
  T.z[entity] = p.z;
  Velocity.x[entity] = 0;
  Velocity.y[entity] = 0;
  Velocity.z[entity] = 0;
  setYaw(entity, yaw);
  markMoved(entity, TRANSFORM_FLAGS.POSITION);
  facing.x = T.qx[entity];
  facing.y = T.qy[entity];
  facing.z = T.qz[entity];
  facing.w = T.qw[entity];
  const pawn = actors.of(entity);
  if (pawn && vehicleMovementOf(pawn)) resetVehicle(ctx, pawn, p, yaw);
  else ctx.physics.teleport(entity, p.x, p.y, p.z, facing);
  if (ctx.net.role === 'solo') {
    ctx.camera.look.yaw = yaw;
    ctx.camera.look.pitch = 0;
  }
  if (player) {
    player.resetView();
    player.camera.look.yaw = yaw;
    player.camera.look.pitch = 0;
  }
}
const facing = { x: 0, y: 0, z: 0, w: 1 };
const spawnPosition = { x: 0, y: 0, z: 0 };
const identity = { x: 0, y: 0, z: 0, w: 1 };
const down = { x: 0, y: -1, z: 0 };
const rayOrigin = { x: 0, y: 50, z: 0 };
const offsets = [0, 0.5, 0, 0, 1, 0, 0, 1.5, 0, 0, 2, 0, 1, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, -1];

/**
 * Test only solid bodies, excluding the player; touching a floor is safe.
 *
 * @param ctx Current context.
 * @param p Candidate capsule centre.
 * @param entity Player to exclude.
 * @returns Whether the capsule has no penetrating solid contact.
 */
function clearAt(ctx: GameContext, p: Readonly<Vec3>, entity: number): boolean {
  const capsule = characterMovementState(entity)?.capsule;
  const hits = ctx.physics.overlapCapsule(
    p,
    capsule?.radius ?? worldState(ctx).capsuleRadius,
    capsule?.halfHeight ?? worldState(ctx).capsuleHalfHeight,
    identity,
    64,
    undefined,
    entity,
  );
  for (let i = 0; i < hits.length; i++) if (hits[i].depth > 1e-4) return false;
  return true;
}

/**
 * Borrowed placement scratch; marker nudges preserve the original facing.
 *
 * @param ctx Current context.
 * @param start Selected marker, or null for the origin ground probe.
 * @param entity Player to exclude.
 * @returns Borrowed safe position.
 */
function safePosition(ctx: GameContext, start: ActorHandle | null, entity: number): Vec3 {
  if (!start) {
    const state = worldState(ctx);
    if (!state.noStartReported) {
      state.noStartReported = true;
      requireRuntime().host.log(
        'warn',
        'GAMEABLE_NO_PLAYER_START: the level has no PlayerStart; the player starts above the origin',
      );
    }
    const hit = ctx.physics.raycast(rayOrigin, down, 10000, undefined, entity);
    const capsule = characterMovementState(entity)?.capsule;
    spawnPosition.x = spawnPosition.z = 0;
    spawnPosition.y = hit
      ? hit.point.y +
        (capsule?.radius ?? worldState(ctx).capsuleRadius) +
        (capsule?.halfHeight ?? worldState(ctx).capsuleHalfHeight)
      : 0;
    return spawnPosition;
  }
  const p = start.position;
  spawnPosition.x = p.x;
  spawnPosition.y = p.y;
  spawnPosition.z = p.z;
  if (clearAt(ctx, spawnPosition, entity)) return spawnPosition;
  for (let i = 0; i < offsets.length; i += 3) {
    spawnPosition.x = p.x + offsets[i];
    spawnPosition.y = p.y + offsets[i + 1];
    spawnPosition.z = p.z + offsets[i + 2];
    if (clearAt(ctx, spawnPosition, entity)) return spawnPosition;
  }
  spawnPosition.x = p.x;
  spawnPosition.y = p.y;
  spawnPosition.z = p.z;
  requireRuntime().host.log(
    'warn',
    `GAMEABLE_SPAWN_BLOCKED: PlayerStart "${start.name}" is inside geometry`,
  );
  return spawnPosition;
}
const EMPTY_OPTIONS = Object.freeze({});
/**
 * Read a PlayerStart selector tag.
 *
 * @param spawn Spawn declaration.
 * @returns Tag or empty string.
 * @example const tag = spawnTag('playerStart');
 */
export function spawnTag(spawn: unknown): string {
  return spawn && typeof spawn === 'object' && 'playerStart' in spawn
    ? String(spawn.playerStart)
    : '';
}

playerSpawnResolvers.set('playerStart', {
  afterInit: true,
  resolve(ctx, seat, form, at) {
    const tag = spawnTag(form);
    worldState(ctx).spawnTag = tag;
    const marker = choosePlayerStart(ctx, seat, tag);
    const p = safePosition(ctx, marker, 0);
    at.x = p.x;
    at.y = p.y;
    at.z = p.z;
    return marker?.rotation;
  },
  spawned(ctx, entity) {
    addComponent(ctx.world, entity, Player);
  },
});

// Seed capsule dimensions before the deferred PlayerStart spawn, also covering
// players with an explicit initial position who later use respawnPlayer.
afterGameplayInit.push((ctx, definition) => {
  const state = worldState(ctx);
  state.capsuleRadius = definition.player?.prefab?.body?.dims?.[0] ?? 0.5;
  state.capsuleHalfHeight = definition.player?.prefab?.body?.dims?.[1] ?? 0.5;
});
