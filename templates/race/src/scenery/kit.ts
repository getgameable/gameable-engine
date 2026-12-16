import {
  BoxGeometry, CapsuleGeometry, Mesh, MeshStandardNodeMaterial, SphereGeometry,
  SRGBColorSpace, CanvasTexture,
} from 'three/webgpu';
import type { Object3D } from 'three/webgpu';

/** Shared foam geometries and palette. @example const kit = createKit(); */
export function createKit() {
  const colors = [0xff4fa3, 0x7c5cff, 0xffd23f, 0x2ee6c8, 0x4fc3ff];
  const candy = colors.map((color) => new MeshStandardNodeMaterial({ color, roughness: 0.85 }));
  const sides = candy.map((material) => {
    const side = material.clone();
    side.color.multiplyScalar(0.65);
    return side;
  });
  return {
    box: new BoxGeometry(1, 1, 1),
    sphere: new SphereGeometry(1, 16, 12),
    lip: new CapsuleGeometry(0.12, 1, 4, 8),
    bean: new CapsuleGeometry(0.7, 1.6, 6, 12),
    candy, sides,
    white: new MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.9 }),
    ink: new MeshStandardNodeMaterial({ color: 0x322050 }),
    yellow: new MeshStandardNodeMaterial({ color: 0xffd23f, transparent: true, opacity: 0.32 }),
  };
}
/** Shared rendering resources. @example const kit: SceneryKit = createKit(); */
export type SceneryKit = ReturnType<typeof createKit>;
/** Place a foam box; scenery outside the course opts out of shadows. @example foamBox(group, kit, kit.white, 0, 2, 0, 1, 1, 1); */
export function foamBox(
  parent: Object3D, kit: SceneryKit, material: MeshStandardNodeMaterial,
  x: number, y: number, z: number, w: number, h: number, d: number, shadow = true,
): Mesh {
  const mesh = new Mesh(kit.box, material);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
  mesh.castShadow = mesh.receiveShadow = shadow;
  parent.add(mesh);
  return mesh;
}
/** Canvas colours are authored in sRGB. @example const texture = canvasTexture(canvas); */
export function canvasTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
