/** The page's static course, using the authority's floor prefabs and positions. */
import { LAYER_KEYS, type CollisionLayers } from 'gameable';
import type { PhysicsWorld } from 'gameable/physics';
import { FLOORS } from './course';
import { Floors } from './prefabs';

// Keep host-only colliders outside the guest's body handles, as in third-person.
/** First page-only course body; mover ids follow the floor ids. @example FLOOR_BODY_BASE + 1; */
export const FLOOR_BODY_BASE = 1 << 29;

/** Turn the shared layer names into Jolt bits. @example bits({ defaultLayer: true }); */
export function bits(layers: CollisionLayers): number {
  let value = 0;
  for (let i = 0; i < LAYER_KEYS.length; i += 1)
    if (layers[LAYER_KEYS[i]]) value |= 1 << i;
  return value;
}

/**
 * Install before joining a room. The mover module installs the replicated
 * obstacles; other players remain draw-only on the page.
 * @param world The page's physics world, already loaded during boot.
 */
export function installPredictionColliders(world: PhysicsWorld): void {
  for (let i = 0; i < FLOORS.length; i += 1) {
    const body = Floors[i].body!;
    const p = FLOORS[i];
    world.addBody({
      id: FLOOR_BODY_BASE + i,
      shape: 'box',
      dims: body.dims!,
      position: [p[0], p[1], p[2]],
      rotation: [0, 0, 0, 1],
      kind: 'static',
      mass: body.mass ?? 1,
      layer: bits(body.layer ?? { defaultLayer: true }),
      mask: body.mask === undefined ? 0xffff : bits(body.mask),
      friction: body.friction ?? 0.5,
      restitution: body.restitution ?? 0,
      flags: body.flags,
    });
  }
}
