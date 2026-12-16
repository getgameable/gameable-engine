import { afterGameplayInit, afterGameplayStep } from '../../../gameplay/hooks';
import type { GameContext } from '../../../defineGame';
import { requireRuntime } from '../../../state';
import { spawnActor } from '../../spawn';
import { actors } from '../../query';
import { PlayerStart } from '../world/PlayerStart';
import { worldState } from '../world/state';
import { GameMode } from './GameMode';
import { gameMode } from './data';
import { matchSummary } from './hud';

/**
 * Place the opt-in framework after the game's level and init.
 *
 * @param ctx Game context.
 * @example initDefaultFramework(ctx);
 */
export function initDefaultFramework(ctx: GameContext): void {
  if (!actors.ofClass(PlayerStart).length) {
    const state = worldState(ctx);
    if (!state.noStartReported) {
      state.noStartReported = true;
      requireRuntime().host.log(
        'warn',
        'GAMEABLE_NO_PLAYER_START: the level has no PlayerStart; adding the default origin start',
      );
    }
    spawnActor(ctx, PlayerStart, { position: { x: 0, y: 0, z: 0 } });
  }
  if (!gameMode()) spawnActor(ctx, GameMode, { position: { x: 0, y: 0, z: 0 } });
}

/**
 * Publish the borrowed match summary until the game writes its own HUD.
 *
 * @param ctx Game context.
 * @example defaultFrameworkHud(ctx);
 */
export function defaultFrameworkHud(ctx: GameContext): void {
  const rt = requireRuntime();
  if (!rt.frameworkHud) return;
  rt.frameworkWritingHud = true;
  try {
    ctx.hud.set(matchSummary());
  } finally {
    rt.frameworkWritingHud = false;
  }
}

afterGameplayInit.push((ctx, definition) => {
  if (definition.framework === 'default' && ctx.net.role !== 'client') initDefaultFramework(ctx);
});
afterGameplayStep.push(defaultFrameworkHud);
