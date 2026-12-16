/** Survival horror rules; placements and patrol points live in level.json. */
import { defineGame } from 'gameable';
import { levels } from './levels';
import { PlayerPrefab, EYE_OFFSET } from './prefabs';
import { survival } from './state';
import { survive } from './systems/survival';
import { updateHud } from './hud';
export default defineGame({
  actions: {
    sprint: { keys: ['Shift'], gamepad: [4], touch: 'button:SPRINT' },
    flashlight: { keys: ['F'], gamepad: [3], touch: 'button:LIGHT' },
    use: { keys: ['E'], gamepad: [0], touch: 'button:USE' },
  },
  features: { characters: true },
  assets: [
    'env.arena',
    'char.enemy',
    'sfx.pickup',
    'sfx.step',
    'cube-muted',
    'sphere-mint',
    'sphere-white',
  ],
  world: { gravity: -9.81, maxEntities: 512 },
  levels,
  startLevel: 'main',
  player: {
    prefab: PlayerPrefab,
    spawn: 'playerStart',
    camera: 'firstPerson',
    eyeHeight: EYE_OFFSET,
    sensitivity: 0.0022,
  },
  rules: { walkSpeed: 2.4, sprintSpeed: 5, batteryDrain: 1 },
  init(ctx) {
    survival.battery = 100;
    survival.light = true;
    survival.items = 0;
    survival.outcome = '';
    survival.sprinting = false;
    ctx.hud.invalidate();
  },
  systems: [survive, updateHud],
});
