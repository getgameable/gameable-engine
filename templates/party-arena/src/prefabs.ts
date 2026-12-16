import { Player, prefab } from 'gameable';
export const HERO_CENTRE = 1.15;
export const HeroPrefab = prefab({
  name: 'hero',
  character: 'char.hero',
  health: 100,
  components: [Player],
  body: {
    shape: 'capsule',
    dims: [0.35, 0.8],
    kind: 'character',
    mass: 75,
    layer: { player: true },
    mask: { defaultLayer: true, staticGeometry: true, character: true, trigger: true },
    flags: { lockRotation: true, noSleep: true },
  },
});
