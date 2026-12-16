import {
  MeshBasicNodeMaterial,
  type Color,
  type Texture,
  type MeshBasicMaterial,
  type Material,
  type Mesh,
  type Object3D,
  type Scene,
} from 'three/webgpu';
import { normalWorld, positionView, vec3 } from 'three/tsl';
import { baseColorMaterial } from '../view/captureState';

interface CachedMaterial {
  source: Material;
  material: Material;
  stamp: number;
}

/** Reusable capture material transaction with structural material caches. */
export class CaptureMaterials {
  private readonly depth = new MeshBasicNodeMaterial();
  private readonly normal = new MeshBasicNodeMaterial();
  private readonly base = new Map<Material, CachedMaterial>();
  private readonly owned: CachedMaterial[] = [];
  private stamp = 0;
  private arrays = new WeakMap<Material[], Material[]>();
  private readonly meshes: (Mesh | undefined)[] = [];
  private readonly originals: (Material | Material[] | undefined)[] = [];
  private count = 0;
  private override: Material | null = null;
  private scene: Scene | undefined;
  private readonly basic = (source: Material): Material => {
    let cached = this.base.get(source);
    if (!cached) {
      const replacement = baseColorMaterial(source);
      replacement.toneMapped = false;
      (replacement as MeshBasicMaterial).fog = false;
      cached = { source, material: replacement, stamp: this.stamp };
      this.base.set(source, cached);
      this.owned.push(cached);
    }
    cached.stamp = this.stamp;
    const replacement = cached.material;
    // Colours and opacity may change without a material identity change.
    const from = source as Material & { color?: Color; map?: Texture | null };
    const to = replacement as Material & { color?: Color; map?: Texture | null };
    if (from.color && to.color) to.color.copy(from.color);
    if (to.map !== from.map) {
      to.map = from.map ?? null;
      replacement.needsUpdate = true;
    }
    replacement.opacity = source.opacity;
    replacement.transparent = source.transparent;
    return replacement;
  };
  private readonly visit = (object: Object3D): void => {
    const mesh = object as Mesh;
    if (!(mesh as unknown as { isMesh?: boolean }).isMesh) return;
    const original = mesh.material;
    let replacement: Material | Material[];
    if (Array.isArray(original)) {
      let array = this.arrays.get(original);
      if (!array) {
        array = original.map(this.basic);
        this.arrays.set(original, array);
      } else for (let i = 0; i < original.length; i++) array[i] = this.basic(original[i]);
      replacement = array;
    } else replacement = this.basic(original);
    this.meshes[this.count] = mesh;
    this.originals[this.count++] = original;
    mesh.material = replacement;
  };
  constructor() {
    this.depth.colorNode = vec3(positionView.z.negate());
    this.normal.colorNode = normalWorld.mul(0.5).add(0.5);
    this.depth.fog = false;
    this.normal.fog = false;
    this.depth.toneMapped = false;
    this.normal.toneMapped = false;
  }
  /** Diagnostic outputs override meshes; base colour uses the page conversion with cached materials. */
  apply(scene: Scene, source: string, unlit: boolean): void {
    this.stamp++;
    this.scene = scene;
    this.override = scene.overrideMaterial;
    if (source === 'normal') scene.overrideMaterial = this.normal;
    else if (source === 'depth') scene.overrideMaterial = this.depth;
    else if (source === 'baseColor' || unlit) {
      scene.overrideMaterial = null;
      scene.traverse(this.visit);
    }
  }
  /** Restore shared scene state before another view draws. */
  restore(): void {
    if (this.scene) this.scene.overrideMaterial = this.override;
    for (let i = 0; i < this.count; i++) {
      const mesh = this.meshes[i];
      const original = this.originals[i];
      if (mesh && original) mesh.material = original;
      this.meshes[i] = undefined;
      this.originals[i] = undefined;
    }
    for (let i = this.owned.length - 1; i >= 0; i--) {
      const cached = this.owned[i];
      if (cached.stamp === this.stamp) continue;
      cached.material.dispose();
      this.base.delete(cached.source);
      this.owned.splice(i, 1);
    }
    this.count = 0;
  }
  /** Dispose only resources owned by this capture. */
  dispose(): void {
    this.depth.dispose();
    this.normal.dispose();
    for (const cached of this.owned) cached.material.dispose();
    this.owned.length = 0;
    this.base.clear();
    this.arrays = new WeakMap();
  }
}
