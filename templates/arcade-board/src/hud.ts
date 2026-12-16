import { hasTag, type GameContext } from 'gameable';
import type { Run } from './rules';
import { chasers, hero } from './game';
export const model = {
  phase: '',
  hero: 0,
  score: 0,
  high: 0,
  lives: 3,
  wave: 1,
  message: 'READY',
  vulnerable: false,
  pellets: [] as number[],
};
export type ArcadeHud = typeof model;
export function publish(ctx: GameContext, run: Run): void {
  model.hero = hero.entity;
  model.phase = run.phase;
  model.score = run.score;
  model.high = run.high;
  model.lives = run.lives;
  model.wave = run.wave;
  model.message =
    run.phase === 'over' ? 'GAME OVER' : run.phase === 'ready' || run.ready > 0 ? 'READY' : '';
  model.vulnerable = false;
  for (let i = 0; i < chasers.length; i++)
    if (hasTag(chasers[i], 'maze.vulnerable')) model.vulnerable = true;
  model.pellets = run.pellets;
  // The transport serializes synchronously. No copies of the grid in the hot loop.
  ctx.hud.set(model);
}
