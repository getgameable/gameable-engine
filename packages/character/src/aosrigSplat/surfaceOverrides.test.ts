import { describe, expect, it } from 'vitest';
import { SurfaceOverrides, type EyeShear } from './surfaceOverrides.js';

const frame = (): EyeShear => ({
  left: { centre: [0, 0, 0], radius: 1, shear: [0.5, 0, 0] },
  right: { centre: [3, 0, 0], radius: 0.5, shear: [0, 0.2, 0] },
  fade: [1, 1.35],
});

describe('setJointAffines input contract', () => {
  it('starts off, maps names to slots, copies rows unchanged and clears missing joints', () => {
    const surface = new SurfaceOverrides(['Root', 'Hips', 'Head'], 5);
    expect(surface.data.every((v) => v === 0)).toBe(true);
    const input = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    surface.setJointAffines(['Head'], input);
    expect(surface.data[0]).toBe(1);
    expect(surface.data.slice(44, 56)).toEqual(input);
    input.fill(0);
    expect(surface.data[44]).toBe(1);
    surface.setJointAffines(['Hips'], new Float32Array(12).fill(0.25));
    expect(surface.data.slice(44, 56)).toEqual(new Float32Array(12));
    surface.setJointAffines([], null);
    expect(surface.data.every((v) => v === 0)).toBe(true);
  });

  it('takes the original shader branch for identity and does not clear eye inputs', () => {
    const surface = new SurfaceOverrides(['Root']);
    surface.setEyeShear(frame());
    const eyes = surface.data.slice(1, 20);
    surface.setJointAffines(['Root'], new Float32Array(12));
    expect(surface.data[0]).toBe(0);
    expect(surface.data.slice(1, 20)).toEqual(eyes);
    surface.setJointAffines([], null);
    expect(surface.data.slice(1, 20)).toEqual(eyes);
  });

  it('rejects invalid frames atomically', () => {
    const surface = new SurfaceOverrides(['Root', 'Hips']);
    surface.setJointAffines(['Root'], new Float32Array(12).fill(0.1));
    const previous = surface.data.slice();
    for (const [names, values] of [
      [['missing'], new Float32Array(12)],
      [['Root', 'Root'], new Float32Array(24)],
      [['Root'], new Float32Array(11)],
      [['Root'], new Float32Array(12).fill(NaN)],
      [['Root'], new Float32Array(12).fill(Infinity)],
    ] as const) {
      expect(() => {
        surface.setJointAffines(names, values);
      }).toThrow(/setJointAffines/);
      expect(surface.data).toEqual(previous);
    }
  });
});

describe('setEyeShear input contract', () => {
  it('copies calibrated eye centres, effective radii, vectors and fade unchanged', () => {
    const surface = new SurfaceOverrides(['Root']);
    const value = frame();
    surface.setEyeShear(value);
    expect(Array.from(surface.data.slice(0, 20))).toEqual(
      Array.from(
        new Float32Array([0, 1, 1, 1.35, 0, 0, 0, 1, 3, 0, 0, 0.5, 0.5, 0, 0, 0, 0, 0.2, 0, 0]),
      ),
    );
    Reflect.set(value.left.centre, 0, 100);
    expect(surface.data[4]).toBe(0);
    surface.setEyeShear(null);
    expect(surface.data.every((v) => v === 0)).toBe(true);
    expect(surface.eyeShearSet).toBe(false);
  });

  it('keeps identity on the original shader branch and preserves affine inputs on clear', () => {
    const surface = new SurfaceOverrides(['Root']);
    surface.setJointAffines(['Root'], new Float32Array(12).fill(0.1));
    const affine = surface.data.slice(20);
    const zero = frame();
    surface.setEyeShear({
      ...zero,
      left: { ...zero.left, shear: [0, 0, 0] },
      right: { ...zero.right, shear: [0, 0, 0] },
    });
    expect(surface.data[1]).toBe(0);
    expect(surface.eyeShearSet).toBe(true);
    expect(surface.data[0]).toBe(1);
    surface.setEyeShear(null);
    expect(surface.data.slice(20)).toEqual(affine);
    expect(surface.data[0]).toBe(1);
  });

  it('validates before mutating a held frame', () => {
    const surface = new SurfaceOverrides(['Root']);
    surface.setEyeShear(frame());
    const previous = surface.data.slice();
    for (const value of [
      { ...frame(), fade: [1, 1] as const },
      { ...frame(), fade: [NaN, 2] as const },
      { ...frame(), left: { ...frame().left, radius: 0 } },
      { ...frame(), left: { ...frame().left, radius: 1e-100 } },
      { ...frame(), right: { ...frame().right, centre: [1e100, 0, 0] as const } },
      { ...frame(), left: { ...frame().left, shear: [0, NaN, 0] as const } },
      { ...frame(), right: { ...frame().right, centre: [Infinity, 0, 0] as const } },
    ]) {
      expect(() => {
        surface.setEyeShear(value);
      }).toThrow(/setEyeShear/);
      expect(surface.data).toEqual(previous);
      expect(surface.eyeShearSet).toBe(true);
    }
  });
});
