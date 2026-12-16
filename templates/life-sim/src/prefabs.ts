/** Hero body, shared dimensions and the placeholder palette. */
import { activeRuntime, Player, prefab } from 'gameable';
import cast from './cast.json';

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

/** NPC capsule radius, metres. */
export const NPC_RADIUS = 0.35;
/** Half-height of an NPC capsule's cylindrical section, metres. */
export const NPC_HALF_HEIGHT = 0.7;
/** Chest half extents, metres. */
export const CHEST_HALF: readonly [number, number, number] = [0.42, 0.28, 0.3];
/** Key half extent, metres. */
export const KEY_HALF = 0.12;
export const HeroPrefab = prefab({
  name: 'hero',
  character: cast.hero.character,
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

export function tint(entity: number, colour: readonly [number, number, number]): number {
  activeRuntime().commands.setMaterialParam(entity, 'color', {
    tag: 'color',
    val: { r: colour[0], g: colour[1], b: colour[2], a: 1 },
  });
  return entity;
}

/** Hero teal. */
export const HERO_COLOUR: readonly [number, number, number] = [0.24, 0.62, 0.72];
/** NPC amber. */
export const NPC_COLOUR: readonly [number, number, number] = [0.86, 0.66, 0.24];
/** Chest brown. */
export const CHEST_COLOUR: readonly [number, number, number] = [0.45, 0.3, 0.16];
/** Door slate. */
export const DOOR_COLOUR: readonly [number, number, number] = [0.3, 0.34, 0.42];
/** Key gold. */
export const KEY_COLOUR: readonly [number, number, number] = [0.92, 0.78, 0.2];
