import {
  GameMode,
  MeshActor,
  NavigationBounds,
  NavigationModifier,
  defineGame,
  loadLevel,
  stepMoves,
  validateLevel,
} from 'gameable';
import cast from './cast.json';
import level from './level.json';
import { initParty, spawnParty } from './party';
import { initCamera, updateCamera } from './camera';
import { controls, initPointer } from './pointer';
import { combat, initCombat } from './combat';
import { initTurns } from './turns';
import { initHud, panel, updateHud } from './hudModel';

export { party, enemies, selected, rules } from './party';
export type { StrategyHud } from './hudModel';

void GameMode;
void MeshActor;
void NavigationBounds;
void NavigationModifier;
const arena = validateLevel(level);

export default defineGame({
  assets: [
    ...cast.heroes.slice(0, 4).map((h) => `char.hero.${h.id}`),
    'char.soldier',
    'cube-muted',
    'cube-dark',
  ],
  world: { gravity: -9.81, maxEntities: 128 },
  init(ctx) {
    initParty();
    loadLevel(ctx, arena);
    initCombat();
    initPointer();
    initCamera(ctx);
    spawnParty(ctx);
    initHud();
    initTurns(ctx);
  },
  systems: [
    (ctx) => {
      updateCamera(ctx);
      panel.started = ctx.started;
      if (ctx.started && panel.phase === 'ready') panel.phase = 'playing';
      if (panel.phase === 'playing') {
        controls(ctx);
        combat(ctx);
        stepMoves(ctx);
      }
      updateHud(ctx);
    },
  ],
});
