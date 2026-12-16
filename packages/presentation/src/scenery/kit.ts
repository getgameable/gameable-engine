import {
  BoxGeometry,
  CapsuleGeometry,
  Mesh,
  MeshStandardNodeMaterial,
  SphereGeometry,
  SRGBColorSpace,
  CanvasTexture,
  Color,
} from 'three/webgpu';
import type { Object3D } from 'three/webgpu';

/**
 * Shared foam geometries and palette.
 *
 * @param palette Authored sRGB triplets.
 * @returns Shared geometry and material kit.
 *
 * @example
 * console.log(typeof createKit);
 */
export function createKit(palette: readonly number[][]) {
  const colors = palette.map((rgb) => new Color().setRGB(rgb[0], rgb[1], rgb[2], SRGBColorSpace));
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
    candy: Array.from({ length: Math.max(5, candy.length) }, (_, i) => candy[i % candy.length]),
    sides,
    white: new MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.9 }),
    ink: new MeshStandardNodeMaterial({ color: 0x322050 }),
    yellow: new MeshStandardNodeMaterial({ color: 0xffd23f, transparent: true, opacity: 0.32 }),
  };
}
/**
 * Shared rendering resources.
 *
 * @example
 * const kit: SceneryKit = createKit([[1, 0.31, 0.64]]);
 * console.log(kit.box);
 */
export type SceneryKit = ReturnType<typeof createKit>;
/**
 * Place a foam box; scenery outside the course opts out of shadows.
 *
 * @param parent Destination scene group.
 * @param kit Shared geometry and materials.
 * @param material Foam surface material.
 * @param x World X coordinate.
 * @param y World Y coordinate.
 * @param z World Z coordinate.
 * @param w Full width in metres.
 * @param h Full height in metres.
 * @param d Full depth in metres.
 * @param shadow Whether the box casts and receives shadows.
 * @returns The attached foam mesh.
 *
 * @example
 * console.log(typeof foamBox);
 */
export function foamBox(
  parent: Object3D,
  kit: SceneryKit,
  material: MeshStandardNodeMaterial,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  shadow = true,
): Mesh {
  const mesh = new Mesh(kit.box, material);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
  mesh.castShadow = mesh.receiveShadow = shadow;
  parent.add(mesh);
  return mesh;
}
/**
 * Canvas colours are authored in sRGB.
 *
 * @param canvas Canvas containing sRGB colour data.
 * @returns An sRGB canvas texture.
 *
 * @example
 * console.log(typeof canvasTexture);
 */
export function canvasTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
