import { stopMove, type GameContext } from 'gameable';
import { alive, party, rules, selected, targets, unitCount, units } from './party';
import { panel } from './hudModel';

const initiative = new Int32Array(7);
let turn = 0;
let turnSeconds = 0;

export function activeSlot(): number {
  return initiative[turn];
}
export function allowed(i: number): boolean {
  return !panel.turnBased || activeSlot() === i;
}
export function beginTurn(ctx: GameContext): void {
  for (let i = 0; i < unitCount; i++) {
    stopMove(ctx, units[i]);
    targets[i] = 0;
  }
  panel.movement = rules.movement;
  panel.action = true;
  turnSeconds = 0;
  panel.active = units[activeSlot()];
  if (activeSlot() < party.length && alive(panel.active)) selected.set(panel.active);
}
export function endTurn(ctx: GameContext): void {
  for (let n = 0; n < unitCount; n++) {
    turn = (turn + 1) % unitCount;
    if (alive(units[activeSlot()])) break;
  }
  beginTurn(ctx);
}
export function initTurns(ctx: GameContext): void {
  turn = 0;
  for (let i = 0; i < unitCount; i++) initiative[i] = i;
  // Stable seeded initiative; all players/enemies act once per round.
  for (let i = unitCount - 1; i > 0; i--) {
    const j = Math.floor(ctx.rng.range(0, i + 1));
    const t = initiative[i];
    initiative[i] = initiative[j];
    initiative[j] = t;
  }
  beginTurn(ctx);
  selected.clear();
}

export function toggleTurns(ctx: GameContext): void {
  panel.turnBased = !panel.turnBased;
  turn = 0;
  beginTurn(ctx);
}

export function updateTurns(ctx: GameContext): void {
  turnSeconds += ctx.dt;
  if (!alive(panel.active) || (activeSlot() >= party.length && (!panel.action || turnSeconds >= 4)))
    endTurn(ctx);
}
