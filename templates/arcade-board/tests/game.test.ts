import { describe, expect, it } from 'vitest';
import {
  actors,
  BlockingVolume,
  applyEffect,
  hasTag,
  playerStateOf,
  gameState,
  viewTargetOf,
} from 'gameable';
import { boot } from './harness';
import { chasers, run, view } from '../src/game';
import { grid, homes, speed, targetCell } from '../src/rules';
import { neighbor, parseGrid } from '../src/grid';
import { POWER_SECONDS } from '../src/content';

const cell = (x: number, z: number) => z * grid.width + x;
function playing() {
  const h = boot();
  h.start();
  run.ready = 0;
  run.clock = run.enemyClock = -1000;
  return h;
}
function arrive(x: number, z: number) {
  run.cell = cell(x, z);
  run.direction = run.buffered = -1;
}

describe('Lantern Lanes real guest loop', () => {
  it('parses the original rectangular grid and rejects broken rows', () => {
    const h = boot();
    h.step();
    expect(grid.width).toBe(13);
    expect(grid.height).toBe(11);
    expect(() => parseGrid(['##', '#'], [])).toThrow();
    expect(() => parseGrid(['###'], [0])).toThrow();
    expect(h.hud().message).toBe('READY');
  });
  it('waits for the host start event before playing', () => {
    const h = boot();
    h.step(90);
    expect(run.phase).toBe('ready');
    h.start();
    expect(run.phase).toBe('play');
    h.act(() => expect(gameState()?.props.rulesState).toBe('inProgress'));
  });
  it('spawns a static collider for every authored wall and a living board camera', () => {
    const h = boot();
    const walls = grid.rows.join('').split('#').length - 1;
    h.act(() => expect(actors.ofClass(BlockingVolume)).toHaveLength(walls));
    expect(view.alive).toBe(true);
    expect(chasers.every((chaser) => chaser.alive)).toBe(true);
  });
  it('keeps the seat view fixed above the board while the hero moves', () => {
    const h = playing();
    h.act(() => expect(viewTargetOf(0)).toBe(view));
    const position = { ...view.position };
    arrive(2, 3);
    run.clock = speed(run).playerSeconds;
    h.tap('ArrowRight');
    expect(run.cell).toBe(cell(3, 3));
    expect(view.position).toEqual(position);
  });
  it('walls block a requested move', () => {
    const h = playing();
    arrive(1, 1);
    run.clock = 1;
    h.tap('ArrowUp');
    expect(run.cell).toBe(cell(1, 1));
    expect(neighbor(grid, run.cell, 0)).toBe(-1);
  });
  it('takes a buffered early turn at the next open junction', () => {
    const h = playing();
    arrive(3, 1);
    run.direction = 1;
    h.tap('ArrowDown');
    expect(run.buffered).toBe(2);
    run.clock = speed(run).playerSeconds;
    h.step();
    expect(run.cell).toBe(cell(4, 1));
    run.clock = speed(run).playerSeconds;
    h.step();
    expect(run.cell).toBe(cell(4, 2));
  });
  it('wraps only at the authored tunnel row', () => {
    const h = playing();
    arrive(0, 5);
    run.buffered = 3;
    run.clock = 1;
    h.step();
    expect(run.cell).toBe(cell(12, 5));
    expect(neighbor(grid, cell(1, 1), 3)).toBe(-1);
  });
  it('awards each pellet once and mirrors score to PlayerState', () => {
    const h = playing();
    arrive(2, 1);
    const score = run.score;
    h.step();
    expect(run.score).toBe(score + 10);
    h.step();
    expect(run.score).toBe(score + 10);
    h.act(() => expect(playerStateOf(0)?.props.score).toBe(run.score));
  });
  it('power pickup grants vulnerability and the duration expires', () => {
    const h = playing();
    arrive(1, 1);
    h.step();
    h.act(() => expect(hasTag(chasers[0], 'maze.vulnerable')).toBe(true));
    expect(run.score).toBe(50);
    h.step(Math.ceil(POWER_SECONDS * 60) + 2);
    h.act(() => expect(hasTag(chasers[0], 'maze.vulnerable')).toBe(false));
  });
  it('refreshes a second power pickup instead of stacking its duration', () => {
    const h = playing();
    arrive(1, 1);
    h.step();
    h.step(180);
    arrive(11, 1);
    h.step();
    h.step(190);
    h.act(() => expect(hasTag(chasers[1], 'maze.vulnerable')).toBe(true));
    h.step(180);
    h.act(() => expect(hasTag(chasers[1], 'maze.vulnerable')).toBe(false));
  });
  it('eats a vulnerable chaser, scores and returns it home without damage', () => {
    const h = playing();
    arrive(5, 3);
    run.pellets[run.cell] = 0;
    run.enemies[0] = run.cell;
    h.act(() => applyEffect(chasers[0], 'lantern.vulnerable'));
    h.step();
    expect(run.score).toBe(200);
    expect(run.returning[0]).toBe(true);
    expect(targetCell(run, 0, 0)).toBe(homes[0]);
    expect(run.lives).toBe(3);
    for (let i = 0; i < 20 && run.returning[0]; i++) {
      run.enemyClock = speed(run).chaserSeconds;
      h.step();
    }
    expect(run.returning[0]).toBe(false);
    expect(run.enemies[0]).toBe(homes[0]);
  });
  it.each([
    [0, cell(3, 3)],
    [1, cell(5, 3)],
    [2, cell(11, 9)],
    [3, cell(1, 1)],
  ])('target rule %i selects its expected cell', (who, expected) => {
    const h = playing();
    arrive(3, 3);
    run.direction = 1;
    run.elapsed = 8;
    h.step();
    expect(run.scatter).toBe(false);
    expect(targetCell(run, who, 0)).toBe(expected);
    run.enemyClock = speed(run).chaserSeconds;
    const before = run.enemies[who];
    h.step();
    expect(run.enemies[who]).not.toBe(before);
  });
  it('switches scatter/chase on the repeating data-table timetable', () => {
    const h = playing();
    h.step();
    expect(run.scatter).toBe(true);
    run.elapsed = 7;
    h.step();
    expect(run.scatter).toBe(false);
    run.elapsed = 27;
    h.step();
    expect(run.scatter).toBe(true);
  });
  it('contact costs exactly one life and resets all positions with READY grace', () => {
    const h = playing();
    run.enemies[0] = run.cell;
    h.step();
    expect(run.lives).toBe(2);
    expect(run.enemies).toEqual(homes);
    expect(h.hud().message).toBe('READY');
    h.step(30);
    expect(run.lives).toBe(2);
  });
  it('detects head-on cell swaps', () => {
    const h = playing();
    arrive(2, 3);
    run.direction = run.buffered = 1;
    run.enemies[0] = cell(3, 3);
    run.scatter = true;
    run.elapsed = 0;
    // The corner target sends the chaser west while the hero moves east.
    run.clock = run.enemyClock = 1;
    h.step();
    expect(run.lives).toBe(2);
  });
  it('clearing the last pellet advances the wave and speeds both sides up', () => {
    const h = playing();
    const previous = speed(run);
    run.pellets.fill(0);
    arrive(2, 1);
    run.pellets[run.cell] = 1;
    run.remaining = 1;
    h.step();
    expect(run.wave).toBe(2);
    expect(run.remaining).toBeGreaterThan(1);
    expect(speed(run).playerSeconds).toBeLessThan(previous.playerSeconds);
    expect(speed(run).chaserSeconds).toBeLessThan(previous.chaserSeconds);
  });
  it('ends at zero lives, retains the record and restarts a fresh run', () => {
    const h = playing();
    h.tell('high:500');
    for (let i = 0; i < 3; i++) {
      run.ready = 0;
      run.enemies[0] = run.cell;
      h.step();
    }
    h.step(2);
    expect(run.phase).toBe('over');
    expect(h.hud().message).toBe('GAME OVER');
    h.act(() => expect(gameState()?.props.rulesState).toBe('ended'));
    h.tell('retry');
    expect(run.phase).toBe('play');
    expect(run.lives).toBe(3);
    expect(run.score).toBe(0);
    expect(run.high).toBe(500);
    expect(run.wave).toBe(1);
    h.step(2);
    h.act(() => expect(gameState()?.props.rulesState).toBe('inProgress'));
  });
});
