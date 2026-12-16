import { applyEffect, hasTag, removeEffect, type ActorHandle, type GameContext } from 'gameable';
import level from './level.json';
import { createNavigator, neighbor, parseGrid } from './grid';
import { rewards, timetable, waves } from './content';

export const grid = parseGrid(level.rows, level.wrapRows);
const index = (p: readonly number[]) => p[1] * grid.width + p[0];
export const startCell = index(level.player);
export const homes = level.homes.map(index);
export const corners = level.corners.map(index);
const navigate = createNavigator(grid);
export interface Run {
  phase: string;
  score: number;
  high: number;
  lives: number;
  wave: number;
  cell: number;
  direction: number;
  buffered: number;
  clock: number;
  enemyClock: number;
  elapsed: number;
  scatter: boolean;
  remaining: number;
  pellets: number[];
  enemies: number[];
  returning: boolean[];
  previous: number[];
  ready: number;
}
export function createRun(): Run {
  return {
    phase: 'ready',
    score: 0,
    high: 0,
    lives: 3,
    wave: 1,
    cell: startCell,
    direction: -1,
    buffered: -1,
    clock: 0,
    enemyClock: 0,
    elapsed: 0,
    scatter: true,
    remaining: 0,
    pellets: new Array<number>(grid.width * grid.height).fill(0),
    enemies: [...homes],
    returning: [false, false, false, false],
    previous: [...homes],
    ready: 0,
  };
}
export function resetPositions(run: Run, chasers: readonly ActorHandle[]): void {
  run.cell = startCell;
  run.direction = run.buffered = -1;
  run.clock = run.enemyClock = run.elapsed = 0;
  run.scatter = true;
  run.ready = 1;
  for (let i = 0; i < 4; i++) {
    run.enemies[i] = run.previous[i] = homes[i];
    run.returning[i] = false;
    removeEffect(chasers[i], 'lantern.vulnerable');
  }
}
export function fillPellets(run: Run): void {
  run.remaining = 0;
  for (let cell = 0; cell < run.pellets.length; cell++) {
    const symbol = grid.rows[Math.floor(cell / grid.width)][cell % grid.width];
    run.pellets[cell] = symbol === '.' ? 1 : symbol === 'o' ? 2 : 0;
    if (run.pellets[cell]) run.remaining++;
  }
}
export function restart(run: Run, chasers: readonly ActorHandle[]): void {
  run.phase = 'play';
  run.score = 0;
  run.lives = 3;
  run.wave = 1;
  resetPositions(run, chasers);
  fillPellets(run);
}
export function speed(run: Run) {
  return waves.get(run.wave === 1 ? '1' : run.wave === 2 ? '2' : '3')!;
}
/** Distinct targets: direct, two-cell ambush, distant corner, seeded wander. */
export function targetCell(run: Run, who: number, random: number): number {
  if (run.returning[who]) return homes[who];
  if (run.scatter) return corners[who];
  if (who === 0) return run.cell;
  if (who === 1) {
    let cell = run.cell;
    for (let i = 0; i < 2; i++) {
      const next = neighbor(grid, cell, run.direction);
      if (next >= 0) cell = next;
    }
    return cell;
  }
  if (who === 2) {
    let best = corners[0],
      distance = -1;
    for (let i = 0; i < 4; i++) {
      const c = corners[i];
      const d =
        Math.abs((c % grid.width) - (run.cell % grid.width)) +
        Math.abs(Math.floor(c / grid.width) - Math.floor(run.cell / grid.width));
      if (d > distance) {
        distance = d;
        best = c;
      }
    }
    return best;
  }
  let cell = Math.floor(random * run.pellets.length);
  while (grid.rows[Math.floor(cell / grid.width)][cell % grid.width] === '#')
    cell = (cell + 1) % run.pellets.length;
  return cell;
}
function award(run: Run, points: number): void {
  run.score += points;
  run.high = Math.max(run.high, run.score);
}
function collect(run: Run, chasers: readonly ActorHandle[]): void {
  const pellet = run.pellets[run.cell];
  if (!pellet) return;
  run.pellets[run.cell] = 0;
  run.remaining--;
  award(run, rewards.get(pellet === 2 ? 'power' : 'pellet')!.score);
  if (pellet === 2)
    for (let i = 0; i < 4; i++)
      if (!run.returning[i]) applyEffect(chasers[i], 'lantern.vulnerable');
}
/** Fixed-step rules; scratch search buffers and run arrays are allocated in init. */
export function stepRun(ctx: GameContext, run: Run, chasers: readonly ActorHandle[]): void {
  if (run.phase !== 'play') return;
  if (run.ready > 0) {
    run.ready -= ctx.dt;
    return;
  }
  const oldCell = run.cell;
  run.elapsed += ctx.dt;
  const scatterSeconds = timetable.get('scatter')!.seconds;
  run.scatter = run.elapsed % (scatterSeconds + timetable.get('chase')!.seconds) < scatterSeconds;
  run.clock += ctx.dt;
  run.enemyClock += ctx.dt;
  if (run.clock >= speed(run).playerSeconds) {
    run.clock -= speed(run).playerSeconds;
    if (neighbor(grid, run.cell, run.buffered) >= 0) run.direction = run.buffered;
    const next = neighbor(grid, run.cell, run.direction);
    if (next >= 0) run.cell = next;
  }
  collect(run, chasers);
  const moveEnemies = run.enemyClock >= speed(run).chaserSeconds;
  if (moveEnemies) run.enemyClock -= speed(run).chaserSeconds;
  for (let i = 0; i < 4; i++) {
    run.previous[i] = run.enemies[i];
    if (moveEnemies) {
      let target = targetCell(run, i, ctx.rng.float());
      if (hasTag(chasers[i], 'maze.vulnerable') && !run.returning[i]) target = corners[i];
      run.enemies[i] = navigate(run.enemies[i], target);
    }
    if (run.returning[i]) {
      if (run.enemies[i] === homes[i]) run.returning[i] = false;
      continue;
    }
    if (
      run.enemies[i] !== run.cell &&
      !(run.previous[i] === run.cell && run.enemies[i] === oldCell)
    )
      continue;
    if (hasTag(chasers[i], 'maze.vulnerable')) {
      award(run, rewards.get('chaser')!.score);
      run.returning[i] = true;
      removeEffect(chasers[i], 'lantern.vulnerable');
    } else {
      run.lives--;
      resetPositions(run, chasers);
      if (run.lives === 0) run.phase = 'over';
      return;
    }
  }
  if (run.remaining === 0) {
    run.wave++;
    fillPellets(run);
    resetPositions(run, chasers);
  }
}
