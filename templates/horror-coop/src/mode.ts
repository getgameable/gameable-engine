/** GameMode owns the day clock and phase transitions; this hook owns quota settlement. */
import { actors, defineGameMode, endMatch, GameMode, Transform, type GameContext } from 'gameable';
import { sell } from './cargo';
import { days } from './content';
import { run } from './state';
export const Expedition = defineGameMode('Expedition', {
  props: {
    ...GameMode.spec.props!,
    rounds: 3,
    respawnDelay: -1,
    phases: [
      { name: 'briefing', duration: null },
      { name: 'expedition', duration: 120, respawn: false },
      { name: 'extraction', duration: null },
    ],
  },
  readyToStartMatch(_self, ctx) {
    return ctx.started;
  },
  onPhaseStarted(_self, event, ctx) {
    run.phase = event.phase;
    run.day = event.round;
    run.quota = days.get(String(event.round))!.quota;
    if (event.phase === 'extraction') settle(ctx);
  },
});
export function finish(ctx: GameContext, won: boolean): void {
  if (run.result) return;
  run.result = won ? 'CONTRACT MET' : 'CONTRACT LOST';
  run.target = 0;
  endMatch(ctx, won ? [0] : []);
}
function settle(ctx: GameContext): void {
  // Only cargo physically returned to the entry bay survives the departure.
  if (Math.hypot(Transform.x[ctx.player], Transform.z[ctx.player] - 9) > 3) {
    finish(ctx, false);
    return;
  }
  const cargo = actors.named('cargo');
  if (cargo) run.sold += sell(cargo);
  for (let i = 1; i <= 2; i++) {
    const mate = actors.named(i === 1 ? 'mate1' : 'mate2');
    if (mate && !mate.state.dead && Math.hypot(mate.position.x, mate.position.z - 9) <= 4)
      run.sold += sell(mate);
  }
  run.value = 0;
  run.weight = 0;
  if (run.day === 3) finish(ctx, run.sold >= run.quota);
}
