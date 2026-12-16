import {
  actors,
  camera,
  character,
  faceToward,
  playerControllerOf,
  possess,
  Transform,
  type GameContext,
} from 'gameable';
import { distance, pass, shoot, tackle } from './possession';
import { controllers, match, roster } from './state';
const aim = { x: 1, y: 0, z: 0 };
const facing = { x: 0, y: 5.15, z: 0 };
const eye = { x: 0, y: 18, z: 17 };
const look = { x: 0, y: 4, z: 0 };
const rotation = { x: 0, y: 0, z: 0, w: 1 };

export function switchPlayer(ctx: GameContext): void {
  let best = -1;
  let range = Infinity;
  for (let i = 0; i < 3; i++) {
    if (i === match.controlled) continue;
    const d = distance(roster[i], match.ball);
    if (d < range) {
      best = i;
      range = d;
    }
  }
  const human = playerControllerOf(0);
  if (best < 0 || !human) return;
  const old = match.controlled;
  possess(ctx, human, roster[best]);
  possess(ctx, actors.of(controllers[old])!, roster[old]);
  match.controlled = best;
  match.charge = 0;
  match.wasCharging = false;
}
export function resetControls(): void {
  aim.x = 1;
  aim.z = 0;
}
export function controls(ctx: GameContext, frozen: boolean): void {
  if (ctx.input.pressed('Tab')) switchPlayer(ctx);
  if (ctx.input.pressed('KeyC')) match.follow = !match.follow;
  const e = roster[match.controlled];
  const move = ctx.input.axis2('A', 'D', 'S', 'W');
  const length = Math.hypot(move.x, move.y) || 1;
  const x = frozen ? 0 : (move.x / length) * 4;
  const z = frozen ? 0 : (-move.y / length) * 4;
  ctx.physics.moveCharacter(e, x, 0, z);
  character.setState(e, x || z ? 'run' : 'idle', x, 0, z, true);
  if (x || z) {
    aim.x = x;
    aim.z = z;
    facing.x = Transform.x[e] + x;
    facing.z = Transform.z[e] + z;
    faceToward(e, facing);
  }
  if (!frozen) {
    if (ctx.input.pressed('KeyE')) pass(ctx, match.controlled, aim.x, aim.z);
    if (ctx.input.pressed('KeyQ')) tackle(match.controlled);
    const held = ctx.input.isDown('Space');
    if (held && match.owner === match.controlled) match.charge = Math.min(1, match.charge + ctx.dt);
    if (!held && match.wasCharging) shoot(ctx, match.controlled, match.charge);
    match.wasCharging = held;
  }
  const ballX = Transform.x[match.ball];
  eye.x = match.follow ? Transform.x[e] - 5 : Math.max(-5, Math.min(5, ballX));
  eye.y = match.follow ? 9 : 18;
  eye.z = match.follow ? Transform.z[e] + 7 : 17;
  look.x = match.follow ? Transform.x[e] : ballX;
  look.z = match.follow ? Transform.z[e] : 0;
  const broadcast = actors.named('broadcast');
  if (broadcast) broadcast.setPosition(ctx, eye);
  camera.set(eye, rotation, 60);
  camera.lookAt(look);
}
