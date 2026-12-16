import type { CameraState } from '../types';

/** Optional view settings copied by components, saves and camera facades. */
export const cameraSettingKeys = [
  'orthoWidth',
  'autoCalculateOrthoPlanes',
  'autoPlaneShift',
  'updateOrthoPlanes',
  'useCameraHeightAsViewTarget',
  'viewTargetPosition',
  'aspectRatio',
  'constrainAspectRatio',
  'aspectRatioAxisConstraint',
  'desiredFOV',
  'offCenterProjectionOffset',
  'overscan',
  'postProcessBlendWeight',
  'postProcessSettings',
  'previousTransform',
  'asymmetricOverscan',
  'overrideAspectRatioAxisConstraint',
] as const;

/** Copy optional settings, clearing omitted settings from the previous view. */
export function copyCameraSettings(
  out: CameraState,
  source: Partial<Pick<CameraState, (typeof cameraSettingKeys)[number]>>,
): void {
  out.orthoWidth = source.orthoWidth;
  out.autoCalculateOrthoPlanes = source.autoCalculateOrthoPlanes;
  out.autoPlaneShift = source.autoPlaneShift;
  out.updateOrthoPlanes = source.updateOrthoPlanes;
  out.useCameraHeightAsViewTarget = source.useCameraHeightAsViewTarget;
  out.viewTargetPosition = source.viewTargetPosition;
  out.aspectRatio = source.aspectRatio;
  out.constrainAspectRatio = source.constrainAspectRatio;
  out.aspectRatioAxisConstraint = source.aspectRatioAxisConstraint;
  out.desiredFOV = source.desiredFOV;
  out.offCenterProjectionOffset = source.offCenterProjectionOffset;
  out.overscan = source.overscan;
  out.postProcessBlendWeight = source.postProcessBlendWeight;
  out.postProcessSettings = source.postProcessSettings;
  out.previousTransform = source.previousTransform;
  out.asymmetricOverscan = source.asymmetricOverscan;
  out.overrideAspectRatioAxisConstraint = source.overrideAspectRatioAxisConstraint;
}
