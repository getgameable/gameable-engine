/** Workshop rules. Content lives in content.ts; positions live in level.json. */
import { actors, AIController, defineGame, createThirdPersonController } from 'gameable';
import './actors/Workshop';
import './actors/BuildPad';
import { rivalSchedule } from './content';
import { levels } from './levels';
import { HeroPrefab, MAX_ENTITIES } from './prefabs';
import { PHYSICS_OPTIONS } from './physicsOptions';
import { workshopSystem } from './simulation';
import { resetHud, updateHud } from './hud';
export { PHYSICS_OPTIONS } from './physicsOptions';
import { resetSave } from './gameSave';
const controller = createThirdPersonController();
export default defineGame({
  features: { characters: { motion: { responsiveness: 0.9 } } },
  assets: ['env.arena', 'char.hero', 'char.guide'],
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
    controller.reset(ctx);
    resetHud();
    resetSave();
    actors.ofClass(AIController)[0].props.moveSpeed = rivalSchedule.speed;
  },
  systems: [workshopSystem, (ctx) => controller.update(ctx, !ctx.started), updateHud],
});
