/**
 * The head pass on WebGPU rides one compute node per head shape and renderer: every head of the
 * shape points that node at its own buffers and values before its dispatch, and the node is
 * compiled once. three builds a node's graph and makes its pipeline per compute node, so a node of
 * its own per character built and waited again for the same text.
 */
import { describe, expect, it, vi } from 'vitest';

import { createGnmNode, createSharedGnmNode, prepareSharedGnmProgram } from './gnmNode.js';
import type { AosRigPack } from './gnmPack.js';

/**
 * A tiny head: `V` vertices, eight coefficients, two joints.
 *
 * @param V Vertices.
 * @param seam Whether it carries the neck seam.
 * @returns The pack.
 */
function pack(V: number, seam = false): AosRigPack {
  const E = 8;
  return {
    header: { joints: ['a', 'b'] },
    vertexCount: V,
    coeffCount: E,
    maxInfluence: 2,
    neutral: new Float32Array(V * 3).fill(1),
    basis: new Uint32Array(Math.ceil((V * E * 3) / 2)),
    basisScale: new Float32Array(E).fill(1),
    skinIndex: new Uint16Array(V * 2),
    skinWeight: new Float32Array(V * 2).fill(0.5),
    eyeWeights: new Float32Array(V * 2),
    ...(seam ? { stitchLocal: new Float32Array(V * 3) } : {}),
  } as unknown as AosRigPack;
}

/** A frame of values at rest. */
const frame = {
  expr: new Float32Array(8).fill(0.25),
  params: new Float32Array(20),
  skinRows: new Float32Array(2 * 3 * 4),
};

describe('createSharedGnmNode', () => {
  it('gives every head of a shape the same node, each pointed at its own output, compiled once', async () => {
    const renderer = {};
    const a = createSharedGnmNode(pack(10), renderer);
    const b = createSharedGnmNode(pack(10), renderer);
    const otherShape = createSharedGnmNode(pack(12), renderer);
    const seam = createSharedGnmNode(pack(10, true), renderer);
    expect(b.compute).toBe(a.compute);
    expect(otherShape.compute).not.toBe(a.compute);
    expect(seam.compute).not.toBe(a.compute);
    expect(createSharedGnmNode(pack(10), {}).compute).not.toBe(a.compute);
    // each head keeps its own output: the deformation and the mouth read it
    expect(b.outputAttribute).not.toBe(a.outputAttribute);
    const compile = vi.fn(() => Promise.resolve());
    await Promise.all([a.compileOnce?.(compile), b.compileOnce?.(compile)]);
    expect(compile).toHaveBeenCalledOnce();
    // a frame's values and a bind before each dispatch; let go on dispose
    a.update(frame);
    expect(() => {
      a.bind?.();
      b.bind?.();
      b.release?.();
      a.release?.();
    }).not.toThrow();
  });

  it("builds a shape's program from its layout alone, before any head of it; a head built later finds it built", async () => {
    const renderer = {};
    const compile = vi.fn(() => Promise.resolve());
    await prepareSharedGnmProgram({ V: 10, E: 8, J: 2, useStitch: false }, renderer, compile);
    await prepareSharedGnmProgram({ V: 10, E: 8, J: 2, useStitch: false }, renderer, compile);
    expect(compile).toHaveBeenCalledOnce();
    const head = createSharedGnmNode(pack(10), renderer);
    const [nodes] = compile.mock.calls[0] as unknown as [unknown[]];
    expect(nodes).toEqual([head.compute]);
    await head.compileOnce?.(compile);
    expect(compile).toHaveBeenCalledOnce();
    // another layout is its own program
    await prepareSharedGnmProgram({ V: 10, E: 8, J: 2, useStitch: true }, renderer, compile);
    expect(compile).toHaveBeenCalledTimes(2);
  });

  it('keeps its own copy of the scales, never the pack (whose file the face rig lets go)', () => {
    const head = pack(10);
    const node = createSharedGnmNode(head, {});
    const own = createGnmNode(head, true);
    node.update(frame);
    own.update(frame);
    const before = [...node.attributes.map((a) => a.count)];
    // the face rig's releaseBlobs swaps the pack's arrays for empty ones; the nodes go on
    head.basisScale = new Float32Array(0);
    expect(() => {
      node.update(frame);
      own.update(frame);
    }).not.toThrow();
    expect(node.attributes.map((a) => a.count)).toEqual(before);
  });

  it('keeps a node of its own for the WebGL fallback, padded to its texture shape', () => {
    const own = createGnmNode(pack(10), true);
    expect(own.bind).toBeUndefined();
    expect(own.capacity).toBeGreaterThanOrEqual(10);
    expect(createGnmNode(pack(10), true).compute).not.toBe(own.compute);
  });
});
