import {
  defineGame,
  prefab,
  Transform,
  Velocity,
  addComponent,
  markMoved,
  createNavGrid,
  createCrowd,
  createBehaviorTree,
  bt,
  BtStatus,
  type NavGrid,
  type FlowField,
  type Crowd,
  type GameContext,
} from 'gameable';
import settings from '../settings.json';

const Creep = prefab({ asset: 'sphere-pink', scale: [0.6, 0.6, 0.6] });
const Tower = prefab({ asset: 'cube-mint', scale: [1, 1.5, 1] });
const Rock = prefab({ asset: 'cube-muted', scale: [2, 1, 4] });
const Floor = prefab({ asset: 'cube-dark', scale: [30, 0.2, 20] });
const Base = prefab({ asset: 'cube-mint', scale: [1, 1, 1] });
const Cursor = prefab({ asset: 'cube-white', scale: [1, 0.1, 1] });
const point = { x: 0, y: -20, z: 0 };
const eye = { x: 0, y: 32, z: 0 };
const rotation = { x: -Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 };
const tuning = { maxSpeed: 3.5 };
// x, z, halfX, halfZ; matching render geometry and navigation obstacles.
export const rocks = new Float32Array([-6, 0, 1, 2, 0, -3, 1, 2, 6, 1, 1, 2]);
export const creeps = new Uint32Array(40);
export const health = new Uint8Array(40);
export const towers = new Uint32Array(24);
const cooldown = new Float64Array(24);
const towerSlot = new Int32Array(256);
const target = new Int32Array(24);
export const hudModel = {
  text: {
    title: 'Arrow keys: move cursor · Space: build',
    lives: 10,
    score: 0,
    towers: 0,
    message: '',
  },
};
let nav: NavGrid;
let field: FlowField;
let crowd: Crowd;
let cursor = 0;
let cursorX = -10;
let cursorZ = 0;
let previousKeys = 0;
let spawnTimer = 0;
let messageTimer = 0;
let hudDirty = true;
export let spawned = 0;

function recycle(i: number): void {
  const e = creeps[i];
  health[i] = 0;
  crowd.remove(e);
  Velocity.x[e] = 0;
  Velocity.z[e] = 0;
  Transform.y[e] = -20;
  markMoved(e);
}
function message(text: string): void {
  hudModel.text.message = text;
  messageTimer = 2;
  hudDirty = true;
}
function targetInRange(_ctx: GameContext, entity: number): boolean {
  const slot = towerSlot[entity];
  let nearest = 16;
  target[slot] = -1;
  for (let i = 0; i < creeps.length; i++) {
    if (health[i] === 0) continue;
    const e = creeps[i];
    const dx = Transform.x[e] - Transform.x[entity];
    const dz = Transform.z[e] - Transform.z[entity];
    const distance = dx * dx + dz * dz;
    if (distance <= nearest && (distance < nearest || target[slot] < 0)) {
      nearest = distance;
      target[slot] = i;
    }
  }
  return target[slot] >= 0;
}
function fire(_ctx: GameContext, entity: number): BtStatus {
  const slot = towerSlot[entity];
  if (cooldown[slot] > 0) return BtStatus.Success;
  cooldown[slot] = 0.6;
  const i = target[slot];
  health[i]--;
  if (health[i] === 0) {
    recycle(i);
    hudModel.text.score++;
    hudDirty = true;
  }
  return BtStatus.Success;
}
function idle(): BtStatus {
  return BtStatus.Success;
}
const tree = createBehaviorTree(
  bt.selector(
    bt.sequence(bt.condition(targetInRange), bt.action(fire)),
    bt.action<GameContext>(idle),
  ),
  { maxEntities: 256 },
);

const pendingBuild = new Float64Array(3);

/** Queue a test build for the next guest tick, using the normal placement checks. */
export function queueTower(x: number, z: number): void {
  pendingBuild[0] = 1;
  pendingBuild[1] = x;
  pendingBuild[2] = z;
}

/** Place through the same validation used by Space; coordinates are grid snapped. */
function placeTower(x: number, z: number): boolean {
  if (hudModel.text.lives === 0 || hudModel.text.towers === towers.length) return false;
  x = Math.round(x * 2) / 2;
  z = Math.round(z * 2) / 2;
  if (x < -14.5 || x > 14.5 || z < -9.5 || z > 9.5) return false;
  if (!nav.isWalkable(x, z) || Math.abs(x + 14) < 1 || Math.abs(x - 14) < 1) {
    message('Choose open ground away from spawn and base');
    return false;
  }
  for (let i = 0; i < creeps.length; i++) {
    if (health[i] === 0) continue;
    const dx = Transform.x[creeps[i]] - x;
    const dz = Transform.z[creeps[i]] - z;
    if (dx * dx + dz * dz < 0.64) {
      message('A creep is too close');
      return false;
    }
  }
  const obstacle = nav.addObstacle(x, z, 0.5, 0.5);
  if (obstacle < 0) return false;
  if (!nav.hasPath(-14, 0, 14, 0)) {
    nav.removeObstacle(obstacle);
    message('That would block the path');
    return false;
  }
  const e = towers[hudModel.text.towers++];
  Transform.x[e] = x;
  Transform.z[e] = z;
  Transform.y[e] = 0.75;
  markMoved(e);
  field.setGoal(14, 0);
  hudDirty = true;
  return true;
}

