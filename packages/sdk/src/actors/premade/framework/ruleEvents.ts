import type { GameContext } from '../../../defineGame';
import { gameMode, modeData, hooksByClass } from './data';
import { mirrorMatch } from './match';
import type { RuleEvent } from './types';

type EventName =
  'onPhaseStarted' | 'onPhaseEnded' | 'onRoundStarted' | 'onRoundEnded' | 'onMatchEnded';

/**
 * Emit a borrowed, saved payload after updating public mirrors.
 *
 * @param ctx Current authority context.
 * @param name Lifecycle event name.
 * @param winner Team id or player seat; null declares a draw.
 * @example announceRule(ctx, 'onRoundEnded', 1);
 */
export function announceRule(
  ctx: GameContext,
  name: EventName,
  winner: number | null = null,
): void {
  const mode = gameMode();
  if (!mode || ctx.net.role === 'client') return;
  const data = modeData(mode),
    event: RuleEvent = data.event;
  event.phase = mode.props.phases[data.phaseIndex]?.name ?? '';
  event.round = data.round;
  event.winner = winner;
  mirrorMatch();
  hooksByClass.get(mode.class)?.[name]?.(mode, event, ctx);
}
