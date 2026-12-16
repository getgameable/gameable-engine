import { DepthTexture, Matrix4, Vector4 } from 'three/webgpu';
import { Fn, positionWorld } from 'three/tsl';
import { describe, expect, it } from 'vitest';

import {
  AnimatedGaussianSplat,
  createShadowReceiver,
  shadowFactorAt,
} from './three-fork/AnimatedGaussianSplat.js';

const params = { strength: 0.5, bias: 0.001, contactStrength: 0.4, contactCount: 1 };
const base = {
  map: new DepthTexture(4, 4),
  matrix: new Matrix4(),
  size: 4,
  taps: [0, 0, 1],
  params,
};

describe('fork edit 16: a splat that receives shadows', () => {
  it('rebuilds the shader without new storage and restores it with null', () => {
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    const original = splat.material.vertexNode;
    const storage = [...splat.storageAttributes()];
    splat.setShadowReceiver(base);
    expect(splat.material.vertexNode).not.toBe(original);
    expect([...splat.storageAttributes()]).toEqual(storage);
    expect(splat.material.depthWrite).toBe(false);
    splat.setShadowReceiver(null);
    expect([...splat.storageAttributes()]).toEqual(storage);
    splat.dispose();
  });

  it('keeps edit 13 lighting and edit 15 fading through its rebuild', () => {
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    splat.setEnvironmentLighting({
      radianceSH: [
        [3.5449, 3.5449, 3.5449],
        ...Array.from({ length: 8 }, () => [0, 0, 0] as const),
      ],
    });
    const fade = (): never => undefined as never;
    splat.setFragmentAlpha(fade);
    splat.setShadowReceiver(base);
    const buffers = (splat as unknown as { _buffers: Record<string, unknown> })._buffers;
    expect(buffers.environmentLighting).not.toBeNull();
    expect(buffers.fragmentAlpha).toBe(fade);
    expect(buffers.shadowReceiver).not.toBeNull();
    splat.dispose();
  });

  it('takes a contact shadow alone, with no depth map', () => {
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    expect(() => {
      splat.setShadowReceiver({ map: null, params, contacts: [new Vector4(0, 0, 0, 1)] });
    }).not.toThrow();
    splat.dispose();
  });

  it('rejects options that cannot draw', () => {
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    // Not a depth texture, no taps, too many contacts, nothing at all.
    expect(() => {
      splat.setShadowReceiver({ ...base, map: {} as DepthTexture });
    }).toThrow(TypeError);
    expect(() => {
      splat.setShadowReceiver({ ...base, taps: [0, 0] });
    }).toThrow(RangeError);
    expect(() => {
      splat.setShadowReceiver({
        ...base,
        contacts: Array.from({ length: 17 }, () => new Vector4()),
      });
    }).toThrow(RangeError);
    expect(() => {
      splat.setShadowReceiver({ map: null, params });
    }).toThrow(RangeError);
    splat.dispose();
  });

  it("names its contact points' list the same on every splat, so every splat's draw is one program", () => {
    const a = createShadowReceiver({ ...base, contacts: [new Vector4(0, 0, 0, 1)] });
    const b = createShadowReceiver({ ...base, contacts: [new Vector4(1, 0, 0, 1)] });
    const name = (r: typeof a): unknown =>
      (r as unknown as { contacts: { name: string } }).contacts.name;
    // unnamed, three names it by the node's id and every splat's text differs
    expect(name(a)).toBe('aosSplatContacts');
    expect(name(b)).toBe(name(a));
  });

  it('reads only its span of the shadow sources\' live tiles, held inside them (edit 43)', () => {
    const live = { count: 5, grid: 3 };
    const span = { first: 3, count: 4 };
    const sixteen = <T>(make: () => T): T[] => Array.from({ length: 16 }, make);
    const sources = {
      map: new DepthTexture(8, 8),
      size: 8,
      taps: [0, 0, 1],
      tiles: sixteen(() => new Matrix4()),
      params: sixteen(() => new Vector4()),
      at: sixteen(() => new Vector4()),
      cones: sixteen(() => new Vector4()),
      live,
    };
    const receiver = createShadowReceiver({ map: null, params, sources: { ...sources, span } });
    type Uniform = { value: number; update: (frame: unknown) => void };
    const read = (name: 'first' | 'count'): number => {
      const node = (receiver as unknown as { sources: Record<string, Uniform> }).sources[name];
      node.update({});
      return node.value;
    };
    // Four asked for from the fourth, but only five are live: the fourth and fifth.
    expect([read('first'), read('count')]).toEqual([3, 2]);
    span.first = 0;
    span.count = 1;
    expect([read('first'), read('count')]).toEqual([0, 1]);
    live.count = 0;
    expect([read('first'), read('count')]).toEqual([0, 0]);
    // No span reads every live tile; a span that is not an object is refused.
    live.count = 5;
    const whole = createShadowReceiver({ map: null, params, sources });
    const count = (whole as unknown as { sources: { count: Uniform } }).sources.count;
    count.update({});
    expect(count.value).toBe(5);
    expect(() =>
      createShadowReceiver({ map: null, params, sources: { ...sources, span: 3 as never } }),
    ).toThrow(TypeError);
  });

  it('shares its uniforms with a mesh: the same factor node builds from a world position', () => {
    const receiver = createShadowReceiver({ ...base, contacts: [new Vector4(0, 0, 0, 1)] });
    expect(receiver.map).toBe(base.map);
    // Inside a shader function, as a material's node is built.
    expect(Fn(() => shadowFactorAt(positionWorld, receiver))()).toBeDefined();
  });
});
