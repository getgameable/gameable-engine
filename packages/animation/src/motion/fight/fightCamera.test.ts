/**
 * The fight camera: between the two from the side, pulled back as they part, raised when one flies, inside the
 * ropes, out to the wide shot and back, the shake dying away.
 */
import { PerspectiveCamera } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { FightCamera, type Ring, type Subject } from './fightCamera';

const SIDES = 8;
const ring3d: Ring = {
  space: '3d',
  half: 5,
  ropeLine: 4.25,
  sides: SIDES,
  sideNormal: (k) => {
    const a = (Math.PI / SIDES) * 2 * k;
    return [Math.cos(a), Math.sin(a)];
  },
};
const ring2d: Ring = { ...ring3d, space: '2d' };

function fighter(x: number, over: Partial<Subject> = {}): Subject {
  return { x, depth: 0, y: 0, facing: x < 0 ? 1 : -1, ko: false, scale: 1, headY: 1.65, lift: 0, ...over };
}

function fixed(): () => number {
  return () => 0.5;
}

describe('the fight camera', () => {
  it('sits between the two from the side, further back as they part, higher as one flies', () => {
    const cam = new PerspectiveCamera(30, 16 / 9, 0.1, 80);
    const fc = new FightCamera(ring2d, fixed());
    fc.update(cam, fighter(-1), fighter(1), 1 / 60, true);
    expect(Math.abs(cam.position.x)).toBeLessThan(0.1);
    expect(cam.position.z).toBeGreaterThan(3);
    const near = cam.position.z;
    fc.update(cam, fighter(-3), fighter(3), 1 / 60, true);
    expect(cam.position.z).toBeGreaterThan(near + 1);
    const low = cam.position.y;
    fc.update(cam, fighter(-3, { y: 1.5, lift: 1.5 }), fighter(3), 1 / 60, true);
    expect(cam.position.y).toBeGreaterThan(low + 0.3);
  });

  it('stays inside the ropes in 3D, and the shake dies away', () => {
    const cam = new PerspectiveCamera(80, 16 / 9, 0.1, 80);
    const fc = new FightCamera(ring3d, fixed());
    // the fighters at the far rope: the camera, behind them, is held inside the ring
    fc.update(cam, fighter(-0.5, { depth: 3.6 }), fighter(0.5, { depth: 3.6 }), 1 / 60, true);
    for (let k = 0; k < SIDES; k += 1) {
      const [nx, nz] = ring3d.sideNormal(k);
      expect(cam.position.x * nx + cam.position.z * nz).toBeLessThanOrEqual(ring3d.ropeLine + 1e-6);
    }
    fc.shake(0.1);
    const shaken = cam.position.clone();
    fc.update(cam, fighter(-1), fighter(1), 1 / 60, true);
    for (let i = 0; i < 120; i += 1) fc.update(cam, fighter(-1), fighter(1), 1 / 60);
    const settled = cam.position.clone();
    fc.update(cam, fighter(-1), fighter(1), 1 / 60);
    // with the shake gone and the random fixed, only the slow drift moves it
    expect(cam.position.distanceTo(settled)).toBeLessThan(0.01);
    expect(Number.isFinite(shaken.x)).toBe(true);
  });

  it('glides out to the wide shot on a knockdown and back in', () => {
    const cam = new PerspectiveCamera(80, 16 / 9, 0.1, 80);
    const fc = new FightCamera(ring3d, fixed());
    const a = fighter(-1),
      b = fighter(1);
    fc.update(cam, a, b, 1 / 60, true);
    const nearD = Math.hypot(cam.position.x, cam.position.z);
    fc.wideFor(1);
    for (let i = 0; i < 60; i += 1) fc.update(cam, a, b, 1 / 60);
    const wideD = Math.hypot(cam.position.x, cam.position.z);
    expect(wideD).toBeGreaterThan(nearD + 1);
    // the wide shot's own lens (64 degrees), narrower than the 3D fight's 80
    expect(cam.fov).toBeLessThan(70);
    for (let i = 0; i < 240; i += 1) fc.update(cam, a, b, 1 / 60);
    expect(Math.hypot(cam.position.x, cam.position.z)).toBeLessThan(wideD - 1);
  });
});
