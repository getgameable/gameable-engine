import {
  Transform,
  actors,
  applyDamage,
  destroyActor,
  faceToward,
  moveState,
  stopMove,
  type GameContext,
} from 'gameable';
import {
  alive,
  party,
  previousX,
  previousZ,
  rules,
  selected,
  targets,
  unitCount,
  units,
} from './party';
import { allowed, updateTurns } from './turns';
import { goal, move } from './orders';
import { panel } from './hudModel';

const cooldown = new Float32Array(7);
const from = { x: 0, y: 0, z: 0 };
const direction = { x: 0, y: 0, z: 0 };
const hitOptions = { at: from, direction, strength: 'small' as const };

export function initCombat(): void {
  cooldown.fill(0);
}

export function combat(ctx: GameContext): void {
  let friends = 0,
    foes = 0;
  for (let i = 0; i < unitCount; i++) {
    const e = units[i];
    if (!alive(e)) continue;
    if (i < party.length) friends++;
    else foes++;
    if (panel.turnBased && allowed(i)) {
      const distance = Math.hypot(Transform.x[e] - previousX[i], Transform.z[e] - previousZ[i]);
      panel.movement = Math.max(0, panel.movement - distance);
      if (panel.movement <= 0.02) stopMove(ctx, e);
    }
    previousX[i] = Transform.x[e];
    previousZ[i] = Transform.z[e];
    cooldown[i] = Math.max(0, cooldown[i] - ctx.dt);
    if (!allowed(i)) continue;
    if (i >= party.length && !alive(targets[i])) {
      let nearest = Infinity;
      for (let j = 0; j < party.length; j++) {
        const other = units[j];
        if (!alive(other)) continue;
        const d = Math.hypot(
          Transform.x[e] - Transform.x[other],
          Transform.z[e] - Transform.z[other],
        );
        if (d < nearest) {
          nearest = d;
          targets[i] = other;
        }
      }
    }
    const target = targets[i];
    if (!alive(target) || (panel.turnBased && !panel.action)) {
      targets[i] = 0;
      continue;
    }
    goal.x = Transform.x[target];
    goal.y = 0;
    goal.z = Transform.z[target];
    const distance = Math.hypot(Transform.x[e] - goal.x, Transform.z[e] - goal.z);
    if (distance <= rules.reach) {
      stopMove(ctx, e);
      if (cooldown[i] <= 0 || panel.turnBased) {
        faceToward(e, goal);
        applyDamage(ctx, target, rules.damage);
        from.x = Transform.x[target];
        from.y = Transform.y[target] + 0.3;
        from.z = Transform.z[target];
        direction.x = from.x - Transform.x[e];
        direction.z = from.z - Transform.z[e];
        ctx.character.hit(target, hitOptions);
        cooldown[i] = rules.interval;
        if (panel.turnBased) panel.action = false;
        if (!alive(target)) {
          const actor = actors.of(target);
          if (actor) {
            stopMove(ctx, target);
            destroyActor(ctx, actor);
          }
        }
      }
    } else if (moveState(e) !== 'moving' && (!panel.turnBased || panel.movement > 0.05))
      move(ctx, i);
  }
  selected.prune(alive);
  if (!friends || !foes) {
    panel.phase = friends ? 'won' : 'lost';
    panel.pathCount = 0;
    panel.destination.visible = panel.budget.visible = false;
    for (let i = 0; i < unitCount; i++) stopMove(ctx, units[i]);
  } else if (panel.turnBased) updateTurns(ctx);
}
