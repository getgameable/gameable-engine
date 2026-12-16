import { describe, expect, it } from 'vitest';

import { assess, type JumpCheck } from './assess';
import { apex, carry, jumpSpeedFor, MoveStats } from './jumps';
import { CELL, LevelMap } from './levelmap';
import { Route } from './route';
import { ACTION_SIZE, HEAD } from './schema';
import { summarise } from './summary';
import { createPlayerState } from './track';
import { boxWorld } from '../testing/boxWorld';

describe('the jump envelope', () => {
  it('carries a running jump much further than a walking one onto a ledge 0.8 m up', () => {
    // Coin Run: jump speed 6 m/s, gravity 9.81, walk 1.6 m/s, run 4 m/s.
    expect(carry(0.8, 4, 6, 9.81)).toBeCloseTo(4.27, 1);
    expect(carry(0.8, 1.6, 6, 9.81)).toBeCloseTo(1.71, 1);
    expect(carry(0, 4, 6, 9.81)).toBeCloseTo(4.89, 1);
    // Higher than the jump rises: out of reach.
    expect(apex(6, 9.81)).toBeCloseTo(1.83, 2);
    expect(carry(2, 4, 6, 9.81)).toBe(0);
  });

  it('uses the apex speed for a short rise and for no distance across', () => {
    const top = Math.sqrt(2 * 9.81);
    expect(jumpSpeedFor(0.5, 1, 4, 9.81, 0.3)).toBeCloseTo(top, 2);
    expect(jumpSpeedFor(0, 1, 4, 9.81, 0.3)).toBeCloseTo(top, 2);
    expect(jumpSpeedFor(-1, 1, 4, 9.81)).toBeCloseTo(top, 2);
    expect(jumpSpeedFor(0, -1, 4, 9.81)).toBe(0);
  });

  it('solves the jump speed that leaves a jump the margin asked for', () => {
    const v = jumpSpeedFor(2.6, 0.8, 4, 9.81, 0.3);
    // With that jump speed, the run carries the gap with 30 % to spare.
    expect(2.6 / carry(0.8, 4, v, 9.81)).toBeCloseTo(0.7, 2);
    expect(jumpSpeedFor(2.6, 0.8, 4, 9.81, 0.3)).toBeLessThan(6);
  });
});

describe('MoveStats', () => {
  it('measures the run, the jump speed and gravity from a jump', () => {
    const moves = new MoveStats();
    const player = createPlayerState();
    const action = new Uint8Array(ACTION_SIZE);
    action[HEAD.sprint] = 1;
    const dt = 1 / 60;
    Object.assign(player, { found: true, grounded: true, vx: 0, vz: -4, vy: 0 });
    for (let i = 0; i < 10; i += 1) moves.step(player, action, dt);
    // Off the ground at 6 m/s up, under 9.81.
    let vy = 6;
    player.grounded = false;
    for (let i = 0; i < 60; i += 1) {
      player.vy = vy;
      moves.step(player, action, dt);
      vy -= 9.81 * dt;
    }
    expect(moves.known).toBe(true);
    expect(moves.movement.runSpeed).toBeCloseTo(4, 3);
    expect(moves.movement.jumpSpeed).toBeCloseTo(6, 3);
    expect(moves.movement.gravity).toBeCloseTo(9.81, 1);
    expect(moves.movement.walkSpeed).toBe(0);
  });
});

