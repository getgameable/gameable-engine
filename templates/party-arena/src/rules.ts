import { activateAbility, actors, endPhase, physics, Transform, type GameContext } from 'gameable';
import { roster, aliveCount, eliminate, syncSeats } from './roster';
import { placements, roundState } from './content';
export const goalDone = new Uint8Array(3);
export const knockX = new Float32Array(6),
  knockZ = new Float32Array(6);
export const skillOwners: number[] = new Array<number>(6).fill(0);
export function finish(ctx: GameContext, team: number): void {
  if (roundState.finished || roundState.phase !== 'round') return;
  roundState.winnerTeam = team;
  roundState.finished = true;
  endPhase(ctx);
}
export function award(ctx: GameContext): void {
  if (!roundState.finished) {
    roundState.winnerTeam = roundState.kind === 'hidden' ? 2 : 0;
    roundState.finished = true;
  }
  for (let i = 0; i < roster.length; i++) {
    const entry = roster[i];
    const place =
      roundState.kind === 'hidden'
        ? entry.team === roundState.winnerTeam
          ? 1
          : 6
        : entry.alive
          ? 1
          : entry.place;
    entry.points += placements.get(String(place))!.points;
  }
  syncSeats(ctx);
  roundState.revision++;
}
export function lightGoal(ctx: GameContext, entity: number, goal: number): boolean {
  if (
    roundState.phase !== 'round' ||
    roundState.finished ||
    roundState.kind !== 'hidden' ||
    goalDone[goal]
  )
    return false;
  for (let i = 0; i < roster.length; i++) {
    const entry = roster[i];
    if (entry.entity !== entity || !entry.alive || entry.role !== 'runner') continue;
    goalDone[goal] = 1;
    roundState.goals++;
    if (roundState.goals === 3) finish(ctx, 1);
    return true;
  }
  return false;
}
export function attack(_ctx: GameContext, id: number): boolean {
  const from = roster[id];
  if (roundState.phase !== 'round' || roundState.finished || !from.alive) return false;
  if (roundState.kind === 'hidden' && from.role !== 'seeker') return false;
  let target = -1,
    distance = 2.3 * 2.3;
  for (let i = 0; i < roster.length; i++) {
    if (i === id || !roster[i].alive) continue;
    const entity = roster[i].entity;
    const dx = Transform.x[entity] - Transform.x[from.entity],
      dz = Transform.z[entity] - Transform.z[from.entity];
    const d = dx * dx + dz * dz;
    if (d < distance) {
      distance = d;
      target = i;
    }
  }
  if (target < 0) return false;
  const owner = actors.of(skillOwners[id]);
  if (!owner || !activateAbility(owner, 'party.shove')) return false;
  if (roundState.kind === 'hidden') eliminate(roster[target].entity);
  else {
    const dx = Transform.x[roster[target].entity] - Transform.x[from.entity];
    const dz = Transform.z[roster[target].entity] - Transform.z[from.entity];
    const length = Math.hypot(dx, dz) || 1;
    knockX[target] = (dx / length || 1) * 12;
    knockZ[target] = (dz / length) * 12;
  }
  return true;
}
export function stepKnock(): void {
  for (let i = 0; i < roster.length; i++) {
    if (!roster[i].alive || (Math.abs(knockX[i]) < 0.05 && Math.abs(knockZ[i]) < 0.05)) continue;
    physics.moveCharacter(roster[i].entity, knockX[i], 0, knockZ[i]);
    knockX[i] *= 0.94;
    knockZ[i] *= 0.94;
  }
}
export function checkVictory(ctx: GameContext): void {
  if (roundState.kind === 'knock' && aliveCount() <= 1) finish(ctx, 0);
  if (roundState.kind === 'hidden') {
    let runners = 0;
    for (let i = 0; i < roster.length; i++)
      if (roster[i].alive && roster[i].role === 'runner') runners++;
    if (!runners) finish(ctx, 2);
  }
}
