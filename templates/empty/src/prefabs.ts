import { Player, prefab } from 'gameable';
import { HERO_HALF_HEIGHT, HERO_RADIUS } from './heroDimensions';

export { HERO_CENTRE } from './heroDimensions';

/**
 * Entity ceiling. Must match `world.maxEntities` in `src/game.ts`, because the
 * per-entity lanes below are sized from it.
 */
export const MAX_ENTITIES = 256;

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
