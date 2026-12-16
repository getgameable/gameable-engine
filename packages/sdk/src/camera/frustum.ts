import type { CameraState } from '../types';

/**
 * Reusable view rectangle, extents and clipping planes.
 *
 * @example const frustum: CameraFrustum = makeFrustum();
 */
export interface CameraFrustum {
  x: number;
  y: number;
  width: number;
  height: number;
  halfWidth: number;
  halfHeight: number;
  near: number;
  far: number;
  fov: number;
  centerX: number;
  centerY: number;
}

/**
 * Compute WebGPU camera extents, CSS rectangle and automatic orthographic clips.
 *
 * @example cameraFrustum(camera.state, 800, 600, frustum);
 */
export function cameraFrustum(
  c: CameraState,
  width: number,
  height: number,
  out: CameraFrustum,
): void {
  const reference = c.aspectRatio && c.aspectRatio > 0 ? c.aspectRatio : width / height;
  out.x = 0;
  out.y = 0;
  out.width = width;
  out.height = height;
  if (c.constrainAspectRatio) {
    if (width / height > reference) {
      out.width = height * reference;
      out.x = (width - out.width) / 2;
    } else {
      out.height = width / reference;
      out.y = (height - out.height) / 2;
    }
  }
  const aspect = out.width / out.height;
  const axis =
    c.overrideAspectRatioAxisConstraint === false ? undefined : c.aspectRatioAxisConstraint;
  let halfHeight = Math.tan((c.fovYDeg * Math.PI) / 360);
  if (axis === 'maintain-x' || (axis === 'major-axis' && aspect > 1))
    halfHeight *= reference / aspect;
  const expansion = 1 + Math.max(0, c.overscan ?? 0);
  out.fov = (Math.atan(halfHeight) * 360) / Math.PI;
  if (c.projection === 'orthographic')
    halfHeight = c.orthoWidth !== undefined ? c.orthoWidth / (2 * aspect) : c.armLength;
  out.halfHeight = halfHeight * expansion;
  out.halfWidth = out.halfHeight * aspect;
  out.near = c.near;
  out.far = c.far;
  if (c.projection === 'orthographic' && (c.autoCalculateOrthoPlanes || c.updateOrthoPlanes)) {
    const t = c.viewTargetPosition ?? c.target;
    const distance = t
      ? Math.hypot(t.x - c.position.x, t.y - c.position.y, t.z - c.position.z)
      : c.useCameraHeightAsViewTarget
        ? Math.abs(c.position.y)
        : 0;
    const span = Math.max(out.halfWidth * 2, distance, 1);
    out.near = -span + (c.autoPlaneShift ?? 0);
    out.far = Math.max(span, distance + span) + (c.autoPlaneShift ?? 0);
  }
  out.centerX = c.offCenterProjectionOffset?.x ?? 0;
  out.centerY = c.offCenterProjectionOffset?.y ?? 0;
  const margins = c.asymmetricOverscan;
  if (margins) {
    const left = Math.max(0, margins.x),
      right = Math.max(0, margins.y);
    const top = Math.max(0, margins.z),
      bottom = Math.max(0, margins.w);
    const xScale = 1 + (left + right) / 2,
      yScale = 1 + (top + bottom) / 2;
    out.halfWidth *= xScale;
    out.halfHeight *= yScale;
    out.centerX = (out.centerX + (right - left) / 2) / xScale;
    out.centerY = (out.centerY + (top - bottom) / 2) / yScale;
  }
}

/**
 * Construct reusable frustum scratch during initialization.
 *
 * @example const frustum = makeFrustum();
 */
export function makeFrustum(): CameraFrustum {
  return {
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    halfWidth: 1,
    halfHeight: 1,
    near: 0.1,
    far: 1000,
    fov: 70,
    centerX: 0,
    centerY: 0,
  };
}
