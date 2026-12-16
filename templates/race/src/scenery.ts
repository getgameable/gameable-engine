/** Render-only candy scenery; the authority owns the course collision boxes. */
import type { Engine } from 'gameable/core';
import type { NetService } from 'gameable/net/client';
import { Group, Mesh, Texture } from 'three/webgpu';
import { FLOORS, MOVERS } from './course';
import { createKit, foamBox } from './scenery/kit';
import { addPlatforms } from './scenery/platforms';
import { addGates } from './scenery/gates';
import { addWorld } from './scenery/world';
import { disposeScenery } from './scenery/dispose';

/** Install the page's candy course once after boot. @example installScenery(engine); */
export function installScenery(engine: Engine): () => void {
  const background = engine.scene.background;
  const fog = engine.scene.fog;
  const shadows = engine.renderer.shadowMap.enabled;
  const kit = createKit();
  const scenery = new Group();
  scenery.name = 'race:scenery';
  engine.scene.add(scenery);
  addPlatforms(scenery, kit);
  addGates(scenery, kit);
  const world = new Group();
  engine.scene.add(world);
  const slime = addWorld(engine, kit, world);
  const sky = engine.scene.background;
  const floorNames = FLOORS.map((_, i) => `floor-${i}`);
  const hidden = FLOORS.map(() => false);
  const obstacleNames = MOVERS.map((_, i) => `obstacle-${i}`);
  const movers = MOVERS.map((_, i) => {
    const group = new Group();
    if (i === 0) {
      for (let j = 0; j < 16; j += 1) {
        foamBox(group, kit, kit.candy[j % 2 ? 0 : 2],
          -4.5 + j * 0.6, 0, 0, 0.6, 0.54, 0.64);
      }
      foamBox(group, kit, kit.candy[2], 0, 0, 0, 0.8, 0.9, 0.8);
    } else if (i >= 3) {
      const bean = new Mesh(kit.bean, kit.candy[0]);
      bean.castShadow = bean.receiveShadow = true;
      group.add(bean);
    }
    engine.scene.add(group);
    return group;
  });
  // The room's entity is zero until the authority gives this page a player.
  const net: NetService | null = engine.modules.has('net') ? engine.get('net') : null;
  const frameCamera = (): void => {
    if (net?.localEntity === 0) {
      engine.camera.position.set(0, 7, 11);
      engine.camera.lookAt(0, 2, -12);
    }
  };
  frameCamera();
  const off = engine.events.on('engine:frame', ({ dtReal }) => {
    slime.offset.x = (slime.offset.x + dtReal * 0.018) % 1;
    slime.offset.y = (slime.offset.y + dtReal * 0.009) % 1;
    frameCamera();
    // Floors are static: once a floor's placeholder is hidden, stop searching the scene for it.
    for (let i = 0; i < floorNames.length; i += 1) {
      if (FLOORS[i][4] === 0.05 || hidden[i]) continue;
      const root = engine.scene.getObjectByName(floorNames[i]);
      const placeholder = root?.getObjectByName('aos:placeholder');
      if (!placeholder) continue;
      placeholder.visible = false;
      hidden[i] = true;
    }
    for (let i = 0; i < movers.length; i += 1) {
      if (movers[i].parent !== engine.scene) continue;
      const root = engine.scene.getObjectByName(obstacleNames[i]);
      if (!root) continue;
      root.add(movers[i]);
      if (i === 0 || i >= 3) {
        const placeholder = root.getObjectByName('aos:placeholder');
        if (placeholder) placeholder.visible = false;
      }
    }
  });
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    off();
    disposeScenery([scenery, world, ...movers], kit);
    if (sky instanceof Texture && sky !== background) sky.dispose();
    engine.scene.background = background;
    engine.scene.fog = fog;
    engine.renderer.shadowMap.enabled = shadows;
  };
}
