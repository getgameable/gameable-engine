import { describe, expect, it } from 'vitest';
import type { FaceSplats, MouthMesh } from './mouth.js';
import { mouthRestOccluded } from './mouthSurface.js';

describe('studio rest-visible mouth rows', () => {
  it('keeps the opaque front surface and fades an occluded row, checking front, side and elevated views', () => {
    const face: FaceSplats = {
      count: 2,
      bindings: new Float32Array(56),
      position(i, out) {
        out[0] = 0;
        out[1] = 0;
        out[2] = i === 0 ? 0.002 : -0.002;
      },
      opacity() {
        return 0.999;
      },
      shape(_i, q, sizes) {
        q.set([1, 0, 0, 0]);
        sizes.fill(0.005);
      },
    };
    const mesh = {
      rim: Uint32Array.of(0, 1, 2, 3),
      ids: Uint32Array.of(0, 1, 2, 3),
      tris: new Uint32Array(0),
      partStart: Uint32Array.of(0, 0),
      bag: 0,
    } as MouthMesh;
    const rest = new Float32Array([
      -0.005, -0.005, 0, 0.005, -0.005, 0, 0.005, 0.005, 0, -0.005, 0.005, 0,
    ]);
    expect([...mouthRestOccluded(face, rest, mesh, [0, 1, 0], [0, 0, 1], [])]).toEqual([0, 1]);
    // Plugs are dealt across the fill, never classified as a rest-occluded mouth surface.
    expect([...mouthRestOccluded(face, rest, mesh, [0, 1, 0], [0, 0, 1], [1])]).toEqual([0, 0]);
  });
});
