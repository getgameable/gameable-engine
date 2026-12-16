import {
  actors,
  addScore,
  GameMode,
  defineGameMode,
  gameState,
  onTrigger,
  possess,
  setTeam,
  teamScore,
  type GameContext,
  type ActorOther,
} from 'gameable';
import { resetBall } from './possession';
import { direction, match, roster, teamNames } from './state';

export function kickoff(ctx: GameContext, receiving: number): void {
  match.restartTeam = receiving;
  match.kickoff = Number(ctx.rules.kickoffSeconds);
  resetBall(ctx);
  for (let i = 0; i < 6; i++) {
    const side = direction(i);
    ctx.physics.teleport(roster[i], -side * (2 + (i % 3) * 2.5), 5.15, ((i % 3) - 1) * 3);
    ctx.physics.moveCharacter(roster[i], 0, 0, 0);
  }
  const receiver = receiving === 1 ? 0 : 5;
  ctx.physics.teleport(roster[receiver], receiving === 1 ? -0.7 : 0.7, 5.15, 0);
}
export const StreetMatch = defineGameMode('StreetMatch', {
  props: {
    ...GameMode.spec.props!,
    teams: [
      { name: 'Lanterns', maxSize: 3 },
      { name: 'Comets', maxSize: 3 },
    ],
    phases: [
      { name: 'kickoff', duration: 1 },
      { name: 'half1', duration: 60 },
      { name: 'half2', duration: 60 },
    ],
    respawnDelay: -1,
    tieBreak: 'draw',
  },
  readyToStartMatch(_self, ctx) {
    return ctx.started;
  },
  onPostLogin(_self, controller, ctx) {
    setTeam(ctx, 0, 1);
    possess(ctx, controller, roster[match.controlled]);
  },
  onRoundStarted(self, _event, ctx) {
    self.props.restartAfter = 0;
    match.banner = '';
    match.bannerTime = 0;
    match.cooldown.fill(0);
    match.lastShot = 0;
    match.lastPass = -1;
    kickoff(ctx, 1);
  },
  onPhaseStarted(_self, event, ctx) {
    if (event.phase === 'half2') {
      match.banner = 'HALF 2';
      match.bannerTime = 1;
      kickoff(ctx, 2);
    }
  },
  onMatchEnded(_self, event) {
    match.owner = -1;
    match.charge = 0;
    match.banner =
      event.winner === null
        ? 'FULL TIME · DRAW'
        : event.winner === 1
          ? 'FULL TIME · YOU WIN'
          : 'FULL TIME · COMETS WIN';
    match.bannerTime = Infinity;
  },
});
function goal(ctx: GameContext, scoring: number): void {
  if (!live() || match.kickoff > 0) return;
  addScore(ctx, teamNames[scoring], 1);
  match.banner = 'GOAL';
  match.bannerTime = 1.5;
  kickoff(ctx, scoring === 1 ? 2 : 1);
}
function out(other: ActorOther, ctx: GameContext): void {
  const entity = typeof other === 'number' ? other : other.entity;
  if (entity !== match.ball || !live() || match.kickoff > 0) return;
  const receiving = match.lastTeam === 1 ? 2 : 1;
  const ball = actors.of(match.ball)!;
  const x = Math.max(-9, Math.min(9, ball.position.x));
  const z = Math.max(-5.5, Math.min(5.5, ball.position.z));
  kickoff(ctx, receiving);
  resetBall(ctx, x, z);
  ctx.physics.teleport(
    roster[receiving === 1 ? 0 : 5],
    x + (receiving === 1 ? -0.7 : 0.7),
    1.15,
    z,
  );
  match.banner = 'KICK-IN';
  match.bannerTime = 1;
}
export function bindPitch(ctx: GameContext): void {
  onTrigger(ctx, 'eastGoal', {
    enter(e, c) {
      if ((typeof e === 'number' ? e : e.entity) === match.ball) goal(c, 1);
    },
  });
  onTrigger(ctx, 'westGoal', {
    enter(e, c) {
      if ((typeof e === 'number' ? e : e.entity) === match.ball) goal(c, 2);
    },
  });
  onTrigger(ctx, 'northOut', { enter: out });
  onTrigger(ctx, 'southOut', { enter: out });
  onTrigger(ctx, 'eastOut', { enter: out });
  onTrigger(ctx, 'westOut', { enter: out });
}
export function live(): boolean {
  const state = gameState()?.props;
  return state?.rulesState === 'inProgress' && state.phase !== 'kickoff';
}
export function score(team: number): number {
  return teamScore(team);
}
