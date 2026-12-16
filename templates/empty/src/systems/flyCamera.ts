import { quatFromYawPitch, type GameContext } from 'gameable';
import { placePlayerStart } from './startHere';

const position = { x: 0, y: 0, z: 0 };
const rotation = { x: 0, y: 0, z: 0, w: 1 };
const direction = { x: 0, y: 0, z: 0 };
const followEye = { x: 0, y: 0, z: 0 };
const initialFollow = { distance: 4.5, height: 0.4, yaw: 0, pitch: -0.22 };
let fov = 60;

/** Project the follow rig's pivot out along its boom. */
function readFollowEye(state: GameContext['camera']['state']): void {
  const { position: pivot, rotation: q, armLength: arm } = state;
  followEye.x = pivot.x + arm * (2 * (q.x * q.z + q.w * q.y));
  followEye.y = pivot.y + arm * (2 * (q.y * q.z - q.w * q.x));
  followEye.z = pivot.z + arm * (1 - 2 * (q.x * q.x + q.y * q.y));
}

/** Move the solo camera using the accumulated mouse look and fly controls. */
export function updateFlyCamera(ctx: GameContext): boolean {
  const { camera, input } = ctx;
  const state = camera.state;
  if (state.mode !== 'free') {
    if (state.mode !== 'third-person') {
      initialFollow.distance = Number(ctx.rules.cameraDistance ?? 4.5);
      initialFollow.height = Number(ctx.rules.cameraHeight ?? 0.4);
      initialFollow.pitch = Number(ctx.rules.cameraPitch ?? -0.22);
      camera.follow(ctx.player, initialFollow);
    }
    readFollowEye(state);
    position.x = followEye.x;
    position.y = followEye.y;
    position.z = followEye.z;
    fov = state.fovYDeg;
  }

  const look = camera.look;
  look.pitch = Math.max(-1.5, Math.min(1.5, look.pitch));
  const forward = Number(input.isDown('W')) - Number(input.isDown('S'));
  const right = Number(input.isDown('D')) - Number(input.isDown('A'));
  // No Control: held with W or D it is the browser's close-tab or bookmark key.
  const up = Number(input.isDown('E') || input.isDown('Space')) - Number(input.isDown('Q'));
  const sinYaw = Math.sin(look.yaw);
  const cosYaw = Math.cos(look.yaw);
  const horizontal = Math.cos(look.pitch);
  direction.x = -horizontal * sinYaw;
  direction.y = Math.sin(look.pitch);
  direction.z = -horizontal * cosYaw;
  const x = right * cosYaw + forward * direction.x;
  const y = up + forward * direction.y;
  const z = -right * sinYaw + forward * direction.z;
  const speed = Number(ctx.rules.flySpeed ?? 6) * (input.isDown('Shift') ? 3 : 1);
  const step = (speed * ctx.dt) / Math.max(1, Math.hypot(x, y, z));
  position.x += x * step;
  position.y += y * step;
  position.z += z * step;
  quatFromYawPitch(rotation, look.yaw, look.pitch);
  camera.set(position, rotation, fov);
  return input.pressed('P') && placePlayerStart(ctx, direction);
}

/** Cut back to the hero if possession changes the eye position or orientation. */
export function cutToFollowIfMoved(camera: GameContext['camera']): void {
  const state = camera.state;
  readFollowEye(state);
  const q = state.rotation;
  const alignment = Math.abs(
    rotation.x * q.x + rotation.y * q.y + rotation.z * q.z + rotation.w * q.w,
  );
  if (
    Math.hypot(position.x - followEye.x, position.y - followEye.y, position.z - followEye.z) >
      0.001 ||
    alignment < 0.999999
  ) {
    camera.notifyCameraCut();
  }
}
