/** Character animation and HUD snapshots, rebuilt only on semantic changes. */
import { Velocity, actors, movementOf, moveState, type GameContext } from 'gameable';
import { guardianNames } from './actors/Dungeon';
import { updateMarker } from './pointer';
import { run } from './state';

const model = {
  text: {
    title: 'Vault of the four guardians',
    health: 100,
    guardians: 4,
    treasure: 'Closed',
    hover: '',
    status: '',
    help: 'Click ground: walk · hold: follow cursor · click enemy/chest/exit: act · Q/E: rotate · wheel: zoom · WASD/middle drag: pan · R: follow · touch: tap/drag/pinch · gamepad: left stick move, A act, R3 follow',
  },
  crosshair: false,
  message: '',
};
const mirror = { hp: -1, kills: -1, treasure: '', hover: '', status: '', message: '' };
let hudView: { text: typeof model.text; crosshair: boolean; message: string };

export function resetHud(): void {
  mirror.hp = -1;
}

export function presentation(ctx: GameContext): void {
  updateMarker(ctx);
  const motion = movementOf(ctx.player);
  if (motion)
    ctx.character.setState(
      ctx.player,
      Math.hypot(motion.velocity.x, motion.velocity.z) > 0.1 ? 'run' : 'idle',
      motion.velocity.x,
      motion.velocity.y,
      motion.velocity.z,
      motion.isMovingOnGround,
    );
  for (let i = 0; i < 4; i++) {
    const enemy = actors.named(guardianNames[i]);
    if (!enemy) continue;
    const e = enemy.entity;
    ctx.character.setState(
      e,
      Math.hypot(Velocity.x[e], Velocity.z[e]) > 0.1 ? 'run' : 'idle',
      Velocity.x[e],
      Velocity.y[e],
      Velocity.z[e],
      true,
    );
  }
  // Flat scalar fields are serialized only when dirty, with no fresh nested records each tick.
  model.text.health = run.hp;
  model.text.guardians = 4 - run.kills;
  model.text.treasure = actors.named('chest')!.state.opened ? 'Recovered' : 'Closed';
  model.text.hover = run.hover ? (actors.of(run.hover)?.name ?? '') : '';
  model.text.status =
    moveState(ctx.player) === 'failed'
      ? 'No route to that point'
      : 'Defeat four guardians, open the chest, then click the exit';
  model.message = run.won
    ? 'Treasure recovered — dungeon cleared'
    : run.hp === 0
      ? 'Defeated — reload to retry'
      : '';
  // HUD facade compares nested models by identity. Build a snapshot only on a semantic change.
  if (
    mirror.hp !== run.hp ||
    mirror.kills !== run.kills ||
    mirror.treasure !== model.text.treasure ||
    mirror.hover !== model.text.hover ||
    mirror.status !== model.text.status ||
    mirror.message !== model.message
  ) {
    mirror.hp = run.hp;
    mirror.kills = run.kills;
    mirror.treasure = model.text.treasure;
    mirror.hover = model.text.hover;
    mirror.status = model.text.status;
    mirror.message = model.message;
    hudView = { text: { ...model.text }, crosshair: false, message: model.message };
  }
  ctx.hud.set(hudView);
}
