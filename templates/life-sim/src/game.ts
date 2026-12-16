/** A week of small choices. Layout and activity ids live in level.json. */
import { defineGame } from 'gameable';
import './state';
import './calendar';
import './actors/Neighbour';
import './actors/Place';
import cast from './cast.json';
import { levels } from './levels';
import { HeroPrefab, MAX_ENTITIES } from './prefabs';
import { PHYSICS_OPTIONS } from './physicsOptions';
import { lifeSystem, resetLifeSystem } from './systems/life';
import { resetPersistence } from './persistence';
export { PHYSICS_OPTIONS } from './physicsOptions';
export default defineGame({
  features: { characters: { motion: { responsiveness: 0.9 } } },
  assets: ['env.arena', cast.hero.character, ...cast.neighbours.map((who) => who.character)],
  world: { gravity: PHYSICS_OPTIONS.gravity[1], maxEntities: MAX_ENTITIES },
  levels,
  startLevel: 'main',
  player: {
    prefab: HeroPrefab,
    spawn: 'playerStart',
    camera: 'thirdPerson',
    distance: 4.5,
    height: 0.4,
    sensitivity: 0.0024,
  },
  rules: {
    days: 7,
    actionsPerMoment: 2,
    walkSpeed: 4,
    runSpeed: 6.5,
    jumpLockFrames: 10,
    cameraDistance: 4.5,
    cameraHeight: 0.4,
    cameraPitch: -0.22,
    cameraMinPitch: -1.15,
    cameraMaxPitch: 0.6,
  },
  init(ctx) {
    resetLifeSystem(ctx);
    resetPersistence(ctx);
  },
  systems: [lifeSystem],
});
