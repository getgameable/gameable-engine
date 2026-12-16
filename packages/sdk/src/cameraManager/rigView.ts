import type { CameraState } from '../types';
import type { CameraPOV } from './types';
import { copyPOV } from './blend';
import { anglesRotation } from './limits';

const angles = { x: 0, y: 0, z: 0 };
/**
 * Resolve nominal builtin eye pose; host collision can shorten its arm afterwards.
 *
 * @param camera
 * @param out
 * @example readRigView(state, view);
 */
export function readRigView(camera: CameraState, out: CameraPOV): void {
  copyPOV(out, camera);
  if (camera.target) {
    const dx = camera.target.x - camera.position.x,
      dy = camera.target.y - camera.position.y,
      dz = camera.target.z - camera.position.z;
    angles.x = Math.atan2(dy, Math.hypot(dx, dz));
    angles.y = Math.atan2(-dx, -dz);
    angles.z = 0;
    anglesRotation(angles, out.rotation);
  }
  if (camera.mode === 'third-person' && camera.follow && camera.armLength > 0) {
    const q = out.rotation,
      d = camera.armLength;
    out.position.x += 2 * (q.x * q.z + q.y * q.w) * d;
    out.position.y += 2 * (q.y * q.z - q.x * q.w) * d;
    out.position.z += (1 - 2 * (q.x * q.x + q.y * q.y)) * d;
  }
}
/**
 * Apply an effect delta while preserving the host's builtin collision rig.
 *
 * @param camera
 * @param base
 * @param final
 * @example writeRigView(camera, base, final);
 */
export function writeRigView(camera: CameraState, base: CameraPOV, final: CameraPOV): void {
  camera.position.x = Math.fround(camera.position.x + final.position.x - base.position.x);
  camera.position.y = Math.fround(camera.position.y + final.position.y - base.position.y);
  camera.position.z = Math.fround(camera.position.z + final.position.z - base.position.z);
  camera.rotation.x = Math.fround(final.rotation.x);
  camera.rotation.y = Math.fround(final.rotation.y);
  camera.rotation.z = Math.fround(final.rotation.z);
  camera.rotation.w = Math.fround(final.rotation.w);
  camera.fovYDeg = Math.fround(final.fovYDeg);
  camera.target = undefined;
}
