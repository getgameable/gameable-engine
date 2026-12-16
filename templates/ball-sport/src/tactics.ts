import { actors, character, moveTo, stopMovement, Transform, type GameContext } from 'gameable';
import { distance, pass, shoot, tackle } from './possession';
import { controllers, direction, match, roleNames, roles, roster, targets, team } from './state';

/** Roles choose targets; AIController owns navigation and physics walking. */
export function tactics(ctx: GameContext, frozen: boolean): void {
  match.aiClock -= ctx.dt;
  for (let i = 0; i < 6; i++) {
    if (i === match.controlled) continue;
    const ai = actors.of(controllers[i]);
    if (!ai) continue;
    const e = roster[i];
    if (frozen) {
      character.setState(e, 'idle', 0, 0, 0, true);
      stopMovement(ctx, ai);
      continue;
    }
    const dx = targets[i].x - Transform.x[e];
    const dz = targets[i].z - Transform.z[e];
    const length = Math.hypot(dx, dz);
    const speed = length > 0.5 ? 4 / length : 0;
    character.setState(e, speed ? 'run' : 'idle', dx * speed, 0, dz * speed, true);
    if (match.aiClock > 0) continue;
    const side = direction(i);
    const role = roles.get(roleNames[i % 3])!;
    const target = targets[i];
    const chasing =
      distance(e, match.ball) < role.chase && (match.owner < 0 || team(match.owner) !== team(i));
    target.x = chasing
      ? Transform.x[match.ball]
      : Math.max(-8, Math.min(8, Transform.x[match.ball] * 0.35 + role.depth * side));
    target.z = chasing
      ? Transform.z[match.ball]
      : Math.max(-4.5, Math.min(4.5, Transform.z[match.ball] * 0.4 + role.width));
    if (match.owner === i) {
      target.x = side * 9;
      target.z = 0;
      let marked = false;
      for (let j = 0; j < 6; j++)
        if (team(j) !== team(i) && distance(e, roster[j]) < 2.3) marked = true;
      if (Math.abs(side * 10 - Transform.x[e]) < 6) shoot(ctx, i, 0.65);
      else if (marked) pass(ctx, i, side, 0);
    } else if (match.owner >= 0 && team(match.owner) !== team(i)) tackle(i);
    moveTo(ctx, ai, target);
  }
  if (match.aiClock <= 0) match.aiClock = 0.25;
}
