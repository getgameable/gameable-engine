import {
  createThirdPersonController,
  defineGame,
  validateLevel,
  spawnActor,
  destroyActor,
  gameMode,
  type GameContext,
} from 'gameable';
import levelDocument from './level.json';
import { HeroPrefab } from './prefabs';
import { PHYSICS_OPTIONS } from './physicsOptions';
import { SkillOwner, makeArena, registerAbilities, shrink } from './arena';
import { PartyMode, resetMatchState, seedRoles } from './mode';
import { clearBots, stepBots } from './bots';
import { roster, syncSeats } from './roster';
import { roundState } from './content';
import { attack, checkVictory, skillOwners, stepKnock } from './rules';
import { resetHud, updateHud, installHud } from './hud';
export { PHYSICS_OPTIONS } from './physicsOptions';
const controller = createThirdPersonController();
function restart(ctx: GameContext): void {
  const mode = gameMode();
  if (mode) destroyActor(ctx, mode);
  resetMatchState();
  resetHud();
  spawnActor(ctx, PartyMode, { position: { x: 0, y: 0, z: 0 } });
}
function play(ctx: GameContext): void {
  syncSeats(ctx);
  controller.update(ctx, !ctx.started || roundState.phase !== 'round' || !roster[0].alive);
  if (roundState.ended && ctx.input.pressed('R')) {
    restart(ctx);
    return;
  }
  if (roundState.phase === 'round' && !roundState.finished) {
    roundState.elapsed += ctx.dt;
    shrink(ctx);
    stepBots(ctx);
    if (ctx.input.pressed('F') || ctx.input.pressed('Mouse0')) attack(ctx, 0);
    stepKnock();
    checkVictory(ctx);
  }
  updateHud();
}
export default defineGame({
  features: { characters: { motion: { responsiveness: 0.9 } } },
  assets: ['env.arena', 'char.hero', 'char.guide'],
  world: { gravity: PHYSICS_OPTIONS.gravity[1], maxEntities: 512 },
  level: validateLevel(levelDocument),
  player: {
    prefab: HeroPrefab,
    spawn: 'playerStart',
    camera: 'thirdPerson',
    distance: 7,
    height: 0.4,
    sensitivity: 0.0024,
  },
  rules: { walkSpeed: 4, runSpeed: 6.5, cameraDistance: 7, cameraHeight: 0.4, cameraPitch: -0.35 },
  init(ctx) {
    installHud(ctx);
    registerAbilities();
    seedRoles(ctx.rng.uint32());
    resetMatchState();
    clearBots();
    resetHud();
    controller.reset(ctx);
    for (let i = 0; i < roster.length; i++) roster[i].entity = 0;
    makeArena(ctx);
    // Local ability owner is an actor because the base player's prefab is not an actor.
    const skills = spawnActor(ctx, SkillOwner, { position: { x: 0, y: 20, z: 0 } });
    skillOwners[0] = skills.entity;
  },
  systems: [play],
});
