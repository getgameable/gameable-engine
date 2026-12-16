import { Scene, type Object3D } from 'three/webgpu';
import type { Engine } from '@gameable/core';
import type { PhysicsService } from '@gameable/physics-jolt';
import { lookup } from '../adapter/lookup';

/** Borrow the physics wireframe, preserving an already-enabled page debug view. */
export function collisionScene(engine: Engine): { scene: Scene; restore: () => void } {
  const physics = lookup(engine, 'physics') as PhysicsService | null;
  if (typeof physics?.debugWireframe !== 'function')
    throw new Error('capture: collision view requires physics debugWireframe');
  const parents = new Map<Object3D, Object3D>();
  engine.scene.traverse((object) => {
    if (object.parent !== null) parents.set(object, object.parent);
  });
  const scene = new Scene();
  physics.debugWireframe(scene);
  const borrowed = scene.children.filter((object) => parents.has(object));
  return {
    scene,
    restore: () => {
      physics.debugWireframe(borrowed.length > 0 ? engine.scene : null);
      for (const object of borrowed) parents.get(object)?.add(object);
    },
  };
}
