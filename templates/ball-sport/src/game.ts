/** Lantern Court: change match tuning here and pitch placement in level.json. */
import {
  actors,
  actorWidgets,
  AIController,
  defineGame,
  gameMode,
  gameState,
  possess,
  spawnActor,
  type GameContext,
} from 'gameable';
import './actors';
import './rules';
import { levels } from './levels';
import { MAX_ENTITIES } from './prefabs';
import { PHYSICS_OPTIONS } from './physicsOptions';
import { bindPitch, live } from './rules';
import { match, roster, controllers, targets } from './state';
import { possession } from './possession';
import { controls, resetControls } from './controls';
import { tactics } from './tactics';
import { resetHud, updateHud } from './hud';
import { buildPitch } from './pitch';
export { PHYSICS_OPTIONS } from './physicsOptions';

function matchSystem(ctx: GameContext): void {
  const mode = gameMode();
  if (ctx.input.pressed('KeyR') && gameState()?.props.rulesState === 'ended' && mode)
    mode.props.restartAfter = ctx.dt;
  match.bannerTime = Math.max(0, match.bannerTime - ctx.dt);
  if (match.bannerTime === 0) match.banner = '';
  match.kickoff = Math.max(0, match.kickoff - ctx.dt);
  const frozen = !live() || match.kickoff > 0;
  controls(ctx, frozen);
  tactics(ctx, frozen);
  if (!frozen) possession(ctx);
}
export default defineGame({
  features: { characters: { motion: { responsiveness: 0.9 } } },
  assets: ['env.arena', 'char.hero', 'char.guide'],
  world: { gravity: PHYSICS_OPTIONS.gravity[1], maxEntities: MAX_ENTITIES },
  levels,
  startLevel: 'main',
  rules: { halfSeconds: 60, kickoffSeconds: 1.5, tieBreak: false },
  init(ctx) {
    for (let i = 0; i < 6; i++) roster[i] = actors.named(`athlete${i}`)!.entity;
    match.ball = actors.named('ball')!.entity;
    match.owner = -1;
    match.controlled = 0;
    match.lastTeam = 1;
    match.charge = 0;
    match.wasCharging = false;
    match.cooldown.fill(0);
    match.kickoff = 0;
    match.loose = 0;
    match.banner = '';
    match.bannerTime = 0;
    match.follow = false;
    match.aiClock = 0;
    match.restartTeam = 1;
    match.lastShot = 0;
    match.lastPass = -1;
    for (let i = 0; i < 6; i++) {
      targets[i].x = 0;
      targets[i].y = 5.15;
      targets[i].z = 0;
      const ai = spawnActor(ctx, AIController, { position: { x: 0, y: 0, z: 0 } });
      controllers[i] = ai.entity;
      if (i > 0) possess(ctx, ai, roster[i]);
    }
    const mode = gameMode()!;
    mode.props.phases = [
      { name: 'kickoff', duration: Number(ctx.rules.kickoffSeconds) },
      { name: 'half1', duration: Number(ctx.rules.halfSeconds) },
      { name: 'half2', duration: Number(ctx.rules.halfSeconds) },
    ];
    mode.props.tieBreak = ctx.rules.tieBreak ? 'suddenDeath' : 'draw';
    buildPitch(ctx);
    ctx.ui.set(actorWidgets());
    bindPitch(ctx);
    resetControls();
    resetHud();
  },
  systems: [matchSystem, updateHud],
});
