import { describe, expect, it, vi } from 'vitest';
import type { GameContext } from '../defineGame';
import { Transform, Velocity } from '../ecs';
import { faceToward } from '../facing';

vi.mock('../facing', () => ({ faceToward: vi.fn<typeof faceToward>() }));
import { createNavGrid } from './navGrid';
import { createCrowd, type Crowd } from './crowd';
import { AgentState, type FlowField, type NavPoint, type NavQuery } from './types';

type Wall = readonly [number, number, number, number];

function fakeNav(walls: readonly Wall[] = []): NavQuery {
  const nav: NavQuery = {
    agentRadius: 0.4,
    isWalkable(x, z) {
      if (x < -10 || x > 10 || z < -10 || z > 10) return false;
      for (const wall of walls) {
        if (x >= wall[0] && x <= wall[2] && z >= wall[1] && z <= wall[3]) return false;
      }
      return true;
    },
    heightAt() {
      return 0;
    },
    findPath(ax, az, bx, bz, out) {
      if (!nav.isWalkable(bx, bz)) return 0;
      out[0] = ax;
      out[1] = 0;
      out[2] = az;
      out[3] = bx;
      out[4] = 0;
      out[5] = bz;
      return 2;
    },
    hasPath(ax, az, bx, bz) {
      return nav.isWalkable(ax, az) && nav.isWalkable(bx, bz);
    },
    lineOfSight(ax, az, bx, bz) {
      for (let t = 0; t <= 100; t += 1) {
        if (!nav.isWalkable(ax + ((bx - ax) * t) / 100, az + ((bz - az) * t) / 100)) return false;
      }
      return true;
    },
    nearestWalkable(x, z, out) {
      out.x = x;
      out.z = z;
      return nav.isWalkable(x, z);
    },
  };
  return nav;
}

function fakeField(goalX: number, goalZ: number, reachable = true): FlowField {
  return {
    setGoal(x, z) {
      goalX = x;
      goalZ = z;
      return true;
    },
    direction(x, z, out) {
      const dx = goalX - x;
      const dz = goalZ - z;
      const distance = Math.sqrt(dx * dx + dz * dz);
      if (!reachable || distance < 0.3) return false;
      out.x = dx / distance;
      out.z = dz / distance;
      return true;
    },
    distance(x, z) {
      return reachable ? Math.sqrt((goalX - x) ** 2 + (goalZ - z) ** 2) : Infinity;
    },
  };
}

const point: NavPoint = { x: 0, z: 0 };
const other: NavPoint = { x: 0, z: 0 };

function add(crowd: Crowd, id: number, x: number, z: number, gx: number, gz: number): void {
  expect(crowd.add(id)).toBe(true);
  crowd.setPosition(id, x, z);
  expect(crowd.moveTo(id, gx, gz)).toBe(true);
}

function simulate(crowd: Crowd, n: number, steps: number, tolerance = 0): number {
  let minimum = Infinity;
  for (let frame = 0; frame < steps; frame += 1) {
    crowd.step(1 / 60);
    for (let i = 0; i < n; i += 1) {
      crowd.position(i, point);
      for (let j = i + 1; j < n; j += 1) {
        crowd.position(j, other);
        const dx = point.x - other.x;
        const dz = point.z - other.z;
        minimum = Math.min(minimum, Math.sqrt(dx * dx + dz * dz));
      }
    }
  }
  expect(minimum).toBeGreaterThanOrEqual(tolerance);
  return minimum;
}

function fifty(): Crowd {
  const crowd = createCrowd(fakeNav(), { maxAgents: 50 });
  for (let i = 0; i < 50; i += 1) {
    const x = -8 + (i % 10) * 1.5;
    const z = -6 + Math.floor(i / 10) * 1.5;
    crowd.add(i);
    crowd.setPosition(i, x, z);
    crowd.moveTo(i, -x, -z);
  }
  return crowd;
}

