/**
 * The game: an action game on the Gameable engine.
 *
 * Edit the rules here for speeds, reach, damage, words and moments. Place the selector,
 * PlayerStart, encounter spawners and trigger volumes in `src/level.json`; the cast
 * lives in `src/cast.json`. The systems (`src/systems/`) read the tuning from `rules`.
 *
 * It runs INSIDE the wasm guest: no DOM, no fetch, no clock. The page (`src/main.ts`) loads
 * the heroes in order, builds the room, computes each hero's framing and the play camera
 * from its own measures, and tells this file what it needs as short status lines
 * (`src/page.ts`). This file answers with the camera, the characters' states and clips,
 * and the HUD model (`src/hud.ts`).
 *
 * What the core does without a line here: the heroes' own idle and life on their
 * turntables, touch (the thumb sticks, taps, drags), the fades between clips, the loading
 * order with its progress, the badge, the sound unlock, the characters' physics bodies.
 */
import { defineGame, loadLevel, type GameContext } from 'gameable';

import { snapshotProgress, restoreProgress } from './persistence';
import { combatSystem } from './combat';
import { initRun, waveSystem } from './run';
import cast from './cast.json';
import { levels } from './levels';
import { resetHud, updateHud } from './hud';
import { pageSystem } from './page';
import { MAX_HEROES, resetState } from './state';
import { enemySystem, resetEnemies } from './systems/enemies';
import { heroSystem } from './systems/hero';
import { hitEvents, resetHits } from './systems/hits';
import { resetSelect, selectSystem } from './systems/select';

/** The hero's capsule: radius, the half-height of its middle, and its centre above the feet (a 1.8 m body). */
export const HERO_RADIUS = 0.3;
export const HERO_HALF_HEIGHT = 0.6;
export const HERO_CENTRE = HERO_RADIUS + HERO_HALF_HEIGHT;

export default defineGame({
  save: { version: 1 },
  snapshot: snapshotProgress,
  restore: (data) => {
    restoreProgress(data as ReturnType<typeof snapshotProgress>);
  },
  // Hit sparks and dust (`ctx.vfx`), and a soft bloom so the sparks glow. Splats never bloom.
  features: { vfx: { post: { bloom: 0.4 } } },
  // Manifest ids, resolved once during init. Never a path, never a URL.
  assets: [
    ...cast.heroes.slice(0, MAX_HEROES).map((hero) => `char.hero.${hero.id}`),
    'char.soldier',
    'sfx.hit',
    'sfx.fall',
    'sfx.swing',
    'sfx.rise',
  ],

  world: { gravity: -9.81, maxEntities: 256 },

  // Every number the systems read. This is the tuning surface.
  rules: {
    /** The hero: the standard locomotion set's speeds, the jump, the attack. */
    heroHealth: 100,
    walkSpeed: 1.6,
    runSpeed: 4.0,
    jumpSpeed: 5.5,
    acceleration: 10,
    deceleration: 14,
    turnRate: 10,
    attackClip: 'ual_sword_attack',
    attackSeconds: 0.7,
    attackHitAt: 0.3,
    attackReach: 1.8,
    attackDamage: 34,
    /** The soldiers. */
    enemyHealth: 60,
    enemySpeed: 1.8,
    enemySight: 16,
    enemyReach: 1.4,
    enemyDamage: 7,
    enemyAttackInterval: 2.4,
    /** The words. */
    objectiveWalk: 'Prepare for the arena',
    objectiveFight: 'Clear the arena wave',
    objectiveDone: 'Wave cleared — visit the shop, then press Enter',
    winMessage: 'THE GATE IS YOURS',
    loseMessage: 'YOU FELL',
    /**
     * The moments that matter: the page shows each one's card. A cutscene there (a short clip
     * made from the game's own references in its style, played by the core's cutscene player)
     * is on request, never by default (the kit's word): when asked, the game names the clip in
     * the manifest and calls `cutscene.play` from the moment instead of the card.
     */
    momentFightWon: 'gate-cleared',
    momentLevelEnd: 'level-end',
  },

  init: (ctx: GameContext) => {
    resetState();
    initRun(ctx);
    resetSelect();
    resetHits();
    resetHud();
    // Layout is data; the selector actor creates one walker per cast member.
    loadLevel(ctx, levels.main);
    resetEnemies(ctx);
    ctx.hud.invalidate();
  },

  // Once per fixed step, in order: the page's lines, the core's word on the bodies, the selector, the hero, the
  // enemies, the HUD.
  systems: [
    pageSystem,
    hitEvents,
    selectSystem,
    combatSystem,
    heroSystem,
    waveSystem,
    enemySystem,
    updateHud,
  ],
});
