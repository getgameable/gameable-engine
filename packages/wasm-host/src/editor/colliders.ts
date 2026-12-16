import { Scene, type Object3D } from 'three/webgpu';
import type { EditorHost } from './editor';

/** Borrow debug geometry while remembering its exact previous attachment. */
export class EditorColliders {
  private previous: Map<Object3D, Object3D> | null = null;
  private enabled = false;
  constructor(private readonly host: EditorHost) {}
  get(): boolean {
    return this.enabled;
  }
  set(on: boolean): void {
    const physics = this.host.physics;
    if (!physics) {
      this.enabled = false;
      return;
    }
    if (this.previous === null) {
      const parents = new Map<Object3D, Object3D>();
      this.host.engine.scene.traverse((object) => {
        if (object.parent) parents.set(object, object.parent);
      });
      const probe = new Scene();
      physics.debugWireframe(probe);
      this.previous = new Map();
      for (const object of probe.children) {
        const parent = parents.get(object);
        if (parent) this.previous.set(object, parent);
      }
    }
    this.enabled = on;
    physics.debugWireframe(on ? this.host.engine.scene : null);
  }
  restore(): void {
    if (this.previous === null) return;
    this.host.physics?.debugWireframe(this.previous.size ? this.host.engine.scene : null);
    for (const [object, parent] of this.previous) parent.add(object);
    this.previous = null;
  }
}
