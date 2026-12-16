import {
  Mesh,
  DirectionalLight,
  Texture,
  type Object3D,
  type Material,
  type BufferGeometry,
} from 'three/webgpu';
import type { SceneryKit } from './kit';

/**
 * Release course geometry, materials, textures and shadow maps.
 *
 * @param roots Course objects, including movers reparented under entities.
 * @param kit Shared geometry and materials.
 *
 * @example
 * console.log(typeof disposeScenery);
 */
export function disposeScenery(roots: Object3D[], kit: SceneryKit): void {
  const geometries = new Set<BufferGeometry>([kit.box, kit.sphere, kit.lip, kit.bean]);
  const materials = new Set<Material>([...kit.candy, ...kit.sides, kit.white, kit.ink, kit.yellow]);
  const textures = new Set<{ dispose(): void }>();
  for (const root of roots) {
    root.traverse((object) => {
      if (object instanceof DirectionalLight) object.shadow.dispose();
      if (!(object instanceof Mesh)) return;
      const mesh = object as Mesh;
      geometries.add(mesh.geometry);
      if (Array.isArray(mesh.material)) {
        for (const material of mesh.material) materials.add(material);
      } else materials.add(mesh.material);
    });
    root.removeFromParent();
  }
  for (const material of materials) {
    for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value);
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
  for (const geometry of geometries) geometry.dispose();
}
