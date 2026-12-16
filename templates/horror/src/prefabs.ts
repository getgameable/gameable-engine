/**
 * What the things in this game are made of.
 *
 * A prefab is a pure declaration — it resolves nothing and is safe at module
 * scope. `ctx.spawn(Prefab, position)` turns one into an entity, writes the
 * built-in components, and queues the commands the host needs.
 *
 * A prop is a box the size of its own physics shape, so changing `dims`
 * changes what you see as well as what you hit. A prefab with a `character`
 * draws a real rig instead, standing on the same body's feet.
 */
import { Player, prefab } from 'gameable';

/** Player capsule radius, metres. */
export const PLAYER_RADIUS = 0.35;
/** Half-height of the player capsule's cylindrical section, metres. */
export const PLAYER_HALF_HEIGHT = 0.8;
/**
 * Height of the player capsule's centre above its feet.
 *
 * A Jolt capsule's origin is its centre, so a spawn point on the floor has to
 * be lifted by this much or the player starts buried.
 */
export const PLAYER_CENTRE = PLAYER_RADIUS + PLAYER_HALF_HEIGHT;
/** Eye height above the entity origin: 1.7 m above the floor. */
export const EYE_OFFSET = 1.7 - PLAYER_CENTRE;

/**
 * The player: an invisible capsule driven by the host character controller.
 *
 * It has no `asset`, and the first-person camera hides whatever entity it is
 * mounted on, so nothing is drawn where your eyes are.
 */
export const PlayerPrefab = prefab({
  name: 'player',
  body: {
    shape: 'capsule',
    dims: [PLAYER_RADIUS, PLAYER_HALF_HEIGHT],
    kind: 'character',
    mass: 80,
    layer: { player: true },
    mask: { staticGeometry: true, enemy: true, pickup: true },
    flags: { reportContacts: true, lockRotation: true, noSleep: true },
  },
  health: 100,
  components: [Player],
});
