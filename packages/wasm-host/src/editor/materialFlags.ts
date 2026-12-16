import type { Material, Mesh, MeshStandardMaterial, Scene } from 'three/webgpu';

/** Material-map switches use disposable clones; game-owned materials are never mutated. */
export class EditorMaterialFlags {
  normal = true;
  ambientOcclusion = true;
  private undo: (() => void) | null = null;

  apply(scene: Scene): void {
    if (this.normal && this.ambientOcclusion) return;
    const saved = new Map<Mesh, Material | Material[]>();
    const cache = new Map<Material, Material>();
    const replace = (source: Material): Material => {
      const existing = cache.get(source);
      if (existing) return existing;
      const material = source.clone();
      const maps = material as Partial<MeshStandardMaterial>;
      if (!this.normal) {
        if ('normalMap' in maps) maps.normalMap = null;
        if ('bumpMap' in maps) maps.bumpMap = null;
      }
      if (!this.ambientOcclusion && 'aoMap' in maps) maps.aoMap = null;
      cache.set(source, material);
      return material;
    };
    const override = scene.overrideMaterial;
    if (override) scene.overrideMaterial = replace(override);
    scene.traverse((object) => {
      const mesh = object as Mesh;
      if (
        !(mesh as { isMesh?: boolean }).isMesh ||
        (mesh as Mesh & { isGaussianSplat?: boolean }).isGaussianSplat === true ||
        mesh.userData.editorHelper === true
      )
        return;
      saved.set(mesh, mesh.material);
      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map(replace)
        : replace(mesh.material);
    });
    this.undo = () => {
      scene.overrideMaterial = override;
      for (const [mesh, material] of saved) mesh.material = material;
      for (const material of cache.values()) material.dispose();
    };
  }
  restore(): void {
    this.undo?.();
    this.undo = null;
  }
}
