import { OrthographicCamera, type PerspectiveCamera } from 'three/webgpu';

/** Editor projection axes (Y up, front looking down -Z). */
export type EditorView = 'perspective' | 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right';

type ProjectionFields = {
  isPerspectiveCamera: boolean;
  isOrthographicCamera: boolean;
  left: number;
  right: number;
  top: number;
  bottom: number;
};

/** Adapt the existing camera identity so controls, picking and renderer share one projection. */
export class EditorProjection {
  private readonly orthographic = new OrthographicCamera();
  private readonly saved = new Map<string, PropertyDescriptor | undefined>();
  private readonly fields: ProjectionFields;
  private readonly update: PerspectiveCamera['updateProjectionMatrix'];
  view: EditorView = 'perspective';
  width = 20;

  constructor(private readonly camera: PerspectiveCamera) {
    this.update = camera.updateProjectionMatrix.bind(camera);
    this.fields = camera as unknown as ProjectionFields;
    for (const key of [
      'isPerspectiveCamera',
      'isOrthographicCamera',
      'left',
      'right',
      'top',
      'bottom',
      'updateProjectionMatrix',
    ])
      this.saved.set(key, Object.getOwnPropertyDescriptor(camera, key));
    for (const key of [
      'isPerspectiveCamera',
      'isOrthographicCamera',
      'left',
      'right',
      'top',
      'bottom',
    ])
      Object.defineProperty(camera, key, { value: 0, writable: true, configurable: true });
    this.fields.isPerspectiveCamera = true;
    this.fields.isOrthographicCamera = false;
    camera.updateProjectionMatrix = () => {
      this.apply();
    };
  }

  apply(): void {
    const camera = this.camera;
    const ortho = this.view !== 'perspective';
    this.fields.isPerspectiveCamera = !ortho;
    this.fields.isOrthographicCamera = ortho;
    if (!ortho) {
      this.update();
      return;
    }
    const o = this.orthographic;
    o.left = -this.width / 2;
    o.right = this.width / 2;
    o.top = this.width / (2 * camera.aspect);
    o.bottom = -o.top;
    o.near = camera.near;
    o.far = camera.far;
    o.zoom = camera.zoom;
    o.coordinateSystem = camera.coordinateSystem;
    o.updateProjectionMatrix();
    this.fields.left = o.left;
    this.fields.right = o.right;
    this.fields.top = o.top;
    this.fields.bottom = o.bottom;
    camera.projectionMatrix.copy(o.projectionMatrix);
    camera.projectionMatrixInverse.copy(o.projectionMatrixInverse);
  }

  restore(): void {
    for (const [key, descriptor] of this.saved) {
      if (descriptor) Object.defineProperty(this.camera, key, descriptor);
      else Reflect.deleteProperty(this.camera, key);
    }
    this.update();
  }
}
