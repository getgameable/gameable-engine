import type { CameraState } from '../types';
import type { makeManagerState } from './state';

/**
 * Saved manager defaults. Optional wire fields belong to the camera module.
 *
 * @example const projection = makeProjectionDefaults();
 */
export function makeProjectionDefaults() {
  return {
    enabled: false,
    modeConfigured: false,
    orthographic: false,
    defaultOrthoWidth: 20,
    lockedOrthoWidth: 0,
    defaultAspectRatio: 16 / 9,
    defaultConstrainAspectRatio: false,
    autoCalculateOrthoPlanes: false,
    autoPlaneShift: 0,
    updateOrthoPlanes: false,
    useCameraHeightAsViewTarget: false,
  };
}
/**
 * Projection defaults layered on component-owned settings when explicitly configured.
 *
 * @example manager.setOrthoWidth(20);
 */
export abstract class CameraProjectionControls {
  abstract get state(): ReturnType<typeof makeManagerState>;
  /** Default orthographic horizontal span, metres. */
  get defaultOrthoWidth(): number {
    return this.state.projection.defaultOrthoWidth;
  }
  set defaultOrthoWidth(value: number) {
    positive(value);
    this.state.projection.defaultOrthoWidth = value;
    this.state.projection.enabled = true;
  }
  /** Default width/height reference aspect. */
  get defaultAspectRatio(): number {
    return this.state.projection.defaultAspectRatio;
  }
  set defaultAspectRatio(value: number) {
    positive(value);
    this.state.projection.defaultAspectRatio = value;
    this.state.projection.enabled = true;
  }
  /** Constrain the rendered viewport to the reference aspect. */
  get defaultConstrainAspectRatio(): boolean {
    return this.state.projection.defaultConstrainAspectRatio;
  }
  set defaultConstrainAspectRatio(value: boolean) {
    this.state.projection.defaultConstrainAspectRatio = value;
    this.state.projection.enabled = true;
  }
  /** Whether the manager explicitly selects orthographic projection. */
  get isOrthographic(): boolean {
    return this.state.projection.modeConfigured
      ? this.state.projection.orthographic
      : this.state.incoming.projection === 'orthographic';
  }
  set isOrthographic(value: boolean) {
    this.state.projection.orthographic = value;
    this.state.projection.modeConfigured = true;
    this.state.projection.enabled = true;
  }
  /** Automatic orthographic clip-plane policy. */
  get autoCalculateOrthoPlanes(): boolean {
    return this.state.projection.autoCalculateOrthoPlanes;
  }
  set autoCalculateOrthoPlanes(value: boolean) {
    this.state.projection.autoCalculateOrthoPlanes = value;
    this.state.projection.enabled = true;
  }
  /** Automatic plane translation, metres. */
  get autoPlaneShift(): number {
    return this.state.projection.autoPlaneShift;
  }
  set autoPlaneShift(value: number) {
    if (!Number.isFinite(value)) throw new Error('Invalid camera plane shift');
    this.state.projection.autoPlaneShift = value;
    this.state.projection.enabled = true;
  }
  /** Refresh orthographic clipping against the target. */
  get updateOrthoPlanes(): boolean {
    return this.state.projection.updateOrthoPlanes;
  }
  set updateOrthoPlanes(value: boolean) {
    this.state.projection.updateOrthoPlanes = value;
    this.state.projection.enabled = true;
  }
  /** Use camera height in the automatic clipping policy. */
  get useCameraHeightAsViewTarget(): boolean {
    return this.state.projection.useCameraHeightAsViewTarget;
  }
  set useCameraHeightAsViewTarget(value: boolean) {
    this.state.projection.useCameraHeightAsViewTarget = value;
    this.state.projection.enabled = true;
  }
  /**
   * Read the locked or default orthographic horizontal span.
   *
   * @example const width = manager.getOrthoWidth();
   */
  getOrthoWidth(): number {
    return this.state.projection.lockedOrthoWidth || this.defaultOrthoWidth;
  }
  /**
   * Lock orthographic horizontal span without changing projection mode.
   *
   * @param value
   * @example manager.setOrthoWidth(20);
   */
  setOrthoWidth(value: number): void {
    positive(value);
    this.state.projection.lockedOrthoWidth = value;
    this.state.projection.enabled = true;
  }
  /**
   * Release the span override.
   *
   * @example manager.unlockOrthoWidth();
   */
  unlockOrthoWidth(): void {
    this.state.projection.lockedOrthoWidth = 0;
  }
}
/**
 * Apply configured defaults through the shared camera settings contract.
 *
 * @param camera
 * @param defaults
 * @example applyProjectionDefaults(camera, defaults);
 */
export function applyProjectionDefaults(
  camera: CameraState,
  defaults: ReturnType<typeof makeProjectionDefaults>,
): void {
  if (!defaults.enabled) return;
  if (defaults.modeConfigured)
    camera.projection = defaults.orthographic ? 'orthographic' : 'perspective';
  camera.orthoWidth = Math.fround(defaults.lockedOrthoWidth || defaults.defaultOrthoWidth);
  camera.aspectRatio = Math.fround(defaults.defaultAspectRatio);
  camera.constrainAspectRatio = defaults.defaultConstrainAspectRatio;
  camera.autoCalculateOrthoPlanes = defaults.autoCalculateOrthoPlanes;
  camera.autoPlaneShift = Math.fround(defaults.autoPlaneShift);
  camera.updateOrthoPlanes = defaults.updateOrthoPlanes;
  camera.useCameraHeightAsViewTarget = defaults.useCameraHeightAsViewTarget;
}
/**
 *
 * @param value
 */
function positive(value: number): void {
  if (!Number.isFinite(value) || value <= 0) throw new Error('Invalid camera projection default');
}
