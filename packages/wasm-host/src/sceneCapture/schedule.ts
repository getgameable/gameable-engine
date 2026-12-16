import type { Engine } from '@gameable/core';
import { Vector2, type Object3D } from 'three/webgpu';
import { CaptureCamera } from './camera';
import { CaptureParameters } from './parameters';

/** Camera movement, target dimensions and pending work for one capture. */
export class CaptureSchedule {
  readonly parameters = new CaptureParameters();
  readonly lens = new CaptureCamera();
  protected version = -1;
  protected width = 256;
  protected height = 256;
  protected rendered = false;
  protected tile = 0;
  private tiles = 1;
  private sizeChanged = true;
  private readonly size = new Vector2();
  constructor(readonly entity: number) {}
  /** Refresh viewport-dependent dimensions and independent camera pose. */
  prepare(engine: Engine, root: Object3D): void {
    const c = this.parameters.config;
    let width = c.width;
    let height = c.height;
    if (c.useViewportSize) {
      if (c.fullResolution) engine.renderer.getDrawingBufferSize(this.size);
      else engine.renderer.getSize(this.size);
      width = Math.max(1, Math.floor(this.size.x / c.divisorX));
      height = Math.max(1, Math.floor(this.size.y / c.divisorY));
    }
    if (c.kind === 'cube') height = width;
    this.tiles = Math.min(c.tiling.columns, width) * Math.min(c.tiling.rows, height);
    this.sizeChanged = width !== this.width || height !== this.height;
    this.width = width;
    this.height = height;
    this.lens.perspective.coordinateSystem = engine.renderer.coordinateSystem;
    this.lens.orthographic.coordinateSystem = engine.renderer.coordinateSystem;
    this.lens.update(this.parameters, root, width, height);
    if (
      this.parameters.requested ||
      this.sizeChanged ||
      this.version !== this.parameters.version ||
      (c.onMovement && this.lens.moved)
    )
      this.tile = 0;
  }
  /** Each host update calls this at most once after bindings have been resolved. */
  needsRender(readers: number): boolean {
    const p = this.parameters;
    return (
      readers > 0 &&
      p.config.enabled &&
      (!this.rendered ||
        p.requested ||
        (p.config.tiling.enabled && this.tile < this.tiles) ||
        p.config.everyFrame ||
        this.version !== p.version ||
        this.sizeChanged ||
        (p.config.onMovement && this.lens.moved))
    );
  }
}
