/** Target pursuit, melee blows, treasure, victory and enemy damage. */
import {
  actors,
  destroyActor,
  faceToward,
  playtest,
  simpleMoveTo,
  stopMove,
  type GameContext,
} from 'gameable';
import { distance, enemyCombat, guardianNames, haltGuardian } from './actors/Dungeon';
import { pursuit, run } from './state';

const blow = { at: { x: 0, y: 0, z: 0 }, strength: 'small' as const };
const targetOrder = { acceptanceRadius: 1.35 };

export function combat(ctx: GameContext): void {
  const hero = actors.of(ctx.player);
  if (!hero || !ctx.started || run.won || run.hp === 0) return;
  run.cooldown = Math.max(0, run.cooldown - ctx.dt);
  const target = actors.of(run.target);
  if (target) {
    if (distance(hero, target) > 1.5) {
      if (ctx.elapsed >= pursuit.nextOrder) {
        simpleMoveTo(ctx, hero.entity, target.position, targetOrder);
        pursuit.nextOrder = ctx.elapsed + 0.25;
      }
    } else {
      stopMove(ctx, hero.entity);
      faceToward(hero.entity, target.position);
      if (target.class.name === 'ClickGuardian') {
        if (run.cooldown === 0) {
          target.state.hp = Math.max(0, Number(target.state.hp) - 1);
          blow.at.x = target.position.x;
          blow.at.y = target.position.y + 0.3;
          blow.at.z = target.position.z;
          ctx.character.hit(target.entity, blow);
          run.cooldown = Number(ctx.rules.attackCooldown);
          if (target.state.hp === 0) {
            haltGuardian(ctx, target);
            destroyActor(ctx, target);
            run.kills++;
            playtest.reward(1, 'guardian');
            run.target = 0;
          }
        }
      } else if (target.name === 'chest') {
        target.class.spec.onInteract?.(target, hero.entity, ctx);
        run.target = 0;
      } else if (target.name === 'exit') {
        if (run.kills === 4 && actors.named('chest')!.state.opened) {
          run.won = true;
          playtest.win('dungeon');
        }
        run.target = 0;
      }
    }
  } else run.target = 0;
  if (!run.won) run.hp = enemyCombat(ctx, hero, run.hp);
  if (run.hp === 0 || run.won) {
    if (run.hp === 0) playtest.death('guardian');
    stopMove(ctx, hero.entity);
    for (let i = 0; i < 4; i++) {
      const e = actors.named(guardianNames[i]);
      if (e) haltGuardian(ctx, e);
    }
  }
}
