import { describe, expect, it } from 'vitest';
import type { CameraState } from '../types';

import { projectToScreen, rayFromCamera, rayToGround } from './projection';
import type { ScreenPoint, ScreenRay } from './types';

function makeCameraState(): CameraState {
  return {
    mode: 'first-person',
    projection: 'perspective',
    position: { x: 0, y: 1.7, z: 5 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    fovYDeg: 75,
    near: 0.1,
    far: 1000,
    armLength: 0,
    offset: { x: 0, y: 0, z: 0 },
  };
}

const view = { width: 800, height: 400 };
const makeRay = (): ScreenRay => ({
  origin: { x: 0, y: 0, z: 0 },
  direction: { x: 0, y: 0, z: 0 },
});
const makeScreen = (): ScreenPoint => ({ x: 0, y: 0, depth: 0, visible: false });

describe('screen projection', () => {
  it('centre is forward and corners match vertical FOV and aspect', () => {
    const c = makeCameraState();
    c.fovYDeg = 90;
    const ray = makeRay();
    expect(rayFromCamera(c, view, 400, 200, ray)).toBe(true);
    expect(ray.direction).toEqual({ x: 0, y: 0, z: -1 });
    for (const [x, y, dx, dy] of [
      [0, 0, -2, 1],
      [800, 0, 2, 1],
      [0, 400, -2, -1],
      [800, 400, 2, -1],
    ]) {
      expect(rayFromCamera(c, view, x, y, ray)).toBe(true);
      expect(ray.direction.x / -ray.direction.z).toBeCloseTo(dx);
      expect(ray.direction.y / -ray.direction.z).toBeCloseTo(dy);
      expect(Math.hypot(ray.direction.x, ray.direction.y, ray.direction.z)).toBeCloseTo(1);
    }
  });
  it('lookAt and quaternion agree, including roll from rotation', () => {
    const c = makeCameraState();
    c.position = { x: 0, y: 0, z: 0 };
    c.rotation = { x: 0, y: Math.sin(Math.PI / 4), z: 0, w: Math.cos(Math.PI / 4) };
    const rotation = makeRay(),
      target = makeRay();
    rayFromCamera(c, view, 100, 90, rotation);
    c.target = { x: -1, y: 0, z: 0 };
    rayFromCamera(c, view, 100, 90, target);
    expect(target.direction.x).toBeCloseTo(rotation.direction.x);
    expect(target.direction.y).toBeCloseTo(rotation.direction.y);
    expect(target.direction.z).toBeCloseTo(rotation.direction.z);
    c.target = undefined;
    c.rotation = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 };
    rayFromCamera(c, view, 800, 200, rotation);
    expect(rotation.direction.x).toBeCloseTo(0);
    expect(rotation.direction.y).toBeGreaterThan(0);
  });
  it.each(['perspective', 'orthographic'] as const)(
    'round trips %s, with third person eye approximation',
    (projection) => {
      const c = makeCameraState();
      c.projection = projection;
      c.mode = 'third-person';
      c.follow = 1;
      c.armLength = 4;
      const ray = makeRay(),
        screen = makeScreen();
      for (const [x, y] of [
        [400, 200],
        [50, 30],
        [790, 390],
      ]) {
        expect(rayFromCamera(c, view, x, y, ray)).toBe(true);
        const point = {
          x: ray.origin.x + ray.direction.x * 10,
          y: ray.origin.y + ray.direction.y * 10,
          z: ray.origin.z + ray.direction.z * 10,
        };
        expect(projectToScreen(c, view, point, screen)).toBe(true);
        expect(screen.x).toBeCloseTo(x);
        expect(screen.y).toBeCloseTo(y);
        expect(screen.visible).toBe(true);
      }
      expect(ray.origin.z).toBe(9);
    },
  );
  it('orthographic rays are parallel and FOV independent', () => {
    const c = makeCameraState();
    c.projection = 'orthographic';
    c.armLength = 3;
    c.fovYDeg = NaN;
    const a = makeRay(),
      b = makeRay();
    expect(rayFromCamera(c, view, 0, 0, a)).toBe(true);
    expect(rayFromCamera(c, view, 800, 400, b)).toBe(true);
    expect(a.direction).toEqual(b.direction);
    expect(a.origin.x).toBe(-6);
    expect(b.origin.x).toBe(6);
    expect(a.origin.y - b.origin.y).toBe(6);
  });
  it('reports behind/outside points and axis depth', () => {
    const c = makeCameraState(),
      screen = makeScreen();
    expect(projectToScreen(c, view, { x: 0, y: c.position.y, z: 6 }, screen)).toBe(true);
    expect(screen.depth).toBe(-1);
    expect(screen.visible).toBe(false);
    projectToScreen(c, view, { x: 1000, y: 0, z: 0 }, screen);
    expect(screen.visible).toBe(false);
    expect(projectToScreen(c, view, c.position, screen)).toBe(false);
  });
  it('rejects invalid camera, viewport and coordinates', () => {
    const c = makeCameraState(),
      ray = makeRay();
    expect(rayFromCamera(c, { width: 0, height: 4 }, 0, 0, ray)).toBe(false);
    expect(rayFromCamera(c, view, NaN, 0, ray)).toBe(false);
    c.fovYDeg = 180;
    expect(rayFromCamera(c, view, 0, 0, ray)).toBe(false);
    c.fovYDeg = 60;
    c.rotation.w = 0;
    expect(rayFromCamera(c, view, 0, 0, ray)).toBe(false);
    c.target = c.position;
    expect(rayFromCamera(c, view, 0, 0, ray)).toBe(false);
  });
  it('supports vertical lookAt using the host world-up perturbation', () => {
    const c = makeCameraState();
    c.target = { x: 0, y: 10, z: 5 };
    const ray = makeRay();
    expect(rayFromCamera(c, view, 400, 200, ray)).toBe(true);
    expect(ray.direction.y).toBeCloseTo(1);
  });
  it('intersects ground, rejects parallel or backward intersections, supports aliased out', () => {
    const ray = makeRay();
    ray.origin.y = 4;
    ray.direction = { x: 1, y: -1, z: 2 };
    const out = { x: 0, y: 0, z: 0 };
    expect(rayToGround(ray, 0, out)).toBe(true);
    expect(out).toEqual({ x: 4, y: 0, z: 8 });
    expect(rayToGround(ray, 5, out)).toBe(false);
    ray.direction.y = 0;
    expect(rayToGround(ray, 0, out)).toBe(false);
    ray.direction.y = -1;
    expect(rayToGround(ray, 0, ray.origin)).toBe(true);
    expect(ray.origin).toEqual({ x: 4, y: 0, z: 8 });
  });
});
