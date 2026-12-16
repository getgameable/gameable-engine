/** Hero body, shared dimensions and the placeholder palette. */
import { Player, prefab } from 'gameable';

/**
 * Entity ceiling. Must match `world.maxEntities` in `src/game.ts`, because the
 * per-entity lanes below are sized from it.
 */
export const MAX_ENTITIES = 256;

/** Hero capsule radius, metres. */
export const HERO_RADIUS = 0.35;
/** Half-height of the hero capsule's cylindrical section, metres. */
export const HERO_HALF_HEIGHT = 0.8;
/**
 * Height of the hero capsule's centre above its feet.
 *
 * A Jolt capsule's origin is its centre, so a spawn point on the floor has to
 * be lifted by this much or the hero starts buried.
 */
export const HERO_CENTRE = HERO_RADIUS + HERO_HALF_HEIGHT;

export const HeroPrefab = prefab({
  name: 'hero',
  character: 'char.hero',
  body: {
    shape: 'capsule',
    dims: [HERO_RADIUS, HERO_HALF_HEIGHT],
    kind: 'character',
    mass: 75,
    layer: { player: true },
    mask: {
      defaultLayer: true,
      staticGeometry: true,
      character: true,
      pickup: true,
      trigger: true,
    },
    flags: { reportContacts: true, lockRotation: true, noSleep: true },
  },
  health: 100,
  components: [Player],
});
