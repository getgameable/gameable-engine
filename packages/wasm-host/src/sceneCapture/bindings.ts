import { type Material, type Mesh, type Object3D, type Texture } from 'three/webgpu';

type TexturedMaterial = Material & { map?: Texture | null; envMap?: Texture | null };
interface Replacement {
  mesh: Mesh;
  original: Material | Material[];
  applied: Material | Material[];
  clones: Material[];
}
interface Binding {
  entity: number;
  slot: number;
  capture: number;
  root?: Object3D;
  replacements: Replacement[];
  texture?: Texture;
}

/** Mesh material bindings own their clones and restore exact prior material identities. */
export class CaptureBindings {
  readonly list: Binding[] = [];
  private binding: Binding | undefined;
  private texture: Texture | undefined;
  private readonly visit = (object: Object3D): void => {
    const mesh = object as Mesh;
    const binding = this.binding;
    if (!(mesh as unknown as { isMesh?: boolean }).isMesh || !binding || !this.texture) return;
    const material = mesh.material;
    const source = Array.isArray(material)
      ? material[binding.slot]
      : binding.slot === 0
        ? material
        : undefined;
    if (!source) return;
    const clone = source.clone() as TexturedMaterial;
    if ((this.texture as Texture & { isCubeTexture?: boolean }).isCubeTexture === true)
      clone.envMap = this.texture;
    else clone.map = this.texture;
    clone.needsUpdate = true;
    let applied: Material | Material[] = clone;
    if (Array.isArray(material)) {
      applied = material.slice();
      applied[binding.slot] = clone;
    }
    mesh.material = applied;
    binding.replacements.push({ mesh, original: material, applied, clones: [clone] });
  };

  /** Replace one entity/material-slot reader. */
  set(entity: number, slot: number, capture: number): void {
    for (let i = this.list.length - 1; i >= 0; i--)
      if (this.list[i].entity === entity) this.restore(this.list[i]);
    const index = this.list.findIndex((item) => item.entity === entity && item.slot === slot);
    if (index >= 0) {
      this.restore(this.list[index]);
      this.list.splice(index, 1);
    }
    if (capture > 0) this.list.push({ entity, slot, capture, replacements: [] });
  }
  /** Attach once a mesh is loaded, retrying while its root has no meshes. */
  update(
    resolve: (entity: number) => Object3D | undefined,
    texture: (capture: number) => Texture | undefined,
  ): void {
    for (let i = 0; i < this.list.length; i++) {
      const binding = this.list[i];
      const root = resolve(binding.entity);
      const map = texture(binding.capture);
      // Entity visual replacements retain the root; test descendant identity as well.
      let valid =
        binding.root === root && binding.texture === map && binding.replacements.length > 0;
      for (let k = 0; k < binding.replacements.length && valid; k++) {
        const replacement = binding.replacements[k];
        const current = replacement.mesh.material;
        valid = Array.isArray(current)
          ? current[binding.slot] === replacement.clones[0]
          : current === replacement.clones[0];
        let node: Object3D | null = replacement.mesh;
        while (node && node !== root) node = node.parent;
        valid = valid && node === root;
      }
      if (valid || !root || !map) continue;
      if (binding.replacements.length > 0) {
        for (let k = this.list.length - 1; k >= 0; k--)
          if (this.list[k].entity === binding.entity) this.restore(this.list[k]);
        i = -1;
        continue;
      }
      this.restore(binding);
      binding.root = root;
      binding.texture = map;
      this.binding = binding;
      this.texture = map;
      root.traverse(this.visit);
    }
    this.binding = undefined;
    this.texture = undefined;
  }
  /** Number of actual material readers, rather than declared bindings. */
  readers(capture: number): number {
    let count = 0;
    for (let i = 0; i < this.list.length; i++)
      if (this.list[i].capture === capture) {
        const binding = this.list[i];
        for (let k = 0; k < binding.replacements.length; k++) {
          let visible = true;
          for (let node: Object3D | null = binding.replacements[k].mesh; node; node = node.parent)
            if (!node.visible) {
              visible = false;
              break;
            }
          if (visible) count++;
        }
      }
    return count;
  }
  /** Hide self-readers during their capture to avoid GPU read/write feedback. */
  feedback(capture: number, out: Object3D[]): void {
    out.length = 0;
    for (let i = 0; i < this.list.length; i++) {
      const binding = this.list[i];
      if (binding.capture !== capture) continue;
      for (let k = 0; k < binding.replacements.length; k++) out.push(binding.replacements[k].mesh);
    }
  }
  /** Release material clones without disposing borrowed game materials. */
  private restore(binding: Binding): void {
    for (const item of binding.replacements) {
      if (item.mesh.material === item.applied) item.mesh.material = item.original;
      for (const material of item.clones) material.dispose();
    }
    binding.replacements.length = 0;
    delete binding.root;
    delete binding.texture;
  }
  /** Remove a capture and/or an entity, including material restoration. */
  remove(entity: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const binding = this.list[i];
      if (binding.entity !== entity && binding.capture !== entity) continue;
      for (let k = this.list.length - 1; k >= 0; k--)
        if (this.list[k].entity === binding.entity) this.restore(this.list[k]);
      this.list.splice(i, 1);
    }
  }
  /** Dispose all owned material resources. */
  dispose(): void {
    for (let i = this.list.length - 1; i >= 0; i--) this.restore(this.list[i]);
    this.list.length = 0;
  }
}
