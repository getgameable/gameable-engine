/** Tideglass Commons. Page status protocol: town:<action>, load:<JSON>, restart. */
import {
  actorWidgets,
  createThirdPersonController,
  defineGame,
  prefab,
  Player,
  onTrigger,
  type GameContext,
  type ActorOther,
} from 'gameable';
import './resident';
import './stations';
import { levels } from './levels/index';
import { action, wear } from './activities';
import { session as s, resetSession, bag } from './state';
import { applySave } from './save';
import { publish } from './hangoutHud';
import { townStep } from './town';
import { heroStart } from './points';
const movement = createThirdPersonController();
const Hero = prefab({
  name: 'resident',
  character: 'char.visit',
  components: [Player],
  body: {
    shape: 'capsule',
    dims: [0.25, 0.55],
    kind: 'character',
    mass: 70,
    layer: { player: true },
    mask: { defaultLayer: true, staticGeometry: true, character: true },
    flags: { lockRotation: true, noSleep: true },
  },
});
function isPlayer(other: ActorOther, ctx: GameContext): boolean {
  return (typeof other === 'number' ? other : other.entity) === ctx.player;
}
function enterHouse(other: ActorOther, ctx: GameContext): void {
  if (isPlayer(other, ctx)) {
    s.zone = 'house';
    s.dirty = true;
  }
}
function enterShop(other: ActorOther, ctx: GameContext): void {
  if (isPlayer(other, ctx)) {
    s.zone = 'shop';
    s.dirty = true;
  }
}
function enterPier(other: ActorOther, ctx: GameContext): void {
  if (isPlayer(other, ctx)) {
    s.zone = 'pier';
    s.dirty = true;
  }
}
function exitZone(other: ActorOther, ctx: GameContext): void {
  if (isPlayer(other, ctx)) {
    s.zone = 'commons';
    s.dirty = true;
  }
}
const house = { enter: enterHouse, exit: exitZone },
  shop = { enter: enterShop, exit: exitZone },
  pier = { enter: enterPier, exit: exitZone };
function restart(ctx: GameContext): void {
  // A new visit keeps belongings; it resets transient activities and permits the next session.
  s.ended = false;
  s.fishing = 'idle';
  s.bar = s.jobReady = 0;
  s.result = 'Welcome back';
  s.dirty = true;
  movement.reset(ctx);
}
function step(ctx: GameContext): void {
  if (ctx.started) s.started = true;
  for (let i = 0; i < ctx.events.length; i++) {
    const event = ctx.events[i];
    if (event.tag === 'start') s.started = true;
    if (event.tag !== 'conversation-event' || event.val.kind !== 'status') continue;
    const line = event.val.text;
    if (line.startsWith('ready:')) wear(ctx, s.outfit);
    else if (line.startsWith('load:') && !s.loaded) s.pending = line.slice(5);
    else if (line === 'restart' && s.started) restart(ctx);
    else if (line.startsWith('town:')) action(ctx, line.slice(5));
  }
  if (s.pending !== null && bag() && !s.loaded) {
    applySave(ctx, s.pending);
    s.pending = null;
    s.loaded = true;
    s.dirty = true;
  }
  if (!s.started || s.ended) {
    ctx.physics.moveCharacter(ctx.player, 0, 0, 0);
    publish(ctx);
    return;
  }
  movement.update(ctx, false);
  if (s.zone === 'pier' && ctx.input.pressed('E'))
    action(ctx, s.fishing === 'idle' ? 'cast' : 'reel');
  if (ctx.input.pressed('F')) action(ctx, 'feed');
  townStep(ctx);
  publish(ctx);
}
export default defineGame({
  features: { characters: {} },
  assets: ['char.visit', 'char.visitor1', 'char.visitor2', 'char.pet', 'commons.block'],
  world: { maxEntities: 128, gravity: -9.81 },
  levels,
  startLevel: 'main',
  player: {
    prefab: Hero,
    spawn: heroStart,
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
    resetSession();
    movement.reset(ctx);
    onTrigger(ctx, 'house', house);
    onTrigger(ctx, 'shop', shop);
    onTrigger(ctx, 'pier', pier);
    // ctx.rng is seeded by the guest runtime from env.seed() during init.
    wear(ctx, 'pearl');
    ctx.ui.set(actorWidgets());
  },
  systems: [step],
});
