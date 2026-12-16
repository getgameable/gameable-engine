import { gameState, type GameContext } from 'gameable';
import { match, team, teamNames } from './state';
import { score } from './rules';
const mirror = { key: -1, owner: '', half: '', banner: '', controlled: -1, follow: false };
export function resetHud(): void {
  mirror.key = -1;
}
/** Quantized dirty HUD, using the base's page/guest bridge. */
export function updateHud(ctx: GameContext): void {
  const state = gameState()?.props;
  const clock = Math.ceil(state?.phaseTimeRemaining ?? 0);
  const power = Math.round(match.charge * 10);
  const owner = match.owner < 0 ? 'Loose ball' : teamNames[team(match.owner)];
  const half =
    state?.rulesState === 'ended'
      ? 'Full time'
      : state?.phase === 'half2'
        ? 'Half 2'
        : state?.phase === 'half1'
          ? 'Half 1'
          : 'Kickoff';
  // Dirty fields are compared before formatting; gameplay frames allocate nothing here.
  const key = score(1) * 1000000 + score(2) * 10000 + clock * 100 + power;
  if (
    mirror.key === key &&
    mirror.owner === owner &&
    mirror.half === half &&
    mirror.banner === match.banner &&
    mirror.controlled === match.controlled &&
    mirror.follow === match.follow
  )
    return;
  mirror.key = key;
  mirror.owner = owner;
  mirror.half = half;
  mirror.banner = match.banner;
  mirror.controlled = match.controlled;
  mirror.follow = match.follow;
  ctx.hud.set({
    crosshair: false,
    message: match.banner,
    text: {
      score: `Lanterns ${score(1)} · ${score(2)} Comets`,
      clock: `${half} · ${clock}s`,
      possession: owner,
      power: `Shot ${'▰'.repeat(power)}${'▱'.repeat(10 - power)}`,
      controls:
        'WASD move · E pass · hold Space shoot · Q tackle · Tab switch · C view · R restart',
      player: `Athlete ${match.controlled + 1} · ${match.follow ? 'Follow' : 'Broadcast'}`,
    },
  });
}
