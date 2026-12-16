/**
 * The mouth's passes on WebGPU ride one compute node per kind (the teeth) or per vertex count
 * (the mesh) and renderer: every character points that node at its own buffers before its
 * dispatch, and the node is compiled once. three builds a node's graph and makes its pipeline per
 * compute node, so a pass of its own per character built and waited again for the same text
 * (Millennial's seven).
 */
import { storage } from 'three/tsl';
import { StorageInstancedBufferAttribute } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';

import { createMouthMeshNode, createTeethNode } from './mouthNodes.js';

/** A posed head of 8 vertices. */
const head = () => ({
  attribute: new StorageInstancedBufferAttribute(new Float32Array(8 * 4), 4),
  capacity: 8,
});

/** A teeth sink's four storage nodes over attributes of their own. */
function outputs() {
  const node = (type: 'vec4' | 'uint') =>
    storage(
      new StorageInstancedBufferAttribute(
        type === 'vec4' ? new Float32Array(16) : new Uint32Array(4),
        type === 'vec4' ? 4 : 1,
      ),
      type,
      4,
    );
  return {
    center: node('vec4'),
    covarianceA: node('vec4'),
    covarianceB: node('vec4'),
    color: node('uint'),
  } as never;
}

/**
 * A character's teeth: `n` points.
 *
 * @param renderer The renderer, or undefined for a node of its own.
 * @param n Points.
 * @returns The pass.
 */
const teeth = (renderer: object | undefined, n = 3) =>
  createTeethNode({
    points: new Float32Array(n * 24),
    count: n,
    offset: 2,
    head: head(),
    outputs: outputs(),
    storageCapacity: 64,
    webgl: false,
    ...(renderer ? { renderer } : {}),
  });

/**
 * A character's mouth mesh of `nv` vertices.
 *
 * @param renderer The renderer, or undefined for a node of its own.
 * @param nv Vertices.
 * @returns The pass.
 */
const mesh = (renderer: object | undefined, nv = 5) =>
  createMouthMeshNode({
    ids: new Uint32Array(nv),
    shade: new Float32Array(nv),
    adjStart: new Uint32Array(nv + 1),
    adjTris: new Uint32Array(0),
    shift: [0, 0, 0],
    head: head(),
    webgl: false,
    ...(renderer ? { renderer } : {}),
  });

describe("the mouth's passes on WebGPU", () => {
  it('give every character the teeth node of the renderer, each with its own count, compiled once', async () => {
    const renderer = {};
    const a = teeth(renderer, 3);
    const b = teeth(renderer, 7);
    expect(b.compute).toBe(a.compute);
    expect(teeth({}).compute).not.toBe(a.compute);
    expect(teeth(undefined).compute).not.toBe(a.compute);
    const compile = vi.fn(() => Promise.resolve());
    await Promise.all([a.compileOnce?.(compile), b.compileOnce?.(compile)]);
    expect(compile).toHaveBeenCalledOnce();
    b.bind?.();
    expect((b.compute as unknown as { count: number }).count).toBe(7);
    a.bind?.();
    expect((a.compute as unknown as { count: number }).count).toBe(3);
    a.release?.();
    b.release?.();
  });

  it('give every mouth of one vertex count the mesh node of the renderer, each with its own output', () => {
    const renderer = {};
    const a = mesh(renderer, 5);
    const b = mesh(renderer, 5);
    expect(b.compute).toBe(a.compute);
    expect(b.output).not.toBe(a.output);
    expect(b.capacity).toBe(10);
    expect(mesh(renderer, 6).compute).not.toBe(a.compute);
    // a node of its own without the renderer (the WebGL fallback's way)
    expect(mesh(undefined, 5).bind).toBeUndefined();
  });
});
