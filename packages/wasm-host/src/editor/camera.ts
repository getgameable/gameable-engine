import { Euler, Vector3 } from 'three/webgpu';
import type { EditorControls, EditorHost } from './editor';
import { EditorProjection, type EditorView } from './ortho';
import type { XYZ } from '../view/types';

/** A copied editor camera/bookmark, independent of the game's saved camera. */
export interface EditorCameraState {
  position: XYZ;
  rotation: [number, number, number, number];
  target: XYZ;
  up: XYZ;
  fov: number;
  near: number;
  far: number;
  zoom: number;
  view: EditorView;
  width: number;
}
const DIRECTIONS: Record<Exclude<EditorView, 'perspective'>, XYZ> = {
  top: [0, 1, 0],
  bottom: [0, -1, 0],
  front: [0, 0, 1],
  back: [0, 0, -1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
};

/** Page-only camera settings and projection. */
export class ViewportCamera {
  readonly projection: EditorProjection;
  private readonly initial: EditorCameraState;
  private readonly direction = new Vector3();
  private readonly euler = new Euler();
  private perspective: EditorCameraState | null = null;
  private fov: number;
  private near: number;
  private far: number;
  private zoom: number;
  private cut = false;
  private readonly rotate: boolean | undefined;
  /** This renderer always fits the canvas; it does not constrain aspect. */
  readonly constrainAspectRatio = false;

  constructor(
    private readonly host: EditorHost,
    private readonly controls: EditorControls,
    private readonly projectionChanged: (orthographic: boolean) => void = () => undefined,
  ) {
    const camera = host.engine.camera;
    this.rotate = controls.orbit.enableRotate;
    this.fov = camera.fov;
    this.near = camera.near;
    this.far = camera.far;
    this.zoom = camera.zoom;
    this.projection = new EditorProjection(camera);
    this.initial = this.get();
  }

  /** Copy the current editor pose and lens.
   *
   * @example
   * ```ts
   * editor.camera.get();
   * ```
   */
  get(): EditorCameraState {
    const c = this.host.engine.camera;
    return {
      position: c.position.toArray(),
      rotation: c.quaternion.toArray(),
      target: this.controls.orbit.target.toArray(),
      up: c.up.toArray(),
      fov: this.fov,
      near: this.near,
      far: this.far,
      zoom: c.zoom,
      view: this.projection.view,
      width: this.projection.width,
    };
  }

  /** Apply a partial pose or lens.
   *
   * @example
   * ```ts
   * editor.camera.set({ fov: 60 });
   * ```
   */
  set(state: Partial<EditorCameraState>): void {
    const fov = state.fov ?? this.fov;
    const near = state.near ?? this.near;
    const far = state.far ?? this.far;
    const width = state.width ?? this.projection.width;
    const zoom = state.zoom ?? this.host.engine.camera.zoom;
    if (
      ![fov, near, far, width, zoom].every(Number.isFinite) ||
      fov <= 0 ||
      fov >= 180 ||
      near <= 0 ||
      far <= near ||
      width <= 0 ||
      zoom <= 0
    )
      throw new Error('editor: invalid camera lens');
    for (const vector of [state.position, state.rotation, state.target, state.up])
      if (vector && !vector.every(Number.isFinite)) throw new Error('editor: invalid camera pose');
    if (
      state.view !== undefined &&
      state.view !== 'perspective' &&
      !Object.hasOwn(DIRECTIONS, state.view)
    )
      throw new Error('editor: unknown projection');
    const c = this.host.engine.camera;
    if (state.view !== undefined && state.view !== this.projection.view) this.setView(state.view);
    this.fov = state.fov ?? this.fov;
    this.near = state.near ?? this.near;
    this.far = state.far ?? this.far;
    this.zoom = state.zoom ?? c.zoom;
    this.projection.width = state.width ?? this.projection.width;
    c.zoom = this.zoom;
    const distance = Math.max(0.001, c.position.distanceTo(this.controls.orbit.target));
    if (state.position) c.position.fromArray(state.position);
    if (state.up) c.up.fromArray(state.up);
    if (state.target) this.controls.orbit.target.fromArray(state.target);
    if (state.rotation) {
      c.quaternion.fromArray(state.rotation).normalize();
      if (!state.target)
        this.controls.orbit.target
          .copy(c.position)
          .addScaledVector(this.direction.set(0, 0, -1).applyQuaternion(c.quaternion), distance);
    } else if (state.target) c.lookAt(this.controls.orbit.target);
    this.apply();
    this.cut = true;
  }

  /** Restore the pose from entry.
   *
   * @example
   * ```ts
   * editor.camera.reset();
   * ```
   */
  reset(): void {
    this.set(this.initial);
  }

  /** Choose an axis-aligned orthographic view, or restore perspective. */
  setView(view: EditorView): void {
    if (view !== 'perspective' && !Object.hasOwn(DIRECTIONS, view))
      throw new Error('editor: unknown projection');
    if (view === this.projection.view) return;
    const c = this.host.engine.camera;
    if (view === 'perspective') {
      this.projection.view = view;
      const previous = this.perspective;
      this.perspective = null;
      if (previous) this.set(previous);
    } else {
      if (this.projection.view === 'perspective') this.perspective = this.get();
      this.projection.view = view;
      const distance = Math.max(0.001, c.position.distanceTo(this.controls.orbit.target));
      c.position
        .copy(this.controls.orbit.target)
        .addScaledVector(this.direction.fromArray(DIRECTIONS[view]), distance);
      c.up.set(0, 1, 0);
      if (view === 'top') c.up.set(0, 0, -1);
      if (view === 'bottom') c.up.set(0, 0, 1);
      c.lookAt(this.controls.orbit.target);
    }
    this.projectionChanged(view !== 'perspective');
    this.controls.orbit.enableRotate = view === 'perspective' ? this.rotate : false;
    this.apply();
    this.cut = true;
  }

  /** Reapply lenses after the game adapter's camera write. */
  apply(): void {
    const c = this.host.engine.camera;
    c.fov = this.fov;
    c.near = this.near;
    c.far = this.far;
    // OrbitControls owns dolly zoom in orthographic mode.
    if (this.projection.view === 'perspective') c.zoom = this.zoom;
    if (this.projection.view !== 'perspective') {
      const distance = Math.max(0.001, c.position.distanceTo(this.controls.orbit.target));
      c.position
        .copy(this.controls.orbit.target)
        .addScaledVector(this.direction.fromArray(DIRECTIONS[this.projection.view]), distance);
      c.lookAt(this.controls.orbit.target);
    }
    this.projection.apply();
    c.updateMatrixWorld(true);
  }

  /** Mark/query a discontinuous editor jump; update consumes the marker. */
  cameraCut(value?: boolean): boolean {
    if (value !== undefined) this.cut = value;
    return this.cut;
  }
  endFrame(): void {
    this.cut = false;
  }

  /** World forward direction of the editor camera. */
  forward(): XYZ {
    return this.host.engine.camera.getWorldDirection(this.direction).toArray();
  }
  /** Remove selected Euler axes (YXZ order); orbit targeting follows the resulting facing. */
  removeRotation(axes: { roll?: boolean; pitch?: boolean; yaw?: boolean }): void {
    const c = this.host.engine.camera;
    this.euler.setFromQuaternion(c.quaternion, 'YXZ');
    if (axes.roll) this.euler.z = 0;
    if (axes.pitch) this.euler.x = 0;
    if (axes.yaw) this.euler.y = 0;
    c.quaternion.setFromEuler(this.euler);
    this.set({ rotation: c.quaternion.toArray() });
  }
  /** Orthographic world units per CSS pixel, accounting for wheel zoom. */
  unitsPerPixel(): number {
    if (this.projection.view === 'perspective')
      throw new Error('editor: unitsPerPixel requires orthographic projection');
    const pixels = this.host.engine.renderer.domElement.getBoundingClientRect().width;
    return this.projection.width / (this.host.engine.camera.zoom * Math.max(1, pixels));
  }

  restore(): void {
    const c = this.host.engine.camera;
    c.fov = this.initial.fov;
    c.near = this.initial.near;
    c.far = this.initial.far;
    c.zoom = this.initial.zoom;
    c.up.fromArray(this.initial.up);
    this.controls.orbit.enableRotate = this.rotate;
    this.projection.restore();
  }
}
