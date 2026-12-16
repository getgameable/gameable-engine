import {
  actors,
  type Rng,
  destroyActor,
  Enemy,
  Health,
  input,
  query,
  spawnActor,
  Spawner,
  spawnerWaves,
  type GameContext,
} from 'gameable';
import { loot, waves } from './content';
import { give } from './equipment';
import { state } from './state';
import { fallen } from './systems/hits';
import './actors/Boss';

export const run = { wave: 0, best: 0, shop: false, active: false };
const rewarded = new Uint8Array(512);
const foes = [Enemy, Health];
let rng: Rng;
export function initRun(ctx: GameContext): void {
  rng = ctx.rng;
  run.best = 0;
  resetRun();
}
export function resetRun(): void {
  run.wave = 0;
  run.shop = false;
  run.active = false;
  rewarded.fill(0);
}
export function nextWave(ctx: GameContext): void {
  if (run.active || state.phase !== 'play') return;
  const enemies = query(ctx.world, foes);
  for (let i = enemies.length - 1; i >= 0; i--) {
    const actor = actors.of(enemies[i]);
    if (actor) destroyActor(ctx, actor);
  }
  for (const spawner of actors.withTag('encounter')) destroyActor(ctx, spawner);
  fallen.fill(0);
  rewarded.fill(0);
  run.wave++;
  run.shop = false;
  run.active = true;
  const row = waves.get(String(((run.wave - 1) % 5) + 1))!;
  const spawner = spawnActor(ctx, Spawner, {
    position: { x: 0, y: 0.9, z: -16 },
    tags: ['encounter'],
    props: {
      actorClass: row.kind,
      points: 'arena-spawn',
      waves: [{ count: row.count, every: 0 }],
      maxAlive: row.count,
      autoStart: false,
    },
  });
  const controller = spawnerWaves(spawner);
  controller.start(ctx);
  for (let i = 0; i < row.count; i++) controller.step(ctx);
  state.fightStarted = true;
  state.fightDone = false;
}
export function waveSystem(ctx: GameContext): void {
  if (state.phase !== 'play') return;
  if (!run.active && !run.shop) {
    nextWave(ctx);
    return;
  }
  if (run.shop) {
    if (input.pressed('Enter')) nextWave(ctx);
    return;
  }
  let standing = 0;
  const enemies = query(ctx.world, foes),
    hero = actors.of(state.hero);
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (Health.current[e] > 0) {
      standing++;
      continue;
    }
    if (rewarded[e] || !hero) continue;
    rewarded[e] = 1;
    const drop = loot.pickWeighted(rng, 'weight');
    give(hero, 'token', drop.tokens);
    if (drop.item) give(hero, drop.item);
  }
  if (standing === 0) {
    run.active = false;
    run.shop = true;
    run.best = Math.max(run.best, run.wave);
    state.fightDone = true;
  }
}
