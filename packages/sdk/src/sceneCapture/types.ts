import type { Quat, Vec3 } from '../types';
import type { SceneCaptureShowFlags } from './showFlags';

/** Capture colour or diagnostic output. Depth is linear eye distance, normals are world space.
 *
 * @example const source: SceneCaptureSource = 'depth';
 */
export type SceneCaptureSource = 'finalColor' | 'sceneColor' | 'depth' | 'normal' | 'baseColor';

/** Scene and legacy alias all; showOnly aliases showOnlyList.
 *
 * @example const mode: CapturePrimitiveRenderMode = 'showOnlyList';
 */
export type CapturePrimitiveRenderMode =
  'all' | 'showOnlyList' | 'hiddenList' | 'scene' | 'legacy' | 'showOnly';

/** Supported capture-local grading; omitted fields are neutral. Depth of field is not supported.
 *
 * @example const look: SceneCapturePostProcess = { exposure: 1.2, vignette: 0.2 };
 */
export interface SceneCapturePostProcess {
  exposure?: number;
  contrast?: number;
  saturation?: number;
  tint?: Vec3;
  vignette?: number;
}

/** Independent capture lens, scheduling and target settings. Pose comes from its owning entity.
 *
 * @example const options: SceneCaptureOptions = { everyFrame: false, target: { width: 256, height: 256 } };
 */
export interface SceneCaptureOptions {
  /** Cube targets use square width/height and six perspective faces. */
  kind?: '2d' | 'cube';
  /** Rotate cube faces with the owner; false keeps world-aligned faces. */
  captureRotation?: boolean;
  showFlags?: SceneCaptureShowFlags;
  enabled?: boolean;
  compositeMode?: 'overwrite' | 'additive' | 'composite';
  overlayColor?: { r: number; g: number; b: number; a: number };
  postProcessSettings?: SceneCapturePostProcess;
  postProcessBlendWeight?: number;
  inheritPostProcess?: boolean;
  source?: SceneCaptureSource;
  captureSource?: SceneCaptureSource;
  primitiveRenderMode?: CapturePrimitiveRenderMode;
  everyFrame?: boolean;
  captureEveryFrame?: boolean;
  onMovement?: boolean;
  captureOnMovement?: boolean;
  projection?: 'perspective' | 'orthographic';
  fovYDeg?: number;
  orthoWidth?: number;
  /** Use the shared camera frustum's automatic orthographic clips. */
  autoCalculateOrthoPlanes?: boolean;
  /** Translate automatic clips in metres. */
  autoPlaneShift?: number;
  /** Refresh automatic clips from the current capture pose. */
  updateOrthoPlanes?: boolean;
  /** Use capture eye height when no view target exists. */
  useCameraHeightAsViewTarget?: boolean;
  near?: number;
  overrideNear?: boolean;
  far?: number;
  maxViewDistance?: number;
  lodDistanceFactor?: number;
  target?: { width: number; height: number };
  priority?: number;
  lightingLayers?: number;
  viewOwner?: number;
  unlit?: boolean;
  useViewportSize?: boolean;
  fullResolution?: boolean;
  resolutionDivisor?: { x: number; y: number };
  overscan?: number;
  backgroundColor?: { r: number; g: number; b: number; a: number };
  useCustomProjection?: boolean;
  projectionMatrix?: readonly number[];
  tiling?: { enabled: boolean; columns: number; rows: number };
  clipPlane?: { enabled: boolean; point: Vec3; normal: Vec3 };
}

/** Saved capture settings and entity lists; changing settings uses configure, changing lists uses list methods.
 *
 * @example const config: SceneCaptureConfig = sceneCapture.get(camera.entity);
 */
export interface SceneCaptureConfig {
  kind: '2d' | 'cube';
  captureRotation: boolean;
  showFlags: SceneCaptureShowFlags;
  enabled: boolean;
  compositeMode: 'overwrite' | 'additive' | 'composite';
  overlayColor: { r: number; g: number; b: number; a: number };
  postProcessSettings: SceneCapturePostProcess;
  postProcessBlendWeight: number;
  inheritPostProcess: boolean;
  blendables: { id: number; weight: number; settings: SceneCapturePostProcess }[];
  source: SceneCaptureSource;
  primitiveRenderMode: CapturePrimitiveRenderMode;
  everyFrame: boolean;
  onMovement: boolean;
  projection: 'perspective' | 'orthographic';
  fovYDeg: number;
  orthoWidth: number;
  autoCalculateOrthoPlanes: boolean;
  autoPlaneShift: number;
  updateOrthoPlanes: boolean;
  useCameraHeightAsViewTarget: boolean;
  near: number;
  overrideNear: boolean;
  far: number;
  maxViewDistance: number;
  lodDistanceFactor: number;
  width: number;
  height: number;
  priority: number;
  lightingLayers: number;
  viewOwner: number;
  unlit: boolean;
  useViewportSize: boolean;
  fullResolution: boolean;
  divisorX: number;
  divisorY: number;
  overscan: number;
  backgroundColor: { r: number; g: number; b: number; a: number };
  useCustomProjection: boolean;
  projectionMatrix: number[];
  tiling: { enabled: boolean; columns: number; rows: number };
  clipPlane: { enabled: boolean; point: Vec3; normal: Vec3 };
  hiddenActors: number[];
  hiddenComponents: number[];
  showOnlyActors: number[];
  showOnlyComponents: number[];
}

/** Explicit capture pose. Entity movement remains the default until setCamera is called again.
 *
 * @example const pose: SceneCaptureCamera = { position: { x: 0, y: 3, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } };
 */
export interface SceneCaptureCamera {
  position: Vec3;
  rotation: Quat;
}
