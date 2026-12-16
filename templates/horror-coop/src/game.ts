/** Night Ledger: enter, salvage, hide, return. Host code stays in main.ts. */
import {
  actors,
  defineGame,
  endPhase,
  endRound,
  getAttribute,
  Health,
  removeItem,
  reportNoise,
  spawnActor,
  setAttributeBase,
  staminaOf,
  Transform,
  type GameContext,
} from 'gameable';
import { burden, carried } from './cargo';
import { itemIds, sprint } from './content';
import { Salvage } from './actors';
import cast from './cast.json';
import { crew, sprintNoise } from './crew';
import { spawnFlashlight, stepFlashlight } from './flashlight';
import { publishHud, resetHud } from './hud';
import { levels } from './levels';
import { EYE_OFFSET, PlayerPrefab } from './prefabs';
import { resetRun, run } from './state';
const sprintTuning = sprint.get('player')!;
const flashlight = { on: true, battery: 100 };
const drop = { position: { x: 0, y: 1.15, z: 0 }, props: { item: 'relay', bob: 0 } };
const point = { x: 0, y: 1.15, z: 9 };
function controls(ctx: GameContext): void {
  const bag = actors.named('cargo');
  if (!bag) return;
  const energy = staminaOf(bag);
  energy.requested = false;
  if (!ctx.started) return;
  if (ctx.input.action('restart').pressed && run.result) {
    ctx.levels.load(ctx, 'main', { arrival: 'playerStart' });
    Health.current[ctx.player] = 100;
    resetRun();
    resetHud();
    flashlight.on = true;
    flashlight.battery = 100;
    spawnFlashlight(ctx);
    return;
  }
  if (run.result) {
    ctx.physics.moveCharacter(ctx.player, 0, 0, 0);
    return;
  }
  if (ctx.input.action('confirm').pressed) {
    if (run.phase === 'briefing') endPhase(ctx);
    else if (run.phase === 'extraction') endRound(ctx, 0);
  }
  if (run.phase !== 'expedition') {
    ctx.physics.moveCharacter(ctx.player, 0, 0, 0);
    return;
  }
  point.x = Transform.x[ctx.player];
  point.z = Transform.z[ctx.player];
  if (ctx.input.action('depart').pressed && Math.hypot(point.x, point.z - 9) <= 3) {
    endPhase(ctx);
    return;
  }
  if (ctx.input.action('drop').pressed) {
    for (let i = 0; i < itemIds.length - 1; i++) {
      if (removeItem(bag, itemIds[i])) {
        drop.props.item = itemIds[i];
        drop.position.x = point.x - Math.sin(ctx.camera.look.yaw) * 2;
        drop.position.z = point.z - Math.cos(ctx.camera.look.yaw) * 2;
        spawnActor(ctx, Salvage, drop);
        reportNoise(ctx, point, 1, ctx.player);
        break;
      }
    }
  }
  burden(bag);
  run.value = carried(bag, 'value');
  run.weight = carried(bag, 'weight');
  stepFlashlight(ctx, bag, flashlight);
  run.light = flashlight.on;
  setAttributeBase(bag, 'fear', getAttribute(bag, 'fear') + ctx.dt * (run.light ? -4 : 6));
  const move = ctx.input.axis2('A', 'D', 'S', 'W');
  energy.requested = !run.hidden && ctx.input.isDown('ShiftLeft') && (move.x !== 0 || move.y !== 0);
  const sprinting = energy.requested && energy.active;
  const speed = run.hidden
    ? 0
    : getAttribute(bag, 'moveSpeed') * (sprinting ? sprintTuning.speedMultiplier : 1);
  const sin = Math.sin(ctx.camera.look.yaw),
    cos = Math.cos(ctx.camera.look.yaw);
  ctx.physics.moveCharacter(
    ctx.player,
    (move.x * cos - move.y * sin) * speed,
    0,
    (-move.x * sin - move.y * cos) * speed,
  );
  sprintNoise(ctx);
}
export default defineGame({
  actions: {
    confirm: { keys: ['Enter'], gamepad: [9], touch: 'button:DEPLOY' },
    restart: { keys: ['R'], gamepad: [8], touch: 'button:RESTART' },
    drop: { keys: ['G'], gamepad: [1], touch: 'button:DROP' },
    interact: { keys: ['E'], gamepad: [0], touch: 'button:USE' },
    flashlight: { keys: ['F'], gamepad: [2], touch: 'button:LIGHT' },
    depart: { keys: ['X'], gamepad: [3], touch: 'button:EXTRACT' },
  },
  features: { characters: true, vfx: { post: { bloom: 0, vignette: 0.35 } } },
  assets: ['env.arena', cast.teammate, cast.monster, 'sfx.step', 'prop.partition'],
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
  init(ctx) {
    resetRun();
    resetHud();
    flashlight.on = true;
    flashlight.battery = 100;
    spawnFlashlight(ctx);
    // Warm the senses inbox during init so noise reporting reuses its records.
    point.x = 0;
    point.z = 9;
    reportNoise(ctx, point, 0, 0);
    reportNoise(ctx, point, 0, 0);
  },
  systems: [controls, crew, publishHud],
});
