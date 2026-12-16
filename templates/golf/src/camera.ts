import { camera, type GameContext } from 'gameable';
import { golf, roster } from './state';

const view = { distance: 5, height: 1, yaw: 0, pitch: -0.35 };
/** The flyover uses the same arm, gliding down to the ball's aim view. */
export function golfCamera(_ctx: GameContext): void {
  const ball = roster[golf.turn].ball;
  if (!ball) return;
  // A +Z shot needs the camera on the -Z side of the ball.
  view.yaw = golf.yaw + Math.PI;
  if (golf.phase === 'flyover') golf.flyTime = Math.min(2, golf.flyTime + _ctx.dt);
  const glide = 1 - golf.flyTime / 2;
  view.distance = golf.phase === 'flyover' ? 5 + 9 * glide : golf.rolling ? 7 : 5;
  view.height = golf.phase === 'flyover' ? 1.2 + 6.8 * glide : 1.2;
  view.pitch = golf.phase === 'flyover' ? -0.35 - 0.35 * glide : -0.35;
  if (golf.phase === 'flyover') view.yaw += glide * 0.6;
  camera.follow(ball.entity, view);
}
