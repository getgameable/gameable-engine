import { CubeCamera, CubeRenderTarget, FloatType, type PerspectiveCamera } from 'three/webgpu';
import type { Engine } from '@gameable/core';
import type { CaptureCamera } from './camera';
import type { CaptureParameters } from './parameters';

/** Six independent perspective views sharing one cube texture and the existing capture lens pose. */
export class CaptureCube {
  readonly target: CubeRenderTarget;
  readonly camera: CubeCamera;
  readonly faces: PerspectiveCamera[];
  constructor(size: number) {
    this.target = new CubeRenderTarget(size, { type: FloatType, generateMipmaps: false });
    this.camera = new CubeCamera(0.1, 1000, this.target);
    this.faces = this.camera.children as PerspectiveCamera[];
  }
  /** Coordinate setup changes only when the renderer's coordinate system changes. */
  prepare(engine: Engine, lens: CaptureCamera, parameters: CaptureParameters): void {
    const c = parameters.config;
    if (this.camera.coordinateSystem !== engine.renderer.coordinateSystem) {
      this.camera.coordinateSystem = engine.renderer.coordinateSystem;
      this.camera.updateCoordinateSystem();
    }
    this.camera.position.copy(lens.camera.position);
    if (c.captureRotation) this.camera.quaternion.copy(lens.camera.quaternion);
    else this.camera.quaternion.identity();
    this.camera.layers.mask = lens.camera.layers.mask;
    for (let i = 0; i < this.faces.length; i++) {
      const face = this.faces[i];
      face.coordinateSystem = engine.renderer.coordinateSystem;
      face.near = lens.camera.near;
      face.far = lens.camera.far;
      face.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld(true);
  }
}
