import { Box3, Vector3, type Mesh, type Object3D } from 'three/webgpu';
import type { Bounds } from './types';

/** Visit renderables without descending into placeholders or debug helpers. */
export function renderables(root: Object3D, visit: (object: Object3D) => void): void {
  if (root.name === 'aos:placeholder' || root.type.endsWith('Helper') || root.userData.debug === true)
    return;
  const object = root as Object3D & { isMesh?: boolean; isGaussianSplat?: boolean };
  if (object.isMesh === true || object.isGaussianSplat === true) visit(object);
  for (const child of root.children) renderables(child, visit);
}

/** World bounds of actual drawable children, including posed skinned meshes. */
export function boundsOf(root: Object3D): Bounds | null {
  root.updateWorldMatrix(true, true);
  const box = new Box3();
  renderables(root, (object) => {
    const mesh = object as Mesh & { boundingBox?: Box3 | null; computeBoundingBox?: () => void };
    if (mesh.boundingBox === null) mesh.computeBoundingBox?.();
    let local = mesh.boundingBox;
    const geometry = mesh.geometry as Mesh['geometry'] | undefined;
    if (local === undefined && geometry !== undefined) {
      if (geometry.boundingBox === null) geometry.computeBoundingBox();
      local = geometry.boundingBox;
    }
    if (local != null) box.union(local.clone().applyMatrix4(object.matrixWorld));
  });
  if (box.isEmpty()) return null;
  return {
    min: box.min.toArray(),
    max: box.max.toArray(),
    center: box.getCenter(new Vector3()).toArray(),
    size: box.getSize(new Vector3()).toArray(),
  };
}
