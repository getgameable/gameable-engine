import { CaptureVisibility } from './captureVisibility';
import {
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshNormalMaterial,
  type Material,
  type Mesh,
  type Object3D,
  type Scene,
} from 'three/webgpu';
import type { CaptureOptions } from './types';

/** Apply subtree filters and return an exact restoration, including hidden roots. */
export function filterVisibility(
  scene: Object3D,
  showOnly: Object3D[] | undefined,
  hidden: Object3D[],
): () => void {
  const transaction = new CaptureVisibility();
  transaction.apply(scene, showOnly, hidden);
  return transaction.restore;
}

/** Convert one base-colour material, shared by page and game captures. */
export function baseColorMaterial(material: Material): Material {
  const source = material as MeshBasicMaterial;
  const next = new MeshBasicMaterial({
    map: source.map ?? null,
    side: material.side,
    transparent: material.transparent,
    opacity: material.opacity,
    alphaTest: material.alphaTest,
    vertexColors: material.vertexColors,
    depthWrite: material.depthWrite,
  });
  const color = (source as { color?: typeof next.color }).color;
  if (color) next.color.copy(color);
  return next;
}

/** Swap diagnostic materials, preserving arrays, shared materials and override identity. */
export function viewMaterials(scene: Scene, mode: CaptureOptions['viewMode']): () => void {
  const override = scene.overrideMaterial;
  const saved = new Map<Mesh, Material | Material[]>();
  const created: Material[] = [];
  if (mode === 'unlit' || mode === 'basecolor') {
    const cache = new Map<Material, Material>();
    const basic = (material: Material): Material => {
      let replacement = cache.get(material);
      if (replacement !== undefined) return replacement;
      const next = baseColorMaterial(material);
      replacement = next;
      cache.set(material, replacement);
      created.push(replacement);
      return replacement;
    };
    scene.overrideMaterial = null;
    scene.traverse((object) => {
      const mesh = object as Mesh;
      if (!(mesh as { isMesh?: boolean }).isMesh) return;
      saved.set(mesh, mesh.material);
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(basic) : basic(mesh.material);
    });
  } else {
    let material: Material | undefined;
    if (mode === 'wireframe') material = new MeshBasicMaterial({ wireframe: true });
    if (mode === 'normal') material = new MeshNormalMaterial();
    if (mode === 'depth') material = new MeshDepthMaterial();
    if (material !== undefined) {
      created.push(material);
      scene.overrideMaterial = material;
    }
  }
  return () => {
    scene.overrideMaterial = override;
    for (const [mesh, material] of saved) mesh.material = material;
    for (const material of created) material.dispose();
  };
}
