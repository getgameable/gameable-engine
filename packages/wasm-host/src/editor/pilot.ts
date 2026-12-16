import { Matrix4, Quaternion, Vector3, type Object3D } from 'three/webgpu';
import type { EditorActor, EditorControls, EditorHost, EditorTransform } from './editor';
import type { EditorCameraState, ViewportCamera } from './camera';

/** Pilot edits use the same transform path and change events as a gizmo move. */
export class EditorPilot {
  private previous: EditorCameraState | null = null;
  private actor: EditorActor | null = null;
  private writing = false;
  private readonly offsetInverse = new Matrix4();
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly scale = new Vector3(1, 1, 1);
  private readonly viewScale = new Vector3(1, 1, 1);
  private readonly lastPosition = new Vector3();
  private readonly lastRotation = new Quaternion();
  private readonly p: [number, number, number] = [0, 0, 0];
  private readonly q: [number, number, number, number] = [0, 0, 0, 1];
  private readonly edit: EditorTransform = { position: this.p, rotation: this.q };
  constructor(
    private readonly host: EditorHost,
    private readonly controls: EditorControls,
    private readonly camera: ViewportCamera,
    private readonly write: (id: number, edit: EditorTransform) => void,
    private readonly changed: (id: number | null) => void,
  ) {}
  get id(): number | null {
    return this.actor?.id ?? null;
  }
  start(actor: EditorActor, component?: Object3D): void {
    if (!actor.editable) throw new Error('editor: piloting requires an editable actor');
    this.eject();
    this.previous = this.camera.get();
    this.actor = actor;
    const root = this.matrix.compose(
      this.position.fromArray(actor.position),
      this.rotation.fromArray(actor.rotation),
      this.scale.fromArray(actor.scale),
    );
    if (component) {
      component.updateWorldMatrix(true, false);
      this.offsetInverse.copy(root).invert().multiply(component.matrixWorld).invert();
      component.matrixWorld.decompose(this.position, this.rotation, this.viewScale);
    } else {
      this.offsetInverse.identity();
      this.viewScale.copy(this.scale);
    }
    const target = new Vector3(0, 0, -4).applyQuaternion(this.rotation).add(this.position);
    const lens = typeof actor.props.fov === 'number' ? { fov: actor.props.fov } : {};
    this.camera.set({
      view: 'perspective',
      position: this.position.toArray(),
      rotation: this.rotation.toArray(),
      target: target.toArray(),
      ...lens,
    });
    this.lastPosition.copy(this.host.engine.camera.position);
    this.lastRotation.copy(this.host.engine.camera.quaternion);
    this.controls.gizmo.detach();
    this.changed(actor.id);
  }
  update(): void {
    if (!this.actor) return;
    const c = this.host.engine.camera;
    if (
      c.position.distanceToSquared(this.lastPosition) < 1e-16 &&
      1 - Math.abs(c.quaternion.dot(this.lastRotation)) < 1e-14
    )
      return;
    this.matrix
      .compose(c.position, c.quaternion, this.viewScale)
      .multiply(this.offsetInverse)
      .decompose(this.position, this.rotation, this.scale);
    this.position.toArray(this.p);
    this.rotation.toArray(this.q);
    this.writing = true;
    try {
      this.write(this.actor.id, this.edit);
    } finally {
      this.writing = false;
    }
    this.lastPosition.copy(c.position);
    this.lastRotation.copy(c.quaternion);
  }
  /** Follow inspector/gizmo edits to the locked actor without feeding back a second edit. */
  actorChanged(id: number): void {
    if (this.writing || this.actor?.id !== id) return;
    const root = this.host.engine.graph.get(this.actor.entity);
    if (!root) return;
    root.updateWorldMatrix(true, false);
    this.matrix
      .copy(this.offsetInverse)
      .invert()
      .premultiply(root.matrixWorld)
      .decompose(this.position, this.rotation, this.viewScale);
    this.camera.set({ position: this.position.toArray(), rotation: this.rotation.toArray() });
    this.lastPosition.copy(this.host.engine.camera.position);
    this.lastRotation.copy(this.host.engine.camera.quaternion);
  }
  eject(restore = true): void {
    if (!this.actor) return;
    this.actor = null;
    if (restore && this.previous) this.camera.set(this.previous);
    this.previous = null;
    this.changed(null);
  }
}
