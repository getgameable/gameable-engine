import {
  Color,
  DataTexture,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  NearestMipmapLinearFilter,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  type Scene,
} from 'three/webgpu';
import type { PhysicsService } from 'gameable/physics';

export const STARTER_FLOOR_BODY = 1_000_001;
const SIZE = 40;
const HALF_THICKNESS = 0.25;

/** Install the empty scene's floor and sky, with shared dimensions for the mesh and body. */
export function installStarterFloor(
  worldUrl: string | undefined,
  scene?: Scene,
  physics?: PhysicsService,
): () => void {
  if (worldUrl) return () => {};
  physics?.addBody({
    id: STARTER_FLOOR_BODY,
    shape: 'box',
    dims: [SIZE / 2, HALF_THICKNESS, SIZE / 2],
    position: [0, -HALF_THICKNESS, 0],
    rotation: [0, 0, 0, 1],
    kind: 'static',
    mass: 0,
    layer: 1 << 1, // staticGeometry
    mask: 0xffff,
    friction: 0.8,
    restitution: 0,
  });

  if (!scene) return () => physics?.removeBody(STARTER_FLOOR_BODY);
  const background = scene.background;
  scene.background = new Color(0xbfd4ff);
  const texture = new DataTexture(
    new Uint8Array([
      242, 242, 244, 255, 211, 211, 214, 255, 211, 211, 214, 255, 242, 242, 244, 255,
    ]),
    2,
    2,
  );
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(SIZE / 2, SIZE / 2);
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  const geometry = new PlaneGeometry(SIZE, SIZE);
  const material = new MeshBasicMaterial({ map: texture, toneMapped: false });
  const floor = new Mesh(geometry, material);
  floor.name = 'Starter floor';
  floor.rotateX(-Math.PI / 2);
  scene.add(floor);
  return () => {
    physics?.removeBody(STARTER_FLOOR_BODY);
    scene.remove(floor);
    scene.background = background;
    geometry.dispose();
    material.dispose();
    texture.dispose();
  };
}
