/** Render-only course scenery; collision remains owned by authority. */
import type { Engine } from '@gameable/core';
import { Group, Mesh, Texture } from 'three/webgpu';
import type { GameplaySettings, SceneSettings } from './settings.js';
import { createKit, foamBox } from './scenery/kit';
import { addPlatforms } from './scenery/platforms';
import { addGates } from './scenery/gates';
import { addWorld } from './scenery/world';
import { disposeScenery } from './scenery/dispose';

/**
 * Install the page's candy course once after boot.
 *
 * @param engine Booted host and rendering services.
 * @param gameplay Validated course collision and mover data.
 * @param scene Validated named scene preset settings.
 * @param localEntity Read the local roster entity, zero before joining.
 * @returns Idempotent cleanup restoring the previous scene.
 *
 * @example
 * console.log(typeof installCourseScene);
 */
export function installCourseScene(
  engine: Engine,
  gameplay: GameplaySettings,
  scene: SceneSettings,
  localEntity?: () => number,
): () => void {
  const FLOORS = gameplay.floors;
  const MOVERS = gameplay.movers;
  const background = engine.scene.background;
  const fog = engine.scene.fog;
  const shadows = engine.renderer.shadowMap.enabled;
  const kit = createKit(scene.palette);
  const scenery = new Group();
  scenery.name = 'gameable:course';
  engine.scene.add(scenery);
  addPlatforms(scenery, kit, FLOORS, scene.arrows);
  addGates(scenery, kit, scene.arches, gameplay.placing.at);
  const world = new Group();
  engine.scene.add(world);
  const slime = addWorld(engine, kit, world, scene.sea);
  const sky = engine.scene.background;
  const floorNames = FLOORS.map((_, i) => `floor-${String(i)}`);
  const hidden = FLOORS.map(() => false);
  const placeholders = new Map<import('three/webgpu').Object3D, boolean>();
  const obstacleNames = MOVERS.map((m) => m.id);
  const movers = MOVERS.map((_, i) => {
    const group = new Group();
    if (MOVERS[i].motion.kind === 'rotate-y') {
      for (let j = 0; j < 16; j += 1) {
        foamBox(group, kit, kit.candy[j % 2 ? 0 : 2], -4.5 + j * 0.6, 0, 0, 0.6, 0.54, 0.64);
      }
      foamBox(group, kit, kit.candy[2], 0, 0, 0, 0.8, 0.9, 0.8);
    } else if (MOVERS[i].collider.shape === 'capsule') {
      const bean = new Mesh(kit.bean, kit.candy[0]);
      bean.castShadow = bean.receiveShadow = true;
      group.add(bean);
    }
    engine.scene.add(group);
    return group;
  });
  // The room's entity is zero until the authority gives this page a player.
  const frameCamera = (): void => {
    if (localEntity?.() === 0) {
      engine.camera.position.set(0, 7, 11);
      engine.camera.lookAt(0, 2, -12);
    }
  };
  frameCamera();
  const reducedMotion =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const off = engine.events.on('engine:frame', ({ dtReal }) => {
    slime.offset.x = (slime.offset.x + (reducedMotion ? 0 : dtReal) * 0.018) % 1;
    slime.offset.y = (slime.offset.y + (reducedMotion ? 0 : dtReal) * 0.009) % 1;
    frameCamera();
    // Floors are static: once a floor's placeholder is hidden, stop searching the scene for it.
    for (let i = 0; i < floorNames.length; i += 1) {
      if (FLOORS[i][4] === 0.05 || hidden[i]) continue;
      const root = engine.scene.getObjectByName(floorNames[i]);
      const placeholder = root?.getObjectByName('aos:placeholder');
      if (!placeholder) continue;
      placeholders.set(placeholder, placeholder.visible);
      placeholder.visible = false;
      hidden[i] = true;
    }
    for (let i = 0; i < movers.length; i += 1) {
      if (movers[i].parent !== engine.scene) continue;
      const root = engine.scene.getObjectByName(obstacleNames[i]);
      if (!root) continue;
      root.add(movers[i]);
      if (!MOVERS[i].carry) {
        const placeholder = root.getObjectByName('aos:placeholder');
        if (placeholder) {
          placeholders.set(placeholder, placeholder.visible);
          placeholder.visible = false;
        }
      }
    }
  });
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    off();
    for (const [object, visible] of placeholders) object.visible = visible;
    placeholders.clear();
    disposeScenery([scenery, world, ...movers], kit);
    if (sky instanceof Texture && sky !== background) sky.dispose();
    engine.scene.background = background;
    engine.scene.fog = fog;
    engine.renderer.shadowMap.enabled = shadows;
  };
}
