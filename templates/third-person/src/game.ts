/** Adventure rules and systems. Place the world in level.json (src/levels/ lists every level); add new behaviours in actors/. */
import { actors, defineGame } from 'gameable';
import './actors/Adventure';
import './actors/Chest';
import './actors/Key';
import './actors/Npc';
import { levels } from './levels';
import { resetHud, updateHud } from './hud';
import { DOOR_COLOUR, HeroPrefab, MAX_ENTITIES, tint } from './prefabs';
import { PHYSICS_OPTIONS } from './physicsOptions';
import { dialogueSystem, resetDialogue } from './systems/dialogue';
import { locomotionSystem, resetLocomotion } from './systems/locomotion';
import { paintPlayers, resetPaint } from './systems/paintPlayers';
import { questSystem, resetQuest } from './systems/quest';
import { madeWorldSystem } from './systems/world';

export { PHYSICS_OPTIONS } from './physicsOptions';

export default defineGame({
  // Add multiplayer: { maxPlayers: 6 } to explore together on the authority.
  // The movement system (studio characters moved by a performer's takes), the hero snappy.
  features: { characters: { motion: { responsiveness: 0.9 } } },
  assets: ['env.arena', 'char.hero', 'char.guide', 'sfx.key', 'sfx.door', 'sfx.talk', 'sfx.step'],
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
    // The performer's own paces, so the feet do not skate: moving is a run (3.5 to 4.4 m/s),
    // Shift a sprint (5.6 to 7.0). A walk is 1.5 to 1.9.
    walkSpeed: 4,
    runSpeed: 6.5,
    jumpLockFrames: 10,
    cameraDistance: 4.5,
    cameraHeight: 0.4,
    cameraPitch: -0.22,
    cameraMinPitch: -1.15,
    cameraMaxPitch: 0.6,
    messageSeconds: 2.5,
    winMessage: 'You escaped',
  },

  init(ctx) {
    resetQuest(ctx);
    const door = actors.named('exit');
    if (door) tint(door.entity, DOOR_COLOUR);
    resetDialogue();
    resetLocomotion(ctx);
    resetHud();
    resetPaint();
    ctx.hud.invalidate();
  },
  // Actor hooks handle interaction first; these systems move players and compose their HUDs.
  systems: [
    madeWorldSystem,
    paintPlayers,
    locomotionSystem,
    questSystem,
    dialogueSystem,
    updateHud,
  ],
});
