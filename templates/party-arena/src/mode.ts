import { defineGameMode, GameMode, physics } from 'gameable';
import { roundState, rotation } from './content';
import { roster, syncSeats } from './roster';
import { resetArena } from './arena';
import { resetBots, stopBots } from './bots';
import { award, goalDone, knockX, knockZ } from './rules';
let random = 1;
export function seedRoles(seed: number): void {
  random = seed | 0 || 1;
}
export const PartyMode = defineGameMode('PartyMode', {
  props: {
    ...GameMode.spec.props!,
    rounds: 5,
    respawnDelay: -1,
    phases: [
      { name: 'lobby', duration: 3 },
      { name: 'round', duration: 24, respawn: false },
      { name: 'results', duration: 4 },
    ],
    teams: [
      { name: 'runners', maxSize: 6 },
      { name: 'seeker', maxSize: 1 },
    ],
  },
  readyToStartMatch(_self, ctx) {
    return ctx.started;
  },
  onRoundStarted(_self, event, ctx) {
    roundState.round = event.round;
    roundState.starts++;
    roundState.finished = false;
    roundState.elapsed = 0;
    roundState.goals = 0;
    roundState.winnerTeam = 0;
    roundState.kind = event.round === 1 ? 'knock' : rotation.get(roundState.kind)!.next;
    random ^= random << 13;
    random ^= random >>> 17;
    random ^= random << 5;
    roundState.seeker = (random >>> 0) % roster.length;
    goalDone.fill(0);
    knockX.fill(0);
    knockZ.fill(0);
    for (let i = 0; i < roster.length; i++) {
      const entry = roster[i];
      entry.alive = true;
      entry.place = 0;
      entry.role =
        roundState.kind === 'hidden' ? (i === roundState.seeker ? 'seeker' : 'runner') : '';
      entry.team = entry.role === 'seeker' ? 2 : 1;
    }
    roster[0].entity = ctx.player;
    physics.teleport(ctx.player, 0, 9.15, 3);
    resetArena(ctx);
    resetBots(ctx);
    syncSeats(ctx);
  },
  onPhaseStarted(_self, event) {
    roundState.phase = event.phase;
  },
  onPhaseEnded(_self, event, ctx) {
    if (event.phase === 'round') {
      award(ctx);
      stopBots(ctx);
    }
  },
  onRoundEnded() {
    roundState.ends++;
  },
  onMatchEnded() {
    roundState.ended = true;
    roundState.phase = 'podium';
  },
});
export function resetMatchState(): void {
  roundState.phase = 'waiting';
  roundState.round = 0;
  roundState.starts = 0;
  roundState.ends = 0;
  roundState.ended = false;
  roundState.finished = false;
  roundState.revision++;
  for (let i = 0; i < roster.length; i++) {
    roster[i].points = 0;
    roster[i].alive = true;
    roster[i].role = '';
  }
}
