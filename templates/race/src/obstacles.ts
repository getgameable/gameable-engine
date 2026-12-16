/** Sample the same authored motion used by the engine mover module. */
import { moverPose } from 'gameable';
import { MOVER_OPTIONS } from './course';
export function obstaclePose(
  i: number,
  time: number,
  out: { x: number; y: number; z: number; yaw: number },
): void {
  moverPose(MOVER_OPTIONS[i], time, out);
}
