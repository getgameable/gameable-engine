import type { Object3D } from 'three/webgpu';

/** Reusable visibility transaction; the page capture wrapper creates a short-lived one. */
export class CaptureVisibility {
  private readonly objects: (Object3D | undefined)[] = [];
  private readonly values: boolean[] = [];
  private showOnly: Object3D[] | undefined;
  private hidden: Object3D[] = [];
  private count = 0;
  private readonly visit = (object: Object3D): void => {
    const drawable = object as Object3D & {
      isMesh?: boolean;
      isGaussianSplat?: boolean;
      isLine?: boolean;
      isPoints?: boolean;
    };
    let allowed = this.showOnly === undefined;
    if (this.showOnly !== undefined)
      for (let node: Object3D | null = object; node !== null && !allowed; node = node.parent)
        allowed = this.showOnly.includes(node);
    if (
      !this.hidden.includes(object) &&
      (allowed ||
        !(
          drawable.isMesh === true ||
          drawable.isGaussianSplat === true ||
          drawable.isLine === true ||
          drawable.isPoints === true
        ))
    )
      return;
    this.objects[this.count] = object;
    this.values[this.count++] = object.visible;
    object.visible = false;
  };
  /** Save and apply subtree filters. An explicit empty allow-list hides all primitives. */
  apply(scene: Object3D, showOnly: Object3D[] | undefined, hidden: Object3D[]): void {
    this.showOnly = showOnly;
    this.hidden = hidden;
    scene.traverse(this.visit);
  }
  /** Restore original visibility, including initially hidden roots. */
  readonly restore = (): void => {
    for (let i = 0; i < this.count; i++) {
      const object = this.objects[i];
      if (object) object.visible = this.values[i];
      this.objects[i] = undefined;
    }
    this.count = 0;
    this.showOnly = undefined;
  };
}
