/**
 * Parts that move inside one splat: the grown asset, what a part takes from its own asset, and
 * when a pass is asked for. The pass itself runs on a graphics card and is looked at in the
 * world-walk example; here the renderer is a stand-in that counts.
 */
import { createGaussianSplatGeometry } from 'three/addons/utils/GaussianSplatUtils.js';
import { Matrix4, Sphere, Vector3, type WebGPURenderer } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { splatStorageAttributes } from './backendBuffers.js';
import { lightProbesOf } from './lightProbeGrid.js';
import { createSplatParts } from './parts.js';
import { createSplatObject, type SplatAsset } from './static.js';

/**
 * A small splat asset: `count` gaussians in a row along x, each a different grey.
 *
 * @param count How many gaussians.
 * @param at Where the row starts.
 * @returns The asset.
 */
function asset(count: number, at = 0): SplatAsset {
  const centers = new Float32Array(count * 3);
  const covariances = new Float32Array(count * 6);
  const colors = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i += 1) {
    centers[i * 3] = at + i;
    covariances.set([0.01, 0, 0, 0.02, 0, 0.03], i * 6);
    colors.set([10 + i, 20 + i, 30 + i, 255], i * 4);
  }
  const geometry = createGaussianSplatGeometry(centers, covariances, colors);
  geometry.userData.colorSpace = 'srgb';
  return {
    geometry,
    count,
    shDegree: 0,
    boundingSphere: geometry.boundingSphere ?? new Sphere(new Vector3(), 1),
    format: 'spz',
    url: 'test.spz',
  };
}

describe('createSplatParts', () => {
  it('grows the base by room for each part, in order, and keeps the base as it was', () => {
    const base = asset(5);
    const parts = createSplatParts(base, [3, 0, 2]);
    expect(parts.asset.count).toBe(10);
    expect(parts.ranges).toEqual([
      { offset: 5, count: 3 },
      { offset: 8, count: 0 },
      { offset: 8, count: 2 },
    ]);
    const position = parts.asset.geometry.getAttribute('position');
    const color = parts.asset.geometry.getAttribute('color');
    expect(position.count).toBe(10);
    // The base's own gaussians, unchanged.
    expect(position.getX(4)).toBe(4);
    expect(color.array[4 * 4]).toBe(14);
    // The room: at the base's middle, with no opacity, so it draws as nothing.
    expect(position.getX(7)).toBeCloseTo(base.boundingSphere.center.x);
    expect(color.array[7 * 4 + 3]).toBe(0);
    expect(parts.asset.geometry.userData.colorSpace).toBe('srgb');
    // The base's geometry is not the grown one's.
    expect(base.geometry.getAttribute('position').count).toBe(5);
  });

  it("keeps the base's shadow sources and light probes, which stand in its frame, on the grown asset", () => {
    const lightProbes = {
      version: 1,
      spacing: 1,
      bounds: { min: [0, 1.2, 0], max: [0, 1.2, 0] },
      layerYs: [1.2],
      dims: { nx: 1, nz: 1 },
      probes: [{ p: [0, 1.2, 0], sh: new Array<number>(27).fill(0.1) }],
    } as SplatAsset['lightProbes'];
    const shadowSources = [{ position: [0, 2, 0], radius: 6 }] as unknown as SplatAsset['shadowSources'];
    const grown = createSplatParts({ ...asset(3), lightProbes, shadowSources }, [2]).asset;
    expect(grown.lightProbes).toBe(lightProbes);
    expect(grown.shadowSources).toBe(shadowSources);
    // and the object made from it keeps the grid where the characters look for it
    expect(lightProbesOf(createSplatObject(grown, { receiveShadows: true }))).toBe(lightProbes);
    // A base with neither gives a grown asset with neither.
    const plain = createSplatParts(asset(3), [2]).asset;
    expect(plain).not.toHaveProperty('lightProbes');
    expect(plain).not.toHaveProperty('shadowSources');
  });

  it('takes no more of a part than it has room for', () => {
    const parts = createSplatParts(asset(2), [3]);
    expect(parts.fill(0, asset(8))).toBe(3);
    expect(parts.fill(0, asset(2))).toBe(2);
    expect(parts.fill(4, asset(2))).toBe(0);
  });

  it('asks for a pass only when something changed, and has the object sort again', () => {
    const parts = createSplatParts(asset(4), [2, 2]);
    const object = createSplatObject(parts.asset, { receiveShadows: true });
    let sorts = 0;
    const marked = object as unknown as { markGaussiansChanged(): void };
    const mark = marked.markGaussiansChanged.bind(object);
    marked.markGaussiansChanged = () => {
      sorts += 1;
      mark();
    };
    let passes = 0;
    const renderer = {
      compute: () => {
        passes += 1;
      },
    } as unknown as WebGPURenderer;

    // Nothing is written before the object is named.
    expect(parts.flush(renderer)).toBe(false);
    parts.bind(object);
    // The object's own four buffers hold the base and the room.
    expect(
      (splatStorageAttributes(object).center as { array: Float32Array }).array.length,
    ).toBeGreaterThanOrEqual(8 * 4);
    expect(parts.flush(renderer)).toBe(true);
    expect(parts.flush(renderer)).toBe(false);

    parts.fill(0, asset(2, 10));
    parts.show(0, true);
    parts.move(0, new Matrix4().makeTranslation(1, 2, 3));
    expect(parts.flush(renderer)).toBe(true);
    // Shown already: asking again changes nothing.
    parts.show(0, true);
    expect(parts.flush(renderer)).toBe(false);
    parts.show(0, false);
    expect(parts.flush(renderer)).toBe(true);
    expect(passes).toBe(3);
    expect(sorts).toBe(3);
    parts.dispose();
    parts.move(0, new Matrix4());
    expect(parts.flush(renderer)).toBe(false);
  });

  it('with no part at all it is the base and never asks for a pass', () => {
    const parts = createSplatParts(asset(3), []);
    expect(parts.asset.count).toBe(3);
    const object = createSplatObject(parts.asset);
    parts.bind(object);
    const renderer = {
      compute: () => {
        throw new Error('no pass was expected');
      },
    } as unknown as WebGPURenderer;
    expect(parts.flush(renderer)).toBe(false);
  });
});
