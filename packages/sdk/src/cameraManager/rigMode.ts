import type { GameContext } from '../defineGame';
import type { makeManagerState } from './state';
import { readRigView } from './rigView';

/**
 * Reuse the owning facade's builtin rigs with preallocated saved options.
 *
 * @param state
 * @param facade
 * @param entity
 * @example const overridden = applyManagerRig(manager.state, facade, pawn);
 */
export function applyManagerRig(
  state: ReturnType<typeof makeManagerState>,
  facade: GameContext['camera'],
  entity: number,
): boolean {
  const rig = state.rig;
  if (!rig.mode) return false;
  if (rig.mode === 'fixed') {
    if (!rig.fixedInitialized) {
      readRigView(facade.state, rig.fixed);
      rig.fixedInitialized = true;
    }
    facade.set(rig.fixed.position, rig.fixed.rotation, rig.fixed.fovYDeg);
    facade.state.mode = 'fixed';
    return true;
  }
  if (!entity) return false;
  if (rig.mode === 'first-person') {
    rig.first.fovYDeg = state.defaultFOV;
    facade.firstPerson(entity, rig.first);
  } else {
    rig.follow.fovYDeg = state.defaultFOV;
    facade.follow(entity, rig.follow);
  }
  const camera = facade.state,
    q = camera.rotation,
    v = rig.freeCamOffset;
  // Rotate the camera-local translation into world space, without scratch allocation.
  const tx = 2 * (q.y * v.z - q.z * v.y),
    ty = 2 * (q.z * v.x - q.x * v.z),
    tz = 2 * (q.x * v.y - q.y * v.x);
  const x = v.x + q.w * tx + q.y * tz - q.z * ty + rig.viewTargetOffset.x;
  const y = v.y + q.w * ty + q.z * tx - q.x * tz + rig.viewTargetOffset.y;
  const z = v.z + q.w * tz + q.x * ty - q.y * tx + rig.viewTargetOffset.z;
  camera.position.x = Math.fround(camera.position.x + x);
  camera.position.y = Math.fround(camera.position.y + y);
  camera.position.z = Math.fround(camera.position.z + z);
  camera.offset.x = Math.fround(camera.offset.x + x);
  camera.offset.y = Math.fround(camera.offset.y + y);
  camera.offset.z = Math.fround(camera.offset.z + z);
  if (rig.mode === 'free') {
    readRigView(camera, state.incoming);
    facade.set(state.incoming.position, state.incoming.rotation, state.incoming.fovYDeg);
  }
  return true;
}
