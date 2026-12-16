/** AI decisions issue navigation requests; the engine owns possession and walking. */
import {
  actors,
  addItem,
  destroyActor,
  Health,
  moveTo,
  reportNoise,
  stopMovement,
  staminaOf,
  Transform,
  type GameContext,
} from 'gameable';
import { dead } from './actors';
import { burden, getAttribute } from './cargo';
import { threats } from './content';
import { finish } from './mode';
import { run } from './state';
const threat = threats.get('listener')!;
const playerPoint = { x: 0, y: 1.15, z: 9 };
const mateNames = ['mate1', 'mate2'];
const aiNames = ['mateAI1', 'mateAI2'];
const patrolNames = ['patrol1', 'patrol2', 'patrol3'];
export function crew(ctx: GameContext): void {
  const monster = actors.named('listener');
  const controller = actors.named('monsterAI');
  if (!monster || !controller) return;
  if (run.phase !== 'expedition' || run.result) {
    stopMovement(ctx, controller);
    for (let i = 0; i < aiNames.length; i++) {
      const ai = actors.named(aiNames[i]);
      if (ai) stopMovement(ctx, ai);
    }
    return;
  }
  playerPoint.x = Transform.x[ctx.player];
  playerPoint.z = Transform.z[ctx.player];
  if (run.hidden) run.target = 0;
  if (
    !run.hidden &&
    distance(monster.position.x, monster.position.z, playerPoint.x, playerPoint.z) < threat.reach
  ) {
    Health.current[ctx.player] = 0;
    finish(ctx, false);
    return;
  }
  for (let i = 0; i < mateNames.length; i++) {
    const mate = actors.named(mateNames[i]);
    const ai = actors.named(aiNames[i]);
    if (!mate || !ai) continue;
    if (
      distance(monster.position.x, monster.position.z, mate.position.x, mate.position.z) <
      threat.reach
    ) {
      mate.state.dead = true;
      if (run.target === mate.entity) run.target = 0;
    }
    if (dead(mate)) {
      stopMovement(ctx, ai);
      continue;
    }
    // Small nearby detours collect salvage without replacing the follow objective.
    const all = actors.all();
    for (let j = 0; j < all.length; j++) {
      const pickup = all[j];
      if (
        pickup.class.name !== 'Salvage' ||
        !pickup.alive ||
        (pickup.state.pickup as { cooldown: number }).cooldown !== 0
      )
        continue;
      if (distance(mate.position.x, mate.position.z, pickup.position.x, pickup.position.z) > 1.3)
        continue;
      if (addItem(mate, (pickup.props as { item: string }).item) === 0) {
        destroyActor(ctx, pickup);
        break;
      }
    }
  }
  if (ctx.elapsed < run.orderAt) return;
  run.orderAt = ctx.elapsed + 0.4;
  if (run.target && !run.hidden) {
    playerPoint.x = Transform.x[run.target];
    playerPoint.z = Transform.z[run.target];
    moveTo(ctx, controller, playerPoint);
  } else if (run.investigating) {
    const noise = actors.named('noise');
    if (noise) {
      moveTo(ctx, controller, noise.position);
      if (distance(monster.position.x, monster.position.z, noise.position.x, noise.position.z) < 1)
        run.investigating = false;
    }
    run.heard = 0;
  } else {
    const patrol = actors.named(patrolNames[run.patrol]);
    if (patrol) {
      if (
        distance(monster.position.x, monster.position.z, patrol.position.x, patrol.position.z) < 1
      )
        run.patrol = (run.patrol + 1) % 3;
      moveTo(ctx, controller, patrol.position);
    }
  }
  playerPoint.x = Transform.x[ctx.player];
  playerPoint.z = Transform.z[ctx.player];
  for (let i = 0; i < mateNames.length; i++) {
    const mate = actors.named(mateNames[i]);
    const ai = actors.named(aiNames[i]);
    if (mate && ai && !dead(mate)) {
      burden(mate);
      (ai.props as { moveSpeed: number }).moveSpeed = getAttribute(mate, 'moveSpeed') * 0.8;
      moveTo(ctx, ai, playerPoint);
    }
  }
}
export function distance(x: number, z: number, tx: number, tz: number): number {
  return Math.hypot(tx - x, tz - z);
}
export function sprintNoise(ctx: GameContext): void {
  const bag = actors.named('cargo');
  if (
    !bag ||
    !staminaOf(bag).active ||
    !staminaOf(bag).requested ||
    ctx.elapsed < run.noiseAt ||
    run.hidden
  )
    return;
  const move = ctx.input.axis2('A', 'D', 'S', 'W');
  if (move.x === 0 && move.y === 0) return;
  run.noiseAt = ctx.elapsed + 0.35;
  playerPoint.x = Transform.x[ctx.player];
  playerPoint.z = Transform.z[ctx.player];
  reportNoise(ctx, playerPoint, 1, ctx.player);
}
