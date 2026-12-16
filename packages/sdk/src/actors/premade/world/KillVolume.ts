import { respawnCircuitRacer } from '../../../gameplay/circuit/respawn';
import { vehicleMovementOf, resetVehicle } from '../components/vehicleMovement';
import { afterGameplayInit, afterGameplayStep, afterLevelLoad } from '../../../gameplay/hooks';
import type { GameContext } from '../../../defineGame';
import { Player, Transform, hasComponent, getMaxEntities } from '../../../ecs';
import { box } from '../../components';
import { defineActor, markPremadeActor } from '../../registry';
import { destroyActor } from '../../lifecycle';
import { actors } from '../../query';
import { actorState } from '../../state';
import type { ActorOther } from '../../types';
import { LevelSettings } from './LevelSettings';
import { respawnPlayer } from './respawnPlayer';
import { worldState } from './state';
import { requireRuntime } from '../../../state';
/**
 * Recover vehicles through their circuit or spawn policy, respawn players, destroy other actors.
 *
 * @example spawnActor(ctx, KillVolume, { position: { x: 0, y: -10, z: 0 }, props: { halfExtents: [100, 1, 100] } });
 */
export const KillVolume = defineActor('KillVolume', {
  description:
    'Recover vehicles through their circuit or spawn policy, respawn players, destroy other actors.',
  category: 'Volumes',

  propsMeta: {
    halfExtents: {
      type: 'vec3',
      description: 'Box half sizes [x,y,z], metres, read at spawn.',
      unit: 'metres',
    },
  },
  events: [],
  components: { root: box([1, 1, 1], { collision: 'overlap', dimensions: ['halfExtents'] }) },
  props: { halfExtents: [1, 1, 1] },
  onBeginOverlap(_self, other, ctx) {
    handleKillHeight(ctx, other);
  },
});
/**
 * Shared kill policy for volumes and LevelSettings.killHeight; vehicles recover before the player/actor policy.
 *
 * @param ctx Current context.
 * @param other Actor or player entity.
 * @example handleKillHeight(ctx, ctx.player);
 */
export function handleKillHeight(ctx: GameContext, other: ActorOther): void {
  const e = typeof other === 'number' ? other : other.entity;
  const pawn = typeof other === 'number' ? actors.of(e) : other;
  const vehicle = pawn && vehicleMovementOf(pawn);
  if (vehicle && respawnCircuitRacer(ctx, e)) return;
  let player = e === ctx.player || hasComponent(ctx.world, e, Player);
  for (let i = 0; !player && i < ctx.players.list.length; i++)
    player = ctx.players.list[i].entity === e;
  if (player) respawnPlayer(ctx, e);
  else if (vehicle) resetVehicle(ctx, pawn, vehicle.spawnPosition, vehicle.spawnYaw);
  else {
    const actor = typeof other === 'number' ? actors.of(other) : other;
    if (actor) destroyActor(ctx, actor, 'killZ');
    else ctx.despawn(e);
  }
}
/**
 * Apply the global kill plane after systems, including entities without actors or bodies.
 *
 * @param ctx Current context.
 * @param height Kill plane in metres.
 * @example stepKillHeight(ctx, -100);
 */
export function stepKillHeight(ctx: GameContext, height: number | null | false | undefined): void {
  if (ctx.net.role === 'client') return;
  const state = worldState(ctx);
  const plane = height === false ? null : (height ?? state.autoKillHeight ?? null);
  for (let e = 1, n = getMaxEntities(); e < n; e++) {
    if (!hasComponent(ctx.world, e, Transform)) continue;
    const invalid =
      !Number.isFinite(Transform.x[e]) ||
      !Number.isFinite(Transform.y[e]) ||
      !Number.isFinite(Transform.z[e]);
    if (!invalid && (plane === null || Transform.y[e] >= plane)) continue;
    const actor = actors.of(e);
    if (!invalid && actor && actor.entity !== e) continue;
    const entity = actor?.entity ?? e;
    let player = entity === ctx.player || hasComponent(ctx.world, entity, Player);
    let name = actor?.name ?? String(e);
    for (let i = 0; i < ctx.players.list.length; i++) {
      if (ctx.players.list[i].entity !== entity) continue;
      player = true;
      name = ctx.players.list[i].name || name;
      break;
    }
    if (invalid && !state.nonfiniteReported[entity]) {
      state.nonfiniteReported[entity] = 1;
      requireRuntime().host.log(
        'warn',
        `GAMEABLE_NONFINITE_TRANSFORM: ${actor ? actor.class.name + '/' : ''}${name} had a non-finite position and was ${player || (actor && vehicleMovementOf(actor)) ? 'respawned' : 'removed'}`,
      );
    } else if (!invalid && player && !state.fellReported[entity]) {
      state.fellReported[entity] = 1;
      if (state.fallWarningFrame[entity] !== ctx.frame)
        requireRuntime().host.log(
          'warn',
          `GAMEABLE_FELL_OUT_OF_WORLD: ${name} fell below ${String(plane)} m and was respawned`,
        );
    }
    handleKillHeight(ctx, actor ?? e);
  }
}

/**
 * Cache authored positions before gameplay can move or remove them.
 *
 * @param ctx Current context.
 * @param resetWarnings Whether this is a new level load.
 */
function cachePlane(ctx: GameContext, resetWarnings = true): void {
  const state = worldState(ctx);
  let lowest = Infinity;
  const placed = actorState(false)?.list;
  for (let i = 0; placed && i < placed.length; i++) {
    if (!placed[i].alive) continue;
    const y = placed[i].position.y;
    if (Number.isFinite(y)) lowest = Math.min(lowest, y);
  }
  // Nothing placed means nothing to measure "below the level" from: a code-only world
  // (which may be floorless on purpose) keeps the plane off unless it sets killHeight.
  state.autoKillHeight = lowest === Infinity ? undefined : lowest - 50;
  if (resetWarnings) {
    state.fellReported.fill(0);
    state.fallWarningFrame.fill(-1);
    state.noStartReported = false;
  }
}
afterLevelLoad.push(cachePlane);
afterGameplayInit.push((ctx) => {
  cachePlane(ctx, false);
});
afterGameplayStep.push((ctx) => {
  stepKillHeight(ctx, actors.ofClass(LevelSettings)[0]?.props.killHeight);
});

markPremadeActor(KillVolume);
