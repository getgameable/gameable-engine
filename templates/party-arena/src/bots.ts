import {
  AIController,
  actors,
  moveTo,
  possess,
  spawnActor,
  stopMovement,
  Transform,
  type ActorHandle,
  type GameContext,
} from 'gameable';
import { Competitor, lanterns } from './arena';
import { difficulty, roundState } from './content';
import { roster } from './roster';
import { attack, goalDone, lightGoal, skillOwners } from './rules';
export const controllers: ActorHandle[] = [];
const safe = { x: 0, y: 9.15, z: 0 };
let nextThink = 0;
export function resetBots(ctx: GameContext): void {
  nextThink = 0;
  if (!controllers.length)
    for (let i = 1; i < roster.length; i++) {
      controllers.push(
        spawnActor(ctx, AIController, {
          position: safe,
          props: { moveSpeed: difficulty.get('normal')!.speed, acceptanceRadius: 0.25 },
        }),
      );
    }
  for (let i = 1; i < roster.length; i++) {
    const old = actors.of(roster[i].entity);
    if (old) {
      old.setPosition(ctx, { x: ((i % 3) - 1) * 2, y: 9.15, z: i < 3 ? 2 : -2 });
    } else {
      const body = spawnActor(ctx, Competitor, {
        position: { x: ((i % 3) - 1) * 2, y: 9.15, z: i < 3 ? 2 : -2 },
      });
      roster[i].entity = body.entity;
    }
    skillOwners[i] = roster[i].entity;
    possess(ctx, controllers[i - 1], roster[i].entity);
    stopMovement(ctx, controllers[i - 1]);
  }
}
export function clearBots(): void {
  controllers.length = 0;
}
export function stopBots(ctx: GameContext): void {
  for (let i = 0; i < controllers.length; i++) stopMovement(ctx, controllers[i]);
}
export function stepBots(ctx: GameContext): void {
  nextThink -= ctx.dt;
  if (nextThink > 0) return;
  nextThink = difficulty.get('normal')!.thinkSeconds;
  for (let i = 1; i < roster.length; i++) {
    const entry = roster[i],
      ai = controllers[i - 1];
    if (!entry.alive) {
      stopMovement(ctx, ai);
      continue;
    }
    if (roundState.kind === 'knock') {
      moveTo(ctx, ai, safe);
      attack(ctx, i);
    } else if (entry.role === 'runner') {
      for (let g = 0; g < lanterns.length; g++) {
        if (goalDone[g]) continue;
        moveTo(ctx, ai, lanterns[g]);
        const p = lanterns[g].position;
        if (Math.hypot(Transform.x[entry.entity] - p.x, Transform.z[entry.entity] - p.z) < 1.4)
          lightGoal(ctx, entry.entity, g);
        break;
      }
    } else {
      let nearest = -1,
        distance = Infinity;
      for (let j = 0; j < roster.length; j++) {
        if (!roster[j].alive || j === i) continue;
        const d = Math.hypot(
          Transform.x[entry.entity] - Transform.x[roster[j].entity],
          Transform.z[entry.entity] - Transform.z[roster[j].entity],
        );
        if (d < distance) {
          distance = d;
          nearest = j;
        }
      }
      if (nearest >= 0) {
        safe.x = Transform.x[roster[nearest].entity];
        safe.z = Transform.z[roster[nearest].entity];
        moveTo(ctx, ai, safe);
        safe.x = 0;
        safe.z = 0;
        attack(ctx, i);
      }
    }
  }
}
