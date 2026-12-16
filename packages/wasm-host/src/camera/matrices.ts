import type { PerspectiveCamera } from 'three/webgpu';

/**
 * Copy the actual rendered camera matrices. These include host collision/interpolation.
 * Page tooling owns the arrays; guest helpers reconstruct from their CameraState.
 */
export function cameraMatrices(camera: PerspectiveCamera) {
  camera.updateMatrixWorld(true);
  return {
    view: camera.matrixWorldInverse.toArray(),
    inverseView: camera.matrixWorld.toArray(),
    projection: camera.projectionMatrix.toArray(),
    inverseProjection: camera.projectionMatrixInverse.toArray(),
    viewProjection: camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).toArray(),
  };
}
