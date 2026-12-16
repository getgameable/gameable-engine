import { OrthographicCamera } from 'three/webgpu';
import type { PerspectiveCamera } from 'three/webgpu';
import type { CameraState } from '@gameable/sdk';
import { cameraFrustum, makeFrustum } from '@gameable/sdk';

/**
 * Reconfigure the stable engine camera in place, preserving module/editor references.
 * The orthographic flags and inverse matrix also serve Three raycasting and splats.
 */
export function createCameraProjection(camera: PerspectiveCamera) {
  const ortho = new OrthographicCamera();
  const frustum = makeFrustum();
  const perspectiveUpdate = camera.updateProjectionMatrix.bind(camera);
  let orthographic = false;
  let state: CameraState | null = null;
  const offset = { x: 0, y: 0 };
  const margins = { x: 0, y: 0, z: 0, w: 0 };
  // Copy scalar settings: guest frame records are pooled and rewritten next step.
  const settings: CameraState = {
    mode: 'free',
    projection: 'perspective',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    fovYDeg: 70,
    near: 0.1,
    far: 1000,
    armLength: 0,
    offset: { x: 0, y: 0, z: 0 },
  };
  const update = (): void => {
    if (!state) {
      perspectiveUpdate();
      return;
    }
    cameraFrustum(settings, camera.aspect, 1, frustum);
    camera.near = frustum.near;
    camera.far = frustum.far;
    if (orthographic) {
      ortho.zoom = camera.zoom;
      ortho.coordinateSystem = camera.coordinateSystem;
      ortho.left = (-1 + frustum.centerX) * frustum.halfWidth;
      ortho.right = (1 + frustum.centerX) * frustum.halfWidth;
      ortho.bottom = (-1 + frustum.centerY) * frustum.halfHeight;
      ortho.top = (1 + frustum.centerY) * frustum.halfHeight;
      ortho.near = frustum.near;
      ortho.far = frustum.far;
      ortho.updateProjectionMatrix();
      camera.projectionMatrix.copy(ortho.projectionMatrix);
      camera.projectionMatrixInverse.copy(ortho.projectionMatrixInverse);
    } else {
      camera.fov = (Math.atan(frustum.halfHeight) * 360) / Math.PI;
      const aspect = camera.aspect;
      camera.aspect = frustum.width / frustum.height;
      perspectiveUpdate();
      camera.aspect = aspect;
      const e = camera.projectionMatrix.elements;
      e[0] = camera.zoom / frustum.halfWidth;
      e[5] = camera.zoom / frustum.halfHeight;
      e[8] = frustum.centerX;
      e[9] = frustum.centerY;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
  };
  camera.updateProjectionMatrix = update;
  Object.defineProperty(camera, 'isPerspectiveCamera', {
    get: () => !orthographic,
    configurable: true,
  });
  Object.defineProperty(camera, 'isOrthographicCamera', {
    get: () => orthographic,
    configurable: true,
  });
  Object.defineProperties(camera, {
    left: { get: () => ortho.left, configurable: true },
    right: { get: () => ortho.right, configurable: true },
    top: { get: () => ortho.top, configurable: true },
    bottom: { get: () => ortho.bottom, configurable: true },
  });
  return (source?: CameraState): void => {
    if (!source) {
      state = null;
      orthographic = false;
      camera.userData['constrainedAspectRatio'] = undefined;
      perspectiveUpdate();
      return;
    }
    Object.assign(settings, source);
    settings.orthoWidth = source.orthoWidth;
    settings.aspectRatio = source.aspectRatio;
    settings.constrainAspectRatio = source.constrainAspectRatio;
    settings.aspectRatioAxisConstraint = source.aspectRatioAxisConstraint;
    settings.overscan = source.overscan;
    settings.overrideAspectRatioAxisConstraint = source.overrideAspectRatioAxisConstraint;
    margins.x = source.asymmetricOverscan?.x ?? 0;
    margins.y = source.asymmetricOverscan?.y ?? 0;
    margins.z = source.asymmetricOverscan?.z ?? 0;
    margins.w = source.asymmetricOverscan?.w ?? 0;
    settings.asymmetricOverscan = margins;
    camera.userData['desiredFOV'] = source.desiredFOV ?? source.fovYDeg;
    offset.x = source.offCenterProjectionOffset?.x ?? 0;
    offset.y = source.offCenterProjectionOffset?.y ?? 0;
    settings.offCenterProjectionOffset = offset;
    camera.userData['constrainedAspectRatio'] = source.constrainAspectRatio
      ? source.aspectRatio
      : undefined;
    // Nested values are read only during this call; subsequent resize uses scalar extents.
    cameraFrustum(source, camera.aspect, 1, frustum);
    settings.viewTargetPosition = undefined;
    settings.target = undefined;
    settings.autoCalculateOrthoPlanes = false;
    settings.updateOrthoPlanes = false;
    settings.near = frustum.near;
    settings.far = frustum.far;
    orthographic = source.projection === 'orthographic';
    state = settings;
    update();
  };
}
