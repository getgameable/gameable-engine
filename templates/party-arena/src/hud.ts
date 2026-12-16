import { gameState, type GameContext } from 'gameable';
import { roster, aliveCount } from './roster';
import { rotation, roundState } from './content';
// Models and standings are preallocated. No role/team lane is ever published for opponents.
const standing = roster.map((entry) => ({ id: entry.id, name: entry.name, points: 0 }));
const order = new Int8Array(6);
const text: Record<string, string> = {
  round: '',
  timer: '',
  game: '',
  rules: '',
  alive: '',
  role: '',
  goals: '',
  points: '',
  podium: '',
  controls: 'WASD move · Space jump · F shove/tag · E lantern · R restart',
};
const models = [
  { text: { ...text }, crosshair: false, message: '' },
  { text: { ...text }, crosshair: false, message: '' },
];
let publish: GameContext['hud']['set'];
export function installHud(ctx: GameContext): void {
  if (ctx.hud.set !== ignorePrompt) publish = ctx.hud.set.bind(ctx.hud);
  // Interactable owns selection and input; the party model owns the complete overlay.
  ctx.hud.set = ignorePrompt;
}
function ignorePrompt(): boolean {
  return false;
}
let modelIndex = 0;
let last = -1,
  lastRevision = -1,
  lastAlive = -1,
  lastGoals = -1,
  lastRound = -1;
let lastPhase = '';
export function roleFor(id: number): string {
  return roster[id]?.role ?? '';
}
export function resetHud(): void {
  last = -1;
  lastPhase = '';
  lastRevision = -1;
}
export function updateHud(): void {
  const state = gameState();
  const seconds = Math.ceil(state?.props.phaseTimeRemaining ?? 0),
    alive = aliveCount();
  if (
    seconds === last &&
    lastPhase === roundState.phase &&
    lastRound === roundState.round &&
    lastRevision === roundState.revision &&
    lastAlive === alive &&
    lastGoals === roundState.goals
  ) {
    return;
  }
  last = seconds;
  lastPhase = roundState.phase;
  lastRound = roundState.round;
  lastRevision = roundState.revision;
  lastAlive = alive;
  lastGoals = roundState.goals;
  modelIndex = 1 - modelIndex;
  const model = models[modelIndex],
    text = model.text;
  const game = rotation.get(roundState.kind)!;
  for (let i = 0; i < roster.length; i++) {
    standing[i].points = roster[i].points;
    order[i] = i;
  }
  // Six entries: stable insertion sort gives deterministic ties by roster id.
  for (let i = 1; i < order.length; i++) {
    const value = order[i];
    let j = i - 1;
    while (j >= 0 && standing[order[j]].points < standing[value].points) {
      order[j + 1] = order[j];
      j--;
    }
    order[j + 1] = value;
  }
  text.round = `Round ${roundState.round}/5 · ${roundState.phase}`;
  text.timer = `${Math.ceil(state?.props.phaseTimeRemaining ?? 0)}s`;
  text.game = game.name;
  text.rules = game.rules;
  text.alive = `Alive ${aliveCount()}/6`;
  text.role = `Your role: ${roleFor(0) || 'contender'}`;
  text.goals = `Lanterns ${roundState.goals}/3`;
  text.points = '';
  text.podium = '';
  if (roundState.phase === 'results' || roundState.ended) {
    for (let i = 0; i < order.length; i++) {
      const entry = standing[order[i]];
      text.points += `${i + 1}. ${entry.name}: ${entry.points}  `;
      if (roundState.ended && i < 3) text.podium += `${i + 1}. ${entry.name}  `;
    }
  }
  model.message = roundState.ended
    ? 'Final podium · R to play again'
    : roster[0].alive
      ? ''
      : 'Eliminated · watch the round';
  publish(model);
}
