import { BufferGeometry, Float32BufferAttribute, Mesh } from 'three/webgpu';
import type { Group } from 'three/webgpu';
import type { GameplaySettings, SceneSettings } from '../settings.js';
import { arrowPositions, slabSpecs } from '../courseVisualModel.js';
import { foamBox, type SceneryKit } from './kit';

/**
 * Draw exact slabs, foam rails and inset direction decals.
 *
 * @param parent Destination scene group.
 * @param kit Shared geometry and materials.
 * @param FLOORS Authored collision boxes.
 * @param ARROW Inset arrow footprint.
 *
 * @example
 * console.log(typeof addPlatforms);
 */
export function addPlatforms(
  parent: Group,
  kit: SceneryKit,
  FLOORS: GameplaySettings['floors'],
  ARROW: SceneSettings['arrows'],
): void {
  const triangle = new BufferGeometry();
  triangle.setAttribute(
    'position',
    new Float32BufferAttribute(
      [
        -ARROW.halfWidth,
        0,
        ARROW.halfLength,
        ARROW.halfWidth,
        0,
        ARROW.halfLength,
        0,
        0,
        -ARROW.halfLength,
      ],
      3,
    ),
  );
  triangle.computeVertexNormals();
  const arrowCentres = new Set<number>();
  for (const slab of slabSpecs(FLOORS)) {
    const [x, y, z, hw, hh, hd] = slab.box;
    const color = slab.index % kit.candy.length;
    // BoxGeometry material order: +X, -X, +Y, -Y, +Z, -Z.
    const side = kit.sides[color];
    // Offset only the top shading to resolve coincident sweeper faces.
    const top = kit.candy[color].clone();
    top.polygonOffset = true;
    top.polygonOffsetFactor = -(slab.index + 1);
    top.polygonOffsetUnits = -(slab.index + 1);
    const mesh = new Mesh(kit.box, [side, side, top, side, side, side]);
    mesh.position.set(x, y, z);
    mesh.scale.set(hw * 2, hh * 2, hd * 2);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    for (const edge of [-1, 1]) {
      const lip = new Mesh(kit.lip, slab.index % 2 ? kit.candy[2] : kit.white);
      lip.rotation.x = Math.PI / 2;
      lip.scale.y = (hd * 2 - 0.24) / 1.24;
      lip.position.set(x + edge * (hw - 0.14), y + hh, z);
      lip.castShadow = lip.receiveShadow = true;
      parent.add(lip);
    }
    for (const arrowZ of arrowPositions(slab, ARROW)) {
      if (arrowCentres.has(arrowZ)) continue;
      arrowCentres.add(arrowZ);
      const arrow = new Mesh(triangle, kit.yellow);
      arrow.position.set(x, y + hh + 0.012, arrowZ);
      parent.add(arrow);
    }
  }
  for (let i = 0; i < FLOORS.length; i += 1) {
    const [x, y, z, hw, hh, hd] = FLOORS[i];
    if (hh !== 1) continue;
    foamBox(parent, kit, kit.candy[i % kit.candy.length], x, y, z, hw * 2, hh * 2, hd * 2);
    foamBox(parent, kit, kit.white, x, y + hh, z, hw * 2 + 0.06, 0.12, hd * 2 + 0.06);
  }
}
