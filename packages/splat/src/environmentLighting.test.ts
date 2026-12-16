import {
  AmbientLight,
  DirectionalLight,
  Group,
  HemisphereLight,
  PointLight,
  RectAreaLight,
  SpotLight,
  Vector3,
} from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { AnimatedGaussianSplat } from './three-fork/AnimatedGaussianSplat.js';
import type { SplatEnvironmentLighting } from './three-fork/AnimatedGaussianSplat.js';

const white = {
  radianceSH: [
    [3.544908, 3.544908, 3.544908],
    ...Array.from({ length: 8 }, () => [0, 0, 0] as const),
  ],
} satisfies SplatEnvironmentLighting;
/** No probe light at all: the host lights alone. */
const dark = {
  radianceSH: Array.from({ length: 9 }, () => [0, 0, 0] as const),
} satisfies SplatEnvironmentLighting;
describe('optional Gaussian environment lighting', () => {
  it('changes the surrounding light live, with no rebuild (edit 44)', () => {
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    expect(() => {
      splat.setEnvironmentProbe(white.radianceSH);
    }).toThrow(/setEnvironmentLighting first/);
    splat.setEnvironmentLighting(white);
    const shader = splat.material.vertexNode;
    const version = splat.material.version;
    const probe = Array.from({ length: 9 }, (_, i) => [i, i * 2, i * 3] as const);
    splat.setEnvironmentProbe(probe);
    const sh = (
      splat as unknown as {
        _buffers: { environmentLighting: { radianceSH: { value: Vector3 }[] } };
      }
    )._buffers.environmentLighting.radianceSH;
    expect(sh.map((u) => u.value.toArray())).toEqual(probe.map((c) => [...c]));
    expect(splat.material.vertexNode).toBe(shader);
    expect(splat.material.version).toBe(version);
    // Eight triples, or a non-finite number: refused, and the light kept.
    expect(() => {
      splat.setEnvironmentProbe(probe.slice(0, 8));
    }).toThrow(RangeError);
    expect(() => {
      splat.setEnvironmentProbe([[NaN, 0, 0], ...probe.slice(1)]);
    }).toThrow(RangeError);
    expect(sh[0].value.toArray()).toEqual([0, 0, 0]);
    splat.dispose();
  });

  it('replaces the shader without adding storage or changing Gaussian coverage and restores it', () => {
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    const original = splat.material.vertexNode;
    const storage = [...splat.storageAttributes()];
    splat.setEnvironmentLighting(white);
    expect(splat.material.vertexNode).not.toBe(original);
    expect([...splat.storageAttributes()]).toEqual(storage);
    expect(splat.material.transparent).toBe(true);
    expect(splat.material.depthWrite).toBe(false);
    const lit = splat.material.vertexNode;
    splat.setEnvironmentLighting(null);
    expect(splat.material.vertexNode).not.toBe(lit);
    expect([...splat.storageAttributes()]).toEqual(storage);
    splat.dispose();
  });
  it('keeps live point light updates independent of material rebuilds and storage', () => {
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    const light = new PointLight(0xffbd78, 2.6, 3.4);
    const storage = [...splat.storageAttributes()];
    splat.setEnvironmentLighting({ ...white, pointLights: [light], twoSided: true });
    const shader = splat.material.vertexNode;
    // Exercise the render callbacks without needing a GPU. These are the actual uniforms
    // captured by the material graph, not a second lighting implementation.
    type LiveUniform<T> = { value: T; update(frame: object): void };
    const state = (
      splat as unknown as {
        _buffers: {
          environmentLighting: {
            pointLights: {
              position: LiveUniform<Vector3>;
              color: LiveUniform<Vector3>;
              distance: LiveUniform<number>;
              decay: LiveUniform<number>;
            }[];
          };
        };
      }
    )._buffers.environmentLighting.pointLights[0];
    const group = new Group();
    group.position.x = 5;
    group.add(light);
    const positionValue = state.position.value;
    const colorValue = state.color.value;
    light.position.set(2, 3, 4);
    light.intensity = 0.5;
    light.distance = 7;
    light.decay = 1;
    state.position.update({});
    state.color.update({});
    state.distance.update({});
    state.decay.update({});
    expect(state.position.value.toArray()).toEqual([7, 3, 4]);
    expect(state.color.value.x).toBeCloseTo(light.color.r * 0.5);
    expect(state.distance.value).toBe(7);
    expect(state.decay.value).toBe(1);
    light.visible = false;
    state.color.update({});
    expect(state.color.value.toArray()).toEqual([0, 0, 0]);
    expect(state.color.value).toBe(colorValue);
    expect(state.position.value).toBe(positionValue);
    expect(splat.material.vertexNode).toBe(shader);
    expect([...splat.storageAttributes()]).toEqual(storage);
    splat.setEnvironmentLighting(null);
    expect(splat.material.vertexNode).not.toBe(shader);
    splat.dispose();
    light.dispose();
  });
  it('keeps a far light live: its direction and colour are uniforms, never a rebuild', () => {
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    const sun = new DirectionalLight(0xffffff, 2);
    const storage = [...splat.storageAttributes()];
    splat.setEnvironmentLighting({ ...white, directionalLights: [sun], wrap: 0.3 });
    const shader = splat.material.vertexNode;
    type LiveUniform<T> = { value: T; update(frame: object): void };
    const state = (
      splat as unknown as {
        _buffers: {
          environmentLighting: {
            wrap: { value: number };
            directionalLights: { direction: LiveUniform<Vector3>; color: LiveUniform<Vector3> }[];
          };
        };
      }
    )._buffers.environmentLighting;
    expect(state.wrap.value).toBe(0.3);
    const light = state.directionalLights[0];
    // Toward the light: from the target to the light's own place, in the world.
    sun.position.set(0, 10, 0);
    sun.target.position.set(0, 0, 0);
    sun.updateMatrixWorld(true);
    sun.target.updateMatrixWorld(true);
    light.direction.update({});
    light.color.update({});
    expect(light.direction.value.toArray()).toEqual([0, 1, 0]);
    expect(light.color.value.toArray()).toEqual([2, 2, 2]);
    sun.position.set(3, 0, 4);
    sun.updateMatrixWorld(true);
    sun.intensity = 0.5;
    light.direction.update({});
    light.color.update({});
    expect(light.direction.value.x).toBeCloseTo(0.6);
    expect(light.direction.value.z).toBeCloseTo(0.8);
    expect(light.color.value.x).toBeCloseTo(0.5);
    sun.visible = false;
    light.color.update({});
    expect(light.color.value.toArray()).toEqual([0, 0, 0]);
    expect(splat.material.vertexNode).toBe(shader);
    expect([...splat.storageAttributes()]).toEqual(storage);
    splat.dispose();
    sun.dispose();
  });
  it('rejects malformed probes and weights before changing a working shader', () => {
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    for (const invalid of [
      { radianceSH: [] },
      { ...white, radianceSH: [[NaN, 0, 0], ...white.radianceSH.slice(1)] },
      { ...white, emissionWeight: -1 },
      { ...white, diffuseWeight: Infinity },
      { ...white, normalOrigin: [0, NaN, 0] },
      { ...white, inputColorSpace: 'unknown' },
      { ...white, pointLights: [{}] },
      { ...white, pointLights: Array.from({ length: 17 }, () => new PointLight()) },
      { ...white, twoSided: 'yes' },
      { ...white, pointLightSoftness: 0 },
      { ...white, pointLightSoftness: NaN },
      { ...white, directionalLights: [{}] },
      { ...white, directionalLights: Array.from({ length: 5 }, () => new DirectionalLight()) },
      { ...white, wrap: 1.5 },
      { ...white, wrap: NaN },
      { ...white, debug: 'albedo' },
      { ...white, spotLights: [new PointLight()] },
      { ...white, spotLights: Array.from({ length: 5 }, () => new SpotLight()) },
      { ...white, hemisphereLights: [new RectAreaLight()] },
      { ...white, hemisphereLights: Array.from({ length: 5 }, () => new HemisphereLight()) },
      { ...white, ambientLights: [{ isAmbientLight: false }] },
      { ...white, ambientLights: new AmbientLight() },
      { ...white, ambientLights: Array.from({ length: 5 }, () => new AmbientLight()) },
    ]) {
      const original = splat.material.vertexNode;
      expect(() => {
        splat.setEnvironmentLighting(invalid as SplatEnvironmentLighting);
      }).toThrow(RangeError);
      expect(splat.material.vertexNode).toBe(original);
    }
    splat.dispose();
  });
  it("reads a spot light's place, aim and cone as three does, live", () => {
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    const spot = new SpotLight(0xffffff, 5, 8, Math.PI / 4, 0.5, 2);
    spot.position.set(0, 4, 0);
    splat.setEnvironmentLighting({ ...dark, spotLights: [spot] });
    const shader = splat.material.vertexNode;
    const [state] = lightsOf(splat, 'spotLights');
    const direction = vec(state, 'direction');
    refresh(state);
    expect(num(state, 'coneCos')).toBeCloseTo(Math.cos(Math.PI / 4));
    expect(num(state, 'penumbraCos')).toBeCloseTo(Math.cos(Math.PI / 8));
    expect(vec(state, 'position').toArray()).toEqual([0, 4, 0]);
    expect(direction.toArray()).toEqual([0, 1, 0]);
    expect(num(state, 'distance')).toBe(8);
    expect(num(state, 'decay')).toBe(2);
    expect(vec(state, 'color').toArray()).toEqual([5, 5, 5]);
    spot.angle = Math.PI / 6;
    spot.penumbra = 0;
    spot.target.position.set(4, 4, 0);
    spot.visible = false;
    refresh(state);
    expect(num(state, 'coneCos')).toBeCloseTo(Math.cos(Math.PI / 6));
    expect(num(state, 'penumbraCos')).toBeCloseTo(Math.cos(Math.PI / 6));
    expect(vec(state, 'direction')).toBe(direction);
    expect(direction.x).toBeCloseTo(-1);
    expect(vec(state, 'color').toArray()).toEqual([0, 0, 0]);
    expect(splat.material.vertexNode).toBe(shader);
    splat.dispose();
  });
  it('lights from a sky and a fill alone, with a dark probe and no new storage', () => {
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    const storage = [...splat.storageAttributes()];
    const sky = new HemisphereLight(0xffffff, 0x000000, 1.5);
    sky.position.set(0, 2, 0);
    const fill = new AmbientLight(0x404040, 2);
    const parent = new Group();
    parent.add(sky);
    splat.setEnvironmentLighting({ ...dark, hemisphereLights: [sky], ambientLights: [fill] });
    const [hemisphere] = lightsOf(splat, 'hemisphereLights');
    const [ambient] = lightsOf(splat, 'ambientLights');
    refresh(hemisphere);
    refresh(ambient);
    expect(vec(hemisphere, 'sky').toArray()).toEqual([1.5, 1.5, 1.5]);
    expect(vec(hemisphere, 'ground').toArray()).toEqual([0, 0, 0]);
    expect(vec(hemisphere, 'up').toArray()).toEqual([0, 1, 0]);
    expect(vec(ambient, 'color').x).toBeCloseTo(fill.color.r * 2);
    sky.intensity = 0.5;
    parent.position.set(2, -2, 0);
    refresh(hemisphere);
    expect(vec(hemisphere, 'sky').toArray()).toEqual([0.5, 0.5, 0.5]);
    expect(vec(hemisphere, 'up').toArray()).toEqual([1, 0, 0]);
    expect([...splat.storageAttributes()]).toEqual(storage);
    expect(splat.material.transparent).toBe(true);
    expect(splat.material.depthWrite).toBe(false);
    splat.dispose();
  });
  it('changes the lighting mix live, without a rebuild, and refuses bad weights whole', () => {
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    expect(() => {
      splat.setLightingWeights({ emissionWeight: 1 });
    }).toThrow(Error);
    splat.setEnvironmentLighting({ ...white, emissionWeight: 1, diffuseWeight: 0 });
    const shader = splat.material.vertexNode;
    type Weights = Record<'emissionWeight' | 'diffuseWeight' | 'wrap', { value: number }>;
    const weights = (splat as unknown as { _buffers: { environmentLighting: Weights } })._buffers
      .environmentLighting;
    splat.setLightingWeights({ emissionWeight: 0.1, wrap: 0.5 });
    expect(weights.emissionWeight.value).toBe(0.1);
    expect(weights.diffuseWeight.value).toBe(0);
    expect(weights.wrap.value).toBe(0.5);
    for (const invalid of [
      { emissionWeight: -1 },
      { diffuseWeight: NaN },
      { diffuseWeight: 2, wrap: 1.5 },
    ]) {
      expect(() => {
        splat.setLightingWeights(invalid);
      }).toThrow(RangeError);
    }
    expect(weights.diffuseWeight.value).toBe(0);
    expect(splat.material.vertexNode).toBe(shader);
    splat.dispose();
  });
});

/** A uniform the material graph reads, with the render callback that refreshes it. */
type LiveUniform<T> = { value: T; update(frame: object): unknown };

/** One light's uniforms, as the fork keeps them. */
type LightState = Readonly<Record<string, unknown>>;

/**
 * The uniforms of one kind of light.
 *
 * @param splat The lit splat.
 * @param kind Which list.
 * @returns Its lights' uniforms.
 */
function lightsOf(
  splat: AnimatedGaussianSplat,
  kind: 'spotLights' | 'hemisphereLights' | 'ambientLights',
): LightState[] {
  return (splat as unknown as { _buffers: { environmentLighting: Record<string, LightState[]> } })
    ._buffers.environmentLighting[kind];
}

/**
 * Run every render callback of one light, as a render would.
 *
 * @param light The light's uniforms.
 */
function refresh(light: LightState): void {
  for (const uniform of Object.values(light)) (uniform as LiveUniform<unknown>).update({});
}

function vec(light: LightState, key: string): Vector3 {
  return (light[key] as LiveUniform<Vector3>).value;
}

function num(light: LightState, key: string): number {
  return (light[key] as LiveUniform<number>).value;
}
