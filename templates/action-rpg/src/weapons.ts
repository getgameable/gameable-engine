/**
 * A weapon in the hand: hung on the hero's hand joint by the core's `attach`, so it rides
 * the hand through every clip (the idle's grip, the swing). The shapes here are plain
 * stand-ins (a game drops its models in `public/` and loads them instead); the hanging is
 * the point.
 */
import type { Object3D } from 'three/webgpu';
import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  TorusGeometry,
} from 'three/webgpu';

export type WeaponKind = 'sword' | 'spear' | 'bow' | 'shield';

const steel = new MeshStandardMaterial({ color: 0xb9bec8, roughness: 0.35, metalness: 0.9 });
const wood = new MeshStandardMaterial({ color: 0x4a3222, roughness: 0.85 });
const bronze = new MeshStandardMaterial({ color: 0x8a6a2e, roughness: 0.5, metalness: 0.8 });

/**
 * Build a weapon's stand-in, its grip at the origin, its length along +Y (the hand's own up).
 *
 * @param kind Which weapon.
 * @returns The object to hang on the hand.
 */
export function weaponObject(kind: WeaponKind): Object3D {
  const g = new Group();
  g.name = `weapon-${kind}`;
  const add = (mesh: Mesh, x: number, y: number, z: number): void => {
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    g.add(mesh);
  };
  switch (kind) {
    case 'sword':
      add(new Mesh(new CylinderGeometry(0.016, 0.018, 0.2, 8), wood), 0, 0, 0);
      add(new Mesh(new BoxGeometry(0.16, 0.025, 0.03), bronze), 0, 0.1, 0);
      add(new Mesh(new BoxGeometry(0.035, 0.82, 0.006), steel), 0, 0.52, 0);
      break;
    case 'spear':
      add(new Mesh(new CylinderGeometry(0.014, 0.016, 1.9, 8), wood), 0, 0.6, 0);
      add(new Mesh(new BoxGeometry(0.04, 0.26, 0.008), steel), 0, 1.65, 0);
      break;
    case 'bow':
      add(new Mesh(new TorusGeometry(0.62, 0.014, 6, 24, Math.PI), wood), 0, 0, 0.2);
      add(new Mesh(new BoxGeometry(0.004, 1.2, 0.004), steel), 0, 0, 0.2);
      break;
    case 'shield':
      add(new Mesh(new CylinderGeometry(0.016, 0.018, 0.2, 8), wood), 0, 0, 0);
      add(new Mesh(new BoxGeometry(0.035, 0.7, 0.006), steel), 0, 0.46, 0);
      add(new Mesh(new CylinderGeometry(0.3, 0.3, 0.02, 20), bronze), -0.25, 0.1, 0);
      break;
  }
  return g;
}

/**
 * The joint a weapon hangs on, and its offset there: the grip in the fist.
 */
export const WEAPON_JOINT = 'RightHand';
export const WEAPON_OFFSET = {
  position: [0, 0.04, 0.02] as const,
  rotation: [0, 0, 0, 1] as const,
};
