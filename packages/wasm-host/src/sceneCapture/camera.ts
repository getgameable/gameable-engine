import {
  OrthographicCamera,
  PerspectiveCamera,
  Quaternion,
  Vector3,
  type Object3D,
} from 'three/webgpu';
import { cameraFrustum, makeFrustum, viewInfo } from '@gameable/sdk';
import { SPLAT_LAYER } from '@gameable/core';
import type { CaptureParameters } from './parameters';

/** Independent capture cameras with retained transform comparison scratch. */
export class CaptureCamera {
  readonly perspective = new PerspectiveCamera();
  readonly orthographic = new OrthographicCamera();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly previousPosition = new Vector3(Infinity, Infinity, Infinity);
  private readonly previousRotation = new Quaternion();
  camera: PerspectiveCamera | OrthographicCamera = this.perspective;
  moved = true;
  private readonly view = viewInfo.create();
  private readonly frustum = makeFrustum();
  constructor() {
    this.perspective.layers.enable(SPLAT_LAYER);
    this.orthographic.layers.enable(SPLAT_LAYER);
    this.orthographic.setViewOffset(1, 1, 0, 0, 1, 1);
    this.orthographic.clearViewOffset();
  }
  /** Read the rendered world pose, including parent movement, without touching the game camera. */
  update(parameters: CaptureParameters, root: Object3D, width: number, height: number): void {
    const c = parameters.config;
    root.updateWorldMatrix(true, false);
    if (parameters.explicitPose) {
      this.position.copy(parameters.position);
      this.rotation.copy(parameters.rotation);
    } else {
      root.getWorldPosition(this.position);
      root.getWorldQuaternion(this.rotation);
    }
    this.moved =
      !this.position.equals(this.previousPosition) || !this.rotation.equals(this.previousRotation);
    this.previousPosition.copy(this.position);
    this.previousRotation.copy(this.rotation);
    const view = this.view;
    view.position = this.position;
    view.projection = c.projection;
    view.fovYDeg = c.fovYDeg;
    view.orthoWidth = c.orthoWidth;
    view.overscan = c.overscan;
    view.near = c.overrideNear ? c.near : 0.1;
    view.far = c.far;
    view.autoCalculateOrthoPlanes = c.autoCalculateOrthoPlanes;
    view.autoPlaneShift = c.autoPlaneShift;
    view.updateOrthoPlanes = c.updateOrthoPlanes;
    view.useCameraHeightAsViewTarget = c.useCameraHeightAsViewTarget;
    cameraFrustum(view, width, height, this.frustum);
    const f = this.frustum;
    if (c.projection === 'orthographic') {
      this.orthographic.left = -f.halfWidth;
      this.orthographic.right = f.halfWidth;
      this.orthographic.top = f.halfHeight;
      this.orthographic.bottom = -f.halfHeight;
      this.camera = this.orthographic;
    } else {
      this.perspective.aspect = width / height;
      this.perspective.fov = (Math.atan(f.halfHeight) * 360) / Math.PI;
      this.camera = this.perspective;
    }
    const far = c.maxViewDistance > 0 ? Math.min(f.far, c.maxViewDistance) : f.far;
    this.camera.near = Math.min(f.near, far / 2);
    this.camera.far = far;
    this.camera.position.copy(this.position);
    this.camera.quaternion.copy(this.rotation);
    this.camera.updateProjectionMatrix();
    if (c.useCustomProjection) {
      this.camera.projectionMatrix.fromArray(c.projectionMatrix);
      this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    }
    this.camera.updateMatrixWorld();
  }
}
