/**
 * What the game tells the page, as one HUD model: the phase, which hero is in focus, the
 * objective, the hero's health, the enemies left, a message, and a moment (a cutscene slot)
 * to play. The page (`src/main.ts`) draws it. Sent only on the frames it changed.
 */
import { Health, type GameContext } from 'gameable';

import { state } from './state';
import { enemiesCount } from './systems/enemies';

export interface ActionHud {
  phase: string;
  focus: number;
  objective: string;
  health: number;
  max: number;
  enemies: number;
  fallen: number;
  message: string;
  moment: string;
}

const counts = { standing: 0, fallen: 0 };

const mirror: ActionHud = {
  phase: '',
  focus: -1,
  objective: '',
  health: -1,
  max: -1,
  enemies: -1,
  fallen: -1,
  message: '',
  moment: '',
};

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

export function resetHud(): void {
  mirror.phase = '';
  mirror.focus = -1;
  mirror.objective = '';
  mirror.health = -1;
  mirror.max = -1;
  mirror.enemies = -1;
  mirror.fallen = -1;
  mirror.message = '';
  mirror.moment = '';
}

export function updateHud(ctx: GameContext): void {
  const hero = state.hero;
  const health = hero === 0 ? 0 : Math.max(0, Math.round(Health.current[hero] ?? 0));
  const max = hero === 0 ? 0 : Math.round(Health.max[hero] ?? 100);
  if (state.phase === 'play' && state.fightStarted) enemiesCount(ctx, counts);
  else counts.standing = counts.fallen = 0;
  const enemies = counts.standing;
  const objective =
    state.phase !== 'play'
      ? ''
      : !state.fightStarted
        ? text(ctx.rules.objectiveWalk, 'Cross the drowned court')
        : !state.fightDone
          ? text(ctx.rules.objectiveFight, 'Cut down the risen soldiers')
          : text(ctx.rules.objectiveDone, 'The way is open: through the doors');
  const message =
    state.phase === 'dead'
      ? text(ctx.rules.loseMessage, 'YOU FELL')
      : state.phase === 'won'
        ? text(ctx.rules.winMessage, 'THE GATE IS YOURS')
        : '';
  const moment = state.moment;
  if (
    state.phase === mirror.phase &&
    state.focus === mirror.focus &&
    objective === mirror.objective &&
    health === mirror.health &&
    max === mirror.max &&
    enemies === mirror.enemies &&
    counts.fallen === mirror.fallen &&
    message === mirror.message &&
    moment === mirror.moment
  )
    return;
  mirror.phase = state.phase;
  mirror.focus = state.focus;
  mirror.objective = objective;
  mirror.health = health;
  mirror.max = max;
  mirror.enemies = enemies;
  mirror.fallen = counts.fallen;
  mirror.message = message;
  mirror.moment = moment;
  ctx.hud.set({
    phase: state.phase,
    focus: state.focus,
    objective,
    health,
    max,
    enemies,
    fallen: counts.fallen,
    message,
    moment,
  });
  // A moment is sent once; the page plays it.
  state.moment = '';
}
