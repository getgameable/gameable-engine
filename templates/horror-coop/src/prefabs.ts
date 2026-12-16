/** FPS host character controller and eye offset, preserved from the base. */
import { Player, prefab } from 'gameable';
export const PLAYER_CENTRE = 1.15;
export const EYE_OFFSET = 0.55;
export const PlayerPrefab = prefab({
  name: 'player',
  body: {
    shape: 'capsule',
    dims: [0.35, 0.8],
    kind: 'character',
    mass: 80,
    layer: { player: true },
    mask: { staticGeometry: true, enemy: true, pickup: true },
    flags: { reportContacts: true, lockRotation: true, noSleep: true },
  },
  health: 100,
  components: [Player],
});
