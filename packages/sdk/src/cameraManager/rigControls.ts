import type { CameraState, Vec3 } from '../types';
import type { makeManagerState } from './state';
import { CameraQueries } from './queries';

/**
 * Saved controller rig selection and manager-local roll.
 *
 * @example manager.setCameraMode('third-person');
 */
export abstract class CameraRigControls extends CameraQueries {
  abstract get state(): ReturnType<typeof makeManagerState>;
  /**
   * Override the declared rig until reset; free uses a detached nominal follow eye.
   *
   * @param mode
   * @example manager.setCameraMode('free');
   */
  setCameraMode(mode: CameraState['mode']): void {
    // Plain JavaScript callers can pass anything; the type alone does not guard it.
    if (!(['first-person', 'third-person', 'free', 'fixed'] as readonly string[]).includes(mode))
      throw new Error('Invalid camera mode');
    this.state.rig.mode = mode;
    this.state.rig.fixedInitialized = false;
    this.state.enabled = true;
  }
  /**
   * Resume the game's declared camera rig.
   *
   * @example manager.resetCameraMode();
   */
  resetCameraMode(): void {
    this.state.rig.mode = null;
  }
  /**
   * Persistent override, or null for the game's normal routing.
   *
   * @example const mode = manager.cameraMode;
   */
  get cameraMode(): CameraState['mode'] | null {
    return this.state.rig.mode;
  }
  /**
   * Follow/free boom length in metres.
   *
   * @example manager.freeCamDistance = 6;
   */
  get freeCamDistance(): number {
    return this.state.rig.follow.distance;
  }
  set freeCamDistance(value: number) {
    if (!Number.isFinite(value) || value < 0) throw new Error('Invalid camera distance');
    this.state.rig.follow.distance = value;
  }
  /**
   * Camera-local offset applied by the selected rig, in metres.
   *
   * @example manager.freeCamOffset = { x: 1, y: 0, z: 0 };
   */
  get freeCamOffset(): Vec3 {
    return this.state.rig.freeCamOffset;
  }
  set freeCamOffset(value: Vec3) {
    copyOffset(this.state.rig.freeCamOffset, value);
  }
  /**
   * World-space pivot offset applied by the selected rig, in metres.
   *
   * @example manager.viewTargetOffset = { x: 0, y: 1, z: 0 };
   */
  get viewTargetOffset(): Vec3 {
    return this.state.rig.viewTargetOffset;
  }
  set viewTargetOffset(value: Vec3) {
    copyOffset(this.state.rig.viewTargetOffset, value);
  }
  /**
   * Accumulate roll radians locally; manager limits apply when emitting the view.
   *
   * @param value
   * @example manager.addRollInput(0.1);
   */
  addRollInput(value: number): void {
    if (!Number.isFinite(value)) throw new Error('Invalid camera roll');
    this.state.rig.roll += value;
    this.state.enabled = true;
  }
}
/**
 *
 * @param out
 * @param value
 */
function copyOffset(out: Vec3, value: Vec3): void {
  if (!Number.isFinite(value.x + value.y + value.z)) throw new Error('Invalid camera offset');
  out.x = value.x;
  out.y = value.y;
  out.z = value.z;
}