describe('the route with the envelope', () => {
  // A 2 m gap onto a platform 0.8 m up, then the goal.
  const boxes = [
    { x: [-2, 2] as [number, number], z: [-1, 4] as [number, number], top: 12 },
    { x: [-2, 2] as [number, number], z: [-7, -3] as [number, number], top: 12.8 },
  ];
  const map = new LevelMap();
  map.scan(boxWorld(boxes), { x: 0, y: 12.9, z: 2 }, { x: 0, y: 13, z: -5 }, 8, 0, 12);

  it('plans the jump a run reaches and refuses the one only a walk would try', () => {
    expect(map.kind[map.cellAt(0, -5)]).toBe(CELL.stand);
    const run = new Route();
    const runAt = (rise: number) => carry(rise, 4, 6, 9.81) * 0.9;
    run.build(map, 0, -5, { carry: runAt(-4), rise: 1.6, carryAt: runAt });
    expect(Number.isFinite(run.distanceAt(map, 0, 2))).toBe(true);
    expect(run.jumpsFrom(map, 0, 2)).toHaveLength(1);
    const walk = new Route();
    const walkAt = (rise: number) => carry(rise, 1.6, 6, 9.81) * 0.9;
    walk.build(map, 0, -5, { carry: walkAt(-4), rise: 1.6, carryAt: walkAt });
    expect(walk.distanceAt(map, 0, 2)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('the route and a moving platform', () => {
  // A 2 m gap a ferry (body 9) bridges at the moment of the scan.
  const boxes = [
    { x: [-2, 2] as [number, number], z: [4, 10] as [number, number], top: 12 },
    { x: [-1, 1] as [number, number], z: [2.05, 3.95] as [number, number], top: 12, body: 9 },
    { x: [-2, 2] as [number, number], z: [-4, 2] as [number, number], top: 12 },
  ];
  const at = (rise: number) => carry(rise, 4, 6, 9.81) * 0.9;
  const plan = (moves: (body: number) => boolean) => {
    const map = new LevelMap();
    map.scan(
      boxWorld(boxes),
      { x: 0, y: 12.9, z: 8 },
      { x: 0, y: 13, z: -2 },
      8,
      0,
      12,
      undefined,
      moves,
    );
    const route = new Route();
    route.build(map, 0, -2, { carry: at(-4), rise: 1.6, carryAt: at });
    return { map, route };
  };

  it('walks over a platform no one has seen move', () => {
    const { map, route } = plan(() => false);
    expect(route.jumpsFrom(map, 0, 8)).toHaveLength(0);
  });

  it('jumps the gap rather than count on a platform seen to move', () => {
    const { map, route } = plan((body) => body === 9);
    expect(map.moving[map.cellAt(0, 3)]).toBe(1);
    expect(route.jumpsFrom(map, 0, 8)).toHaveLength(1);
  });
});

describe('assess with jumps', () => {
  const level = summarise({
    kind: 'pilot',
    hz: 60,
    steps: 1200,
    events: [{ step: 0, kind: 'goal', value: 0, x: 0, y: 13, z: -5, note: '', game: true }],
  });
  const jump = (over: Partial<JumpCheck>): JumpCheck => ({
    from: { x: 0, y: 12, z: -1 },
    across: 2.6,
    rise: 0.8,
    walkCarry: 1.71,
    runCarry: 4.27,
    needs: 'run',
    margin: 0.39,
    jumpSpeedForMargin: 5.2,
    acrossForMargin: 2.99,
    ...over,
  });

  it('says a level is impossible by physics when a jump on its route is out of reach, with the fix', () => {
    const verdict = assess(
      [{ player: 'pilot', summary: level }],
      [jump({ needs: 'out of reach', margin: 0, across: 5, runCarry: 4.27 })],
    );
    expect(verdict.possible).toBe('no');
    expect(verdict.levels[0]?.physics).toBe('a jump out of reach');
    expect(
      verdict.findings.some(
        (f) => f.startsWith('Jump out of reach') && f.includes('2.99 m') && f.includes('5.2 m/s'),
      ),
    ).toBe(true);
  });

  it('says every jump is within reach, and which need a run', () => {
    const verdict = assess([{ player: 'pilot', summary: level }], [jump({})]);
    expect(verdict.levels[0]?.physics).toBe('every jump within reach');
    expect(verdict.possible).toBe('unknown');
    expect(verdict.findings.some((f) => f.includes('need a running jump'))).toBe(true);
    // Walking never seen: nothing said about a walk falling short.
    const unseen = assess([{ player: 'pilot', summary: level }], [jump({ walkCarry: 0 })]);
    expect(unseen.findings.some((f) => f.includes('need a running jump'))).toBe(false);
    const tight = assess([{ player: 'pilot', summary: level }], [jump({ margin: 0.05 })]);
    expect(tight.findings.some((f) => f.startsWith('Tight jump'))).toBe(true);
  });
});
