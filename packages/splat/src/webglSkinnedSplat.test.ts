/**
 * The fallback's dynamic splat: a gaussian source in place of the buffer reads (fork edit 28)
 * and the owner's draw order in place of a readback (edit 29). Nothing here needs a GPU:
 * the fork builds its TSL graph and its sort on the CPU, and the only thing it asks the
 * renderer for is which backend it is.
 */
import { PerspectiveCamera } from 'three/webgpu';
import type { WebGPURenderer } from 'three/webgpu';
import { vec3, vec4 } from 'three/tsl';
import { describe, expect, it } from 'vitest';

import {
  AnimatedGaussianSplat,
  padStorageCapacity,
  type SplatGaussianSourceBuilder,
} from './three-fork/AnimatedGaussianSplat.js';
import { createWebglSkinnedSplat, WebglSkinnedSplat } from './webglSkinnedSplat.js';

/** A renderer on the WebGL fallback, as far as the fork and this package look. */
function webglRenderer(): WebGPURenderer {
  const seen = new Map<object, { bufferGPU: object }>();
  return {
    backend: {
      isWebGLBackend: true,
      isWebGPUBackend: false,
      get: (attribute: object) => seen.get(attribute),
      has: (attribute: object) => seen.has(attribute),
      destroyAttribute: (attribute: object) => {
        seen.delete(attribute);
      },
    },
  } as unknown as WebGPURenderer;
}

const source: SplatGaussianSourceBuilder = () => ({
  center: vec3(0, 1, 0),
  covA: vec4(0.01, 0, 0, 0.01),
  covB: vec4(0, 0.01, 0, 0),
  color: vec4(1, 1, 1, 1),
});

describe('a sourced splat on the fallback', () => {
  it('reads its gaussians from the source and shrinks the buffers to stand-ins', () => {
    const splat = new AnimatedGaussianSplat({ capacity: 5 });
    const buffers = (splat as unknown as { _buffers: Record<string, { value: { count: number } }> })._buffers;
    // the storage is padded to the fallback's texture shape (edit 17)
    expect(buffers.centerRead.value.count).toBe(padStorageCapacity(5));
    splat.setGaussianSource(source);
    expect(buffers.centerRead.value.count).toBe(1);
    expect(buffers.covarianceARead.value.count).toBe(1);
    expect(buffers.covarianceBRead.value.count).toBe(1);
    expect(buffers.colorRead.value.count).toBe(1);
    // the sort keeps the (padded) capacity
    expect((splat as unknown as { _sort: { count: number } })._sort.count).toBe(padStorageCapacity(5));
    expect(splat.material.vertexNode).not.toBeNull();
  });

  it('draws from the owner\'s order and never asks the fallback to sort', () => {
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    const camera = new PerspectiveCamera();
    camera.position.set(0, 0, 5);
    camera.updateMatrixWorld();
    // a dynamic splat nobody feeds draws in index order until centres are read back (edit 9)
    expect(splat.updateSort(webglRenderer(), camera)).toBe(false);
    splat.setGaussianSource(source);
    // sourced: the owner's order, nothing dispatched, nothing read back
    expect(splat.updateSort(webglRenderer(), camera)).toBe(false);
    expect((splat as unknown as { _buffers: { ownerSorted?: boolean } })._buffers.ownerSorted).toBe(true);
    const attribute = (splat as unknown as { _sort: { orderAttribute: { array: Uint32Array; version: number } } })._sort.orderAttribute;
    const before = attribute.version;
    splat.setSortOrder(new Uint32Array([3, 1, 2, 0]), camera);
    expect([...attribute.array.subarray(0, 4)]).toEqual([3, 1, 2, 0]);
    expect(attribute.version).toBe(before + 1);
    // a shorter order (the owner's capacity) is fine: the padding goes last; a longer one is not
    splat.setSortOrder(new Uint32Array([1, 0]), camera);
    expect([...attribute.array.subarray(0, 4)]).toEqual([1, 0, 2, 3]);
    expect(() => {
      splat.setSortOrder(new Uint32Array(padStorageCapacity(4) + 1), camera);
    }).toThrow(RangeError);
    // the view has not turned since the order; a quarter turn later it has
    expect(splat.sortViewMoved(camera)).toBe(false);
    camera.position.set(5, 0, 0);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    expect(splat.sortViewMoved(camera)).toBe(true);
  });
});

describe('createWebglSkinnedSplat', () => {
  it('hides its scene object when its own visible flag is cleared', () => {
    const splat = createWebglSkinnedSplat(webglRenderer(), { capacity: 3 });
    expect(splat.visible).toBe(true);
    splat.visible = false;
    expect(splat.object3D.visible).toBe(false);
    splat.visible = true;
    expect(splat.object3D.visible).toBe(true);
  });

  it('is the fallback\'s and refuses a WebGPU renderer', () => {
    const webgpu = { backend: { isWebGPUBackend: true } } as unknown as WebGPURenderer;
    expect(() => createWebglSkinnedSplat(webgpu, { capacity: 3 })).toThrow(/WebGL fallback/);
    const splat = createWebglSkinnedSplat(webglRenderer(), {
      capacity: 3,
      boundingSphere: { center: [0, 1, 0], radius: 2 },
      colorSpace: 'srgb',
    });
    expect(splat).toBeInstanceOf(WebglSkinnedSplat);
    expect(splat.capacity).toBe(3);
    expect(splat.storageCapacity).toBe(padStorageCapacity(3));
    expect(splat.splat.colorSpace).toBe('srgb');
    expect(splat.splat.boundingSphere?.radius).toBe(2);
    splat.setGaussianSource(source);
    splat.dispose();
    expect(() => {
      splat.setSortOrder(new Uint32Array(3), new PerspectiveCamera());
    }).toThrow(/disposed/);
    splat.dispose();
  });
});
