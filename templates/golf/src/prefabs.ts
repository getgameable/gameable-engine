import { prefab } from 'gameable';

/** Manifest-selected characters, replaceable in assets.json as in the base. */
export const HeroPrefab = prefab({ name: 'golfer', character: 'char.hero' });
export const RivalPrefab = prefab({ name: 'rival', character: 'char.guide' });

/** XR eye-to-floor offset retained from the base host. */
export const HERO_CENTRE = 1.15;
