/** Course state and event hooks; movement is owned by the SDK controller. */
import {
  actors,
  createThirdPersonController,
  onTrigger,
  respawnPlayer,
  setRespawnPoint,
  type GameContext,
  type ActorOther,
} from 'gameable';
import { drawHud, resetHud } from './hud';
import level from './level.json';

export const controller = createThirdPersonController(undefined, {
  jumpAction: 'jump',
  dashAction: 'dash',
  coyoteSeconds: 0.12,
  jumpBufferSeconds: 0.14,
  dashSpeed: 14,
  dashSeconds: 0.16,
  dashCooldown: 1,
});
export const course = {
  stars: 0,
  total: 0,
  time: 0,
  best: 0,
  finished: false,
  checkpoint: false,
  atFlag: false,
};
const start = { x: 0, y: 11.4, z: 0 };

/** Reset session state and register the named premade trigger callbacks. */
export function initCourse(ctx: GameContext): void {
  course.stars = course.time = course.best = 0;
  course.finished = course.checkpoint = course.atFlag = false;
  course.total = level.actors.filter((a) => a.class === 'Star').length;
  controller.reset(ctx);
  resetHud();
  onTrigger(ctx, 'kill', { enter: kill });
  onTrigger(ctx, 'flag', { enter: enterFlag, exit: exitFlag });
  onTrigger(ctx, 'checkpointNotice', { enter: checkpoint });
}
function player(other: ActorOther, ctx: GameContext): boolean {
  return (typeof other === 'number' ? other : other.entity) === ctx.player;
}
function kill(other: ActorOther, ctx: GameContext): void {
  if (!ctx.started || course.finished || !player(other, ctx)) return;
  respawnPlayer(ctx, ctx.player);
  controller.reset(ctx);
}
function checkpoint(other: ActorOther, ctx: GameContext): void {
  if (ctx.started && player(other, ctx)) course.checkpoint = true;
}
function enterFlag(other: ActorOther, ctx: GameContext): void {
  if (player(other, ctx)) course.atFlag = true;
}
function exitFlag(other: ActorOther, ctx: GameContext): void {
  if (player(other, ctx)) course.atFlag = false;
}
function finish(ctx: GameContext): void {
  if (!ctx.started || course.finished || !course.atFlag || course.stars !== course.total) return;
  course.finished = true;
  if (course.best === 0 || course.time < course.best) course.best = course.time;
}
/** Restart the complete course, keeping the session best. */
export function retry(ctx: GameContext): void {
  ctx.levels.load(ctx, 'main');
  const marker = actors.named('playerStart');
  if (marker) {
    start.x = marker.position.x;
    start.y = marker.position.y;
    start.z = marker.position.z;
  }
  setRespawnPoint(ctx.player, start, 0);
  respawnPlayer(ctx, ctx.player);
  controller.reset(ctx);
  course.stars = course.time = 0;
  course.finished = course.checkpoint = course.atFlag = false;
}
/** Step the timer, controller and flat HUD only after the shared start contract. */
export function updateCourse(ctx: GameContext): void {
  if (ctx.started && ctx.input.action('retry').pressed) retry(ctx);
  if (ctx.started && !course.finished) course.time += ctx.dt;
  finish(ctx);
  controller.update(ctx, !ctx.started || course.finished);
  drawHud(ctx);
}