export default defineGame({
  features: settings.features,
  world: settings.world,
  assets: ['cube-dark', 'cube-muted', 'cube-mint', 'cube-white', 'sphere-pink'],
  init(ctx) {
    nav = createNavGrid({
      min: [-15, -10],
      max: [15, 10],
      cellSize: 0.5,
      agentRadius: 0.35,
    });
    nav.buildFlat(0);
    point.x = 0;
    point.y = -0.1;
    point.z = 0;
    ctx.spawn(Floor, point);
    for (let i = 0; i < rocks.length; i += 4) {
      point.x = rocks[i];
      point.y = 0.5;
      point.z = rocks[i + 1];
      ctx.spawn(Rock, point);
      nav.addObstacle(point.x, point.z, rocks[i + 2], rocks[i + 3]);
    }
    field = nav.createFlowField();
    field.setGoal(14, 0);
    crowd = createCrowd(nav, { maxAgents: 48, move: 'velocity' });
    point.x = 14;
    point.y = 0.5;
    point.z = 0;
    ctx.spawn(Base, point);
    point.y = -20;
    pendingBuild.fill(0);
    health.fill(0);
    cooldown.fill(0);
    towerSlot.fill(-1);
    target.fill(-1);
    for (let i = 0; i < creeps.length; i++) {
      creeps[i] = ctx.spawn(Creep, point);
      addComponent(ctx.world, creeps[i], Velocity);
    }
    for (let i = 0; i < towers.length; i++) {
      towers[i] = ctx.spawn(Tower, point);
      towerSlot[towers[i]] = i;
      tree.reset(towers[i]);
    }
    cursorX = -10;
    cursorZ = 0;
    point.x = cursorX;
    point.y = 0.06;
    point.z = cursorZ;
    cursor = ctx.spawn(Cursor, point);
    hudModel.text.lives = 10;
    hudModel.text.score = 0;
    hudModel.text.towers = 0;
    hudModel.text.message = '';
    previousKeys = 0;
    spawnTimer = 0;
    messageTimer = 0;
    spawned = 0;
    hudDirty = true;
    // No random choices: every run follows the same fixed layout and spawn schedule.
  },
  update(ctx) {
    let keys = 0;
    if (ctx.input.isDown('ArrowLeft')) keys |= 1;
    if (ctx.input.isDown('ArrowRight')) keys |= 2;
    if (ctx.input.isDown('ArrowUp')) keys |= 4;
    if (ctx.input.isDown('ArrowDown')) keys |= 8;
    if (ctx.input.isDown('Space')) keys |= 16;
    const pressed = keys & ~previousKeys;
    previousKeys = keys;
    if (pressed & 1) cursorX -= 0.5;
    if (pressed & 2) cursorX += 0.5;
    if (pressed & 4) cursorZ -= 0.5;
    if (pressed & 8) cursorZ += 0.5;
    cursorX = Math.max(-14.5, Math.min(14.5, cursorX));
    cursorZ = Math.max(-9.5, Math.min(9.5, cursorZ));
    if (pressed & 15) {
      Transform.x[cursor] = cursorX;
      Transform.z[cursor] = cursorZ;
      markMoved(cursor);
    }
    if (messageTimer > 0) {
      messageTimer -= ctx.dt;
      if (messageTimer <= 0 && hudModel.text.lives > 0) {
        hudModel.text.message = '';
        hudDirty = true;
      }
    }
    if (pendingBuild[0]) {
      pendingBuild[0] = 0;
      placeTower(pendingBuild[1], pendingBuild[2]);
    }
    if (pressed & 16) placeTower(cursorX, cursorZ);
    if (hudModel.text.lives > 0) {
      spawnTimer += ctx.dt;
      if (spawnTimer >= 1.2) {
        spawnTimer -= 1.2;
        for (let i = 0; i < creeps.length; i++) {
          if (health[i] > 0) continue;
          const e = creeps[i];
          Transform.x[e] = -14;
          Transform.y[e] = 0.3;
          Transform.z[e] = 0;
          Velocity.x[e] = 0;
          Velocity.z[e] = 0;
          health[i] = 3;
          crowd.add(e, tuning);
          crowd.follow(e, field);
          markMoved(e);
          spawned++;
          break;
        }
      }
      for (let i = 0; i < creeps.length; i++) {
        if (health[i] === 0) continue;
        const dx = Transform.x[creeps[i]] - 14;
        const dz = Transform.z[creeps[i]];
        if (dx * dx + dz * dz < 0.64) {
          recycle(i);
          hudModel.text.lives--;
          hudDirty = true;
          if (hudModel.text.lives === 0) break;
        }
      }
      for (let i = 0; i < hudModel.text.towers; i++) {
        cooldown[i] = Math.max(0, cooldown[i] - ctx.dt);
        tree.tick(ctx, towers[i], ctx.dt);
      }
    }
    if (hudModel.text.lives === 0) {
      if (hudModel.text.message !== 'Game over') {
        hudModel.text.message = 'Game over';
        hudDirty = true;
        for (let i = 0; i < creeps.length; i++) if (health[i] > 0) crowd.remove(creeps[i]);
      }
      for (let i = 0; i < creeps.length; i++) {
        Velocity.x[creeps[i]] = 0;
        Velocity.z[creeps[i]] = 0;
      }
    } else crowd.update(ctx);
    ctx.camera.set(eye, rotation);
    if (hudDirty) {
      ctx.hud.set(hudModel);
      hudDirty = false;
    }
  },
});