describe('crowd', () => {
  it('passes head-on on the right and both arrive without overlap', () => {
    const crowd = createCrowd(fakeNav());
    add(crowd, 0, -5, 0, 5, 0);
    add(crowd, 1, 5, 0, -5, 0);
    simulate(crowd, 2, 600, 0.9 * 0.8);
    expect(crowd.state(0)).toBe(AgentState.Arrived);
    expect(crowd.state(1)).toBe(AgentState.Arrived);
  });

  it('four-way crossing arrives without overlap', () => {
    const crowd = createCrowd(fakeNav());
    add(crowd, 0, -5, 0, 5, 0);
    add(crowd, 1, 5, 0, -5, 0);
    add(crowd, 2, 0, -5, 0, 5);
    add(crowd, 3, 0, 5, 0, -5);
    simulate(crowd, 4, 900, 0.9 * 0.8);
    for (let i = 0; i < 4; i += 1) expect(crowd.state(i)).toBe(AgentState.Arrived);
  });

  it('twenty agents gather within three metres without crowding or leaving walkable ground', () => {
    const nav = fakeNav();
    const crowd = createCrowd(nav);
    for (let i = 0; i < 20; i += 1) add(crowd, i, -8 + (i % 5), -5 + Math.floor(i / 5), 6, 4);
    let min = Infinity;
    for (let frame = 0; frame < 1200; frame += 1) {
      crowd.step(1 / 60);
      for (let i = 0; i < 20; i += 1) {
        crowd.position(i, point);
        expect(nav.isWalkable(point.x, point.z)).toBe(true);
        for (let j = i + 1; j < 20; j += 1) {
          crowd.position(j, other);
          min = Math.min(min, Math.sqrt((point.x - other.x) ** 2 + (point.z - other.z) ** 2));
        }
      }
    }
    // Twenty agents squeezing onto one point is the worst case: allow 25% overlap there.
    expect(min).toBeGreaterThanOrEqual(0.75 * 0.8);
    for (let i = 0; i < 20; i += 1) {
      crowd.position(i, point);
      expect(Math.sqrt((point.x - 6) ** 2 + (point.z - 4) ** 2)).toBeLessThan(3);
    }
  });

  it('slides along a wall and never enters it', () => {
    const nav = fakeNav([[0, -10, 1, 3]]);
    const crowd = createCrowd(nav);
    add(crowd, 0, -2, -2, 3, 5);
    let slid = false;
    for (let i = 0; i < 300; i += 1) {
      crowd.step(1 / 60);
      crowd.position(0, point);
      expect(nav.isWalkable(point.x, point.z)).toBe(true);
      if (point.x > -0.1 && point.z > 0) slid = true;
    }
    expect(slid).toBe(true);
  });

  it('follows a field and distinguishes arrival from an unreachable goal', () => {
    const crowd = createCrowd(fakeNav());
    crowd.add(0);
    crowd.setPosition(0, -5, 0);
    crowd.follow(0, fakeField(5, 0));
    for (let i = 0; i < 600; i += 1) crowd.step(1 / 60);
    expect(crowd.state(0)).toBe(AgentState.Arrived);
    crowd.follow(0, fakeField(0, 0, false));
    crowd.step(1 / 60);
    expect(crowd.state(0)).toBe(AgentState.NoPath);
  });

  it('caps speed and decelerates after stop', () => {
    const crowd = createCrowd(fakeNav());
    crowd.add(0, { maxSpeed: 1.2 });
    crowd.moveTo(0, 9, 9);
    for (let i = 0; i < 300; i += 1) {
      crowd.step(1 / 60);
      crowd.velocity(0, point);
      expect(Math.sqrt(point.x ** 2 + point.z ** 2)).toBeLessThanOrEqual(1.2001);
    }
    crowd.stop(0);
    expect(crowd.state(0)).toBe(AgentState.Idle);
    for (let i = 0; i < 300; i += 1) crowd.step(1 / 60);
    crowd.velocity(0, point);
    expect(Math.sqrt(point.x ** 2 + point.z ** 2)).toBeLessThan(0.001);
  });

  it('reuses slots, rejects full and duplicate adds, ignores unknown ids', () => {
    const crowd = createCrowd(fakeNav(), { maxAgents: 2 });
    expect(crowd.add(0)).toBe(true);
    expect(crowd.add(0)).toBe(false);
    expect(crowd.add(1)).toBe(true);
    expect(crowd.add(2)).toBe(false);
    crowd.remove(0);
    crowd.remove(0);
    expect(crowd.has(0)).toBe(false);
    expect(crowd.add(2)).toBe(true);
    expect(crowd.count).toBe(2);
    expect(crowd.state(99)).toBe(AgentState.Idle);
    expect(crowd.position(99, point)).toBe(false);
    expect(crowd.velocity(99, point)).toBe(false);
    expect(crowd.moveTo(99, 0, 0)).toBe(false);
    crowd.follow(99, fakeField(0, 0));
    crowd.stop(99);
    crowd.setPosition(99, 1, 1);
    expect(crowd.moveTo(2, 11, 0)).toBe(false);
    expect(crowd.state(2)).toBe(AgentState.NoPath);
  });

  it('replans at most twice per second and follows handmade corners', () => {
    const nav = fakeNav();
    const findPath = vi.spyOn(nav, 'findPath').mockImplementation((ax, az, bx, bz, out) => {
      out.set([ax, 0, az, -2, 0, 3, bx, 0, bz]);
      return 3;
    });
    const sight = vi.spyOn(nav, 'lineOfSight').mockReturnValue(false);
    const crowd = createCrowd(nav);
    add(crowd, 0, -5, 0, 5, 0);
    for (let i = 0; i < 29; i += 1) crowd.step(1 / 60);
    expect(findPath).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 4; i += 1) crowd.step(1 / 60);
    expect(findPath).toHaveBeenCalledTimes(2);
    expect(sight).toHaveBeenCalledTimes(1);
    sight.mockReturnValue(true);
    for (let i = 0; i < 600; i += 1) crowd.step(1 / 60);
    expect(crowd.state(0)).toBe(AgentState.Arrived);
  });

  it('returns bit-identical Float32 positions across repeated 50-agent runs', () => {
    const first = fifty();
    const second = fifty();
    const a = new Float32Array(100);
    const b = new Float32Array(100);
    for (let frame = 0; frame < 600; frame += 1) {
      first.step(1 / 60);
      second.step(1 / 60);
    }
    for (let i = 0; i < 50; i += 1) {
      first.position(i, point);
      a[i * 2] = point.x;
      a[i * 2 + 1] = point.z;
      second.position(i, point);
      b[i * 2] = point.x;
      b[i * 2 + 1] = point.z;
    }
    expect(new Uint32Array(a.buffer)).toEqual(new Uint32Array(b.buffer));
  });

  it('steps 50 agents without measurable heap growth', () => {
    const crowd = fifty();
    const env = globalThis as unknown as {
      gc?: () => void;
      process: { memoryUsage(): { heapUsed: number } };
    };
    const heap = (): number => {
      env.gc?.();
      return env.process.memoryUsage().heapUsed;
    };
    for (let i = 0; i < 2000; i += 1) crowd.step(1 / 60);
    const growth: number[] = [];
    for (let w = 0; w < 5; w += 1) {
      const before = heap();
      for (let i = 0; i < 2000; i += 1) crowd.step(1 / 60);
      growth.push(heap() - before);
    }
    growth.sort((a, b) => a - b);
    expect(growth[2]).toBeLessThan(100000);
  });

  it('reads Transform and applies one character command per live agent', () => {
    const crowd = createCrowd(fakeNav());
    add(crowd, 0, -5, 0, 5, 0);
    add(crowd, 1, 5, 0, -5, 0);
    Transform.x[0] = -4;
    Transform.z[0] = 1;
    Transform.x[1] = 4;
    Transform.z[1] = -1;
    const moveCharacter = vi.fn<GameContext['physics']['moveCharacter']>();
    const ctx = { dt: 1 / 60, physics: { moveCharacter } } as unknown as GameContext;
    crowd.update(ctx);
    expect(moveCharacter).toHaveBeenCalledTimes(2);
    for (let i = 0; i < 2; i += 1) {
      crowd.velocity(i, point);
      expect(moveCharacter).toHaveBeenNthCalledWith(i + 1, i, point.x, 0, point.z);
    }
    crowd.position(0, point);
    expect(point.x).toBeGreaterThan(-4);
    expect(point.z).toBeLessThan(1);
    expect(faceToward).toHaveBeenCalledWith(
      0,
      expect.objectContaining({ x: expect.any(Number) as number, z: expect.any(Number) as number }),
    );
  });

  it('applies velocity mode without overwriting vertical velocity', () => {
    const crowd = createCrowd(fakeNav(), { move: 'velocity', face: false });
    add(crowd, 0, 0, 0, 5, 0);
    Transform.x[0] = 0;
    Transform.z[0] = 0;
    Velocity.y[0] = 7;
    const moveCharacter = vi.fn<GameContext['physics']['moveCharacter']>();
    crowd.update({ dt: 1 / 60, physics: { moveCharacter } } as unknown as GameContext);
    crowd.velocity(0, point);
    expect(Velocity.x[0]).toBe(point.x);
    expect(Velocity.z[0]).toBe(point.z);
    expect(Velocity.y[0]).toBe(7);
    expect(moveCharacter).not.toHaveBeenCalled();
  });
  it('resumes a field agent once an edit reopens the way', () => {
    const nav = createNavGrid({ min: [-10, -10], max: [10, 10], cellSize: 0.5, agentRadius: 0.35 });
    nav.buildFlat();
    const field = nav.createFlowField();
    field.setGoal(8, 0);
    const wall = nav.addObstacle(0, 0, 0.5, 10);
    const crowd = createCrowd(nav);
    crowd.add(0);
    crowd.setPosition(0, -8, 0);
    crowd.follow(0, field);
    crowd.step(1 / 60);
    expect(crowd.state(0)).toBe(AgentState.NoPath);
    nav.removeObstacle(wall);
    for (let i = 0; i < 600; i += 1) crowd.step(1 / 60);
    expect(crowd.state(0)).toBe(AgentState.Arrived);
  });
});
