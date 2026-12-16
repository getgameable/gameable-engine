import { defineGame } from 'gameable';
import { levels } from './levels';
import { HeroPrefab, MAX_ENTITIES } from './prefabs';
import { PHYSICS_OPTIONS } from './physicsOptions';
import { resetGroundHold } from './systems/holdUntilGround';
import { locomotionSystem, resetFlyMode, resetLocomotion } from './systems/locomotion';
import { madeWorldSystem } from './systems/world';

export { PHYSICS_OPTIONS } from './physicsOptions';

export default defineGame({
  features: { characters: { motion: { responsiveness: 0.9 } } },
  assets: ['char.hero'],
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
    flySpeed: 6,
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
    resetGroundHold();
    resetLocomotion(ctx);
    const start = levels[ctx.levels.current ?? 'main']?.actors.find(
      (actor) => actor.name === 'playerStart' && actor.class === 'PlayerStart',
    );
    resetFlyMode(start?.yaw !== undefined || start?.rotation !== undefined);
  },
  systems: [madeWorldSystem, locomotionSystem],
});
