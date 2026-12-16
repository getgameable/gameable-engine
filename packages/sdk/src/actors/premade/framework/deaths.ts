import type { GameContext } from '../../../defineGame';
import { Health, hasComponent } from '../../../ecs';
import type { ActorHandle } from '../../types';
import { actors } from '../../query';
import { controllerOf, pawnOf, seatOf } from '../../framework/possession';
import { lastDamageInstigator } from '../../damageAttribution';
import { hooksByClass, modeData, playerControllerOf, playerStateOf } from './data';
import { addScore, restartPlayer } from './match';
import type { GameModeProps } from './types';
import type { PlayerStateProps } from './PlayerState';

/**
 * Detect each seated death once and advance respawn delays.
 *
 * @param self
 * @param ctx
 * @example stepDeaths(mode, ctx);
 */
export function stepDeaths(self: ActorHandle<GameModeProps>, ctx: GameContext): void {
  const data = modeData(self),
    rows = data.seats;
  const respawn = self.props.phases[data.phaseIndex]?.respawn !== false;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i],
      controller = actors.of(row.controller);
    if (!controller) continue;
    const pawn = pawnOf(controller);
    if (pawn !== row.pawn) {
      row.pawn = pawn;
      row.dead = false;
      row.respawn = -1;
    }
    if (!pawn || !hasComponent(ctx.world, pawn, Health)) continue;
    if (Health.current[pawn] > 0) {
      row.dead = false;
      row.respawn = -1;
      continue;
    }
    if (row.dead) {
      if (respawn && row.respawn >= 0) {
        row.respawn = Math.max(0, row.respawn - ctx.dt);
        if (row.respawn <= 1e-9) restartPlayer(ctx, row.seat);
      }
      continue;
    }
    row.dead = true;
    row.respawn = respawn ? self.props.respawnDelay : -1;
    const victim = actors.of(row.playerState) as ActorHandle<PlayerStateProps> | null;
    if (victim) victim.props.deaths++;
    const instigator = actors.of(lastDamageInstigator(pawn));
    const candidate =
      instigator && (seatOf(instigator) >= 0 ? instigator : controllerOf(instigator));
    const killerState =
      candidate &&
      seatOf(candidate) !== row.seat &&
      playerControllerOf(seatOf(candidate)) === candidate
        ? playerStateOf(seatOf(candidate))
        : null;
    const killer = killerState ? candidate : null;
    if (killerState) {
      killerState.props.kills++;
      addScore(ctx, killerState.props.seat, self.props.killScore);
    }
    hooksByClass.get(self.class)?.onPlayerDied?.(self, controller, killer, ctx);
    if (row.respawn === 0) restartPlayer(ctx, row.seat);
  }
}
