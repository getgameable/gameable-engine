/** Floating obstacle course. Layout is level.json; abilities are engine code. */
import { defineGame } from 'gameable';
import './actors/course';
import { levels } from './levels';
import { HeroPrefab, MAX_ENTITIES } from './prefabs';
import { PHYSICS_OPTIONS } from './physicsOptions';
import { initCourse, updateCourse } from './course';
export { PHYSICS_OPTIONS } from './physicsOptions';

export default defineGame({
  features: { characters: { motion: { carry: false, responsiveness: 0.9 } } },
  assets: ['env.arena', 'char.hero', 'cube-muted', 'cube-mint', 'sphere-mint'],
  world: { gravity: PHYSICS_OPTIONS.gravity[1], maxEntities: MAX_ENTITIES },
  levels,
  startLevel: 'main',
  player: {
    prefab: HeroPrefab,
    spawn: 'playerStart',
    camera: 'thirdPerson',
    distance: 6,
    height: 0.6,
    sensitivity: 0.0024,
  },
  actions: {
    jump: { keys: ['Space'], gamepad: [0], touch: 'button:Jump' },
    dash: { keys: ['Q'], gamepad: [1], touch: 'button:Dash' },
    retry: { keys: ['R'], gamepad: [3], touch: 'button:Retry' },
  },
  rules: {
    walkSpeed: 5,
    runSpeed: 7,
    jumpSpeed: 7,
    acceleration: 35,
    cameraDistance: 6,
    cameraHeight: 0.6,
    cameraPitch: -0.35,
    cameraMinPitch: -1.15,
    cameraMaxPitch: 0.6,
  },
  init: initCourse,
  systems: [updateCourse],
});
