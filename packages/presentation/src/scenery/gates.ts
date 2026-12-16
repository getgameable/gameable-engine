import { Mesh, MeshBasicNodeMaterial, PlaneGeometry } from 'three/webgpu';
import type { Group } from 'three/webgpu';
import type { SceneSettings } from '../settings.js';
import { canvasTexture, foamBox, type SceneryKit } from './kit';

/**
 *
 * @param parent Destination scene group.
 * @param text Gate label.
 * @param y World Y coordinate.
 * @param z World Z coordinate.
 */
function sign(parent: Group, text: string, y: number, z: number): void {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.fillStyle = '#322050';
  ctx.fillRect(0, 0, 1024, 256);
  ctx.strokeStyle = '#ffd23f';
  ctx.lineWidth = 18;
  ctx.strokeRect(12, 12, 1000, 232);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 160px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 512, 138);
  const mesh = new Mesh(
    new PlaneGeometry(8.4, 2.1),
    new MeshBasicNodeMaterial({ map: canvasTexture(canvas) }),
  );
  // PlaneGeometry faces +Z, toward approaching runners.
  mesh.position.set(0, y, z + 0.66);
  parent.add(mesh);
}

/**
 *
 * @param parent Destination scene group.
 * @param kit Shared geometry and materials.
 * @param z World Z coordinate.
 * @param depth Full checker strip depth.
 * @param y World Y coordinate.
 */
function checker(parent: Group, kit: SceneryKit, z: number, depth: number, y: number): void {
  for (let x = 0; x < 20; x += 1) {
    for (let row = 0; row < 2; row += 1) {
      foamBox(
        parent,
        kit,
        (x + row) % 2 ? kit.white : kit.ink,
        -4.75 + x * 0.5,
        y,
        z + ((row - 0.5) * depth) / 2,
        0.5,
        0.018,
        depth / 2,
        false,
      );
    }
  }
}

/**
 * Striped gates, checked lines and lobby balloons.
 *
 * @param parent Destination scene group.
 * @param kit Shared geometry and materials.
 * @param ARCHES Authored start and finish gate positions.
 * @param FINISH_Z Authority finish plane.
 *
 * @example
 * console.log(typeof addGates);
 */
export function addGates(
  parent: Group,
  kit: SceneryKit,
  ARCHES: SceneSettings['arches'],
  FINISH_Z: number,
): void {
  for (const [label, gate] of Object.entries(ARCHES)) {
    const height = gate.top - 2;
    for (const side of [-1, 1]) {
      for (let band = 0; band < 8; band += 1) {
        foamBox(
          parent,
          kit,
          kit.candy[band % 2 ? 0 : 2],
          side * gate.pillarX,
          2 + ((band + 0.5) * height) / 8,
          gate.z,
          1.2,
          height / 8,
          1.2,
        );
      }
      const crown = new Mesh(kit.sphere, kit.candy[2]);
      crown.position.set(side * gate.pillarX, gate.top, gate.z);
      crown.scale.set(0.7, 0.7, 0.7);
      crown.castShadow = true;
      parent.add(crown);
    }
    for (let band = 0; band < 12; band += 1) {
      const width = gate.pillarX * 2 + 1.2;
      foamBox(
        parent,
        kit,
        kit.candy[band % 2 ? 0 : 2],
        -width / 2 + ((band + 0.5) * width) / 12,
        gate.top - 0.4,
        gate.z,
        width / 12,
        1.2,
        1.2,
      );
    }
    sign(parent, label.toUpperCase(), gate.top - 0.4, gate.z);
  }
  checker(parent, kit, -7.6, 0.6, 2.012);
  checker(parent, kit, FINISH_Z, 0.6, 2.112);
  for (const side of [-1, 1]) {
    foamBox(parent, kit, kit.white, side * 4.3, 4, 3, 0.06, 4, 0.06);
    for (let i = 0; i < 3; i += 1) {
      const balloon = new Mesh(kit.sphere, kit.candy[(i + 1) % 5]);
      balloon.position.set(side * (4.3 + (i - 1) * 0.5), 6 + i * 0.5, 3);
      balloon.scale.set(0.55, 0.7, 0.55);
      balloon.castShadow = true;
      parent.add(balloon);
    }
  }
}
