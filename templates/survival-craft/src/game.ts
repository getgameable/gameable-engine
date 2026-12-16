/** Gather, craft, build, and survive the clearing's nights. */
import { createThirdPersonController, defineGame } from 'gameable';
import './actors/Camp';
import './actors/Resource';
import './actors/Mode';
import './actors/Creature';
import './building';
import { waves } from './content';
import { levels } from './levels';
import { HeroPrefab, MAX_ENTITIES } from './prefabs';
import { PHYSICS_OPTIONS } from './physicsOptions';
import { survivalSystem } from './systems/survival';
import { resetHud } from './hud';
import { camp, named } from './state';
import { resetPersistence, receiveSave, applyPendingSave } from './persistence';
const movement = createThirdPersonController();
export { PHYSICS_OPTIONS } from './physicsOptions';
export default defineGame({
  features: { characters: { motion: { responsiveness: 0.9 } }, vfx: true },
  assets: ['env.arena', 'char.hero'],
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
    nights: 5,
    daySeconds: 60,
    duskSeconds: 15,
    nightSeconds: 45,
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
    movement.reset(ctx);
    resetHud();
    resetPersistence();
    const spawner = named('nightSpawn');
    if (spawner) spawner.props.waves = [waves.get('night')!];
    const mode = named('survival');
    if (mode) {
      mode.props.rounds = Math.max(1, Math.floor(Number(ctx.rules.nights)));
      mode.props.phases = [
        { name: 'day', duration: Number(ctx.rules.daySeconds), respawn: false },
        { name: 'dusk', duration: Number(ctx.rules.duskSeconds), respawn: false },
        { name: 'night', duration: Number(ctx.rules.nightSeconds), respawn: false },
      ];
    }
  },
  systems: [
    (ctx) => {
      if (!ctx.started) receiveSave(ctx);
      applyPendingSave(ctx);
    },
    (ctx) => {
      const c = camp();
      movement.update(ctx, !ctx.started || Boolean(c.state.downed) || Boolean(c.state.won));
    },
    survivalSystem,
  ],
});
