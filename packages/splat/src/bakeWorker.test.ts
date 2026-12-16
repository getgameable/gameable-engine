import { describe, expect, it } from 'vitest';
import { BufferAttribute, BufferGeometry, Sphere, Vector3 } from 'three/webgpu';

import {
  bakeSplatLighting,
  DARK_RADIANCE_SH,
  encodeBakedLighting,
  planSplatBake,
  type SplatLightingRecipe,
} from './bakedLighting.js';
import { bakeWorkerSource, createSplatBaker } from './bakeWorker.js';
import type { SplatAsset } from './static.js';

/** Three gaussians facing up, side and down, so each takes its own light. */
function asset(): SplatAsset {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 2, 0]), 3),
  );
  geometry.setAttribute(
    'covariance',
    new BufferAttribute(
      new Float32Array([1, 0, 0, 0.001, 0, 1, 0.001, 0, 0, 1, 0, 1, 1, 0, 0, 1, 0, 0.001]),
      6,
    ),
  );
  return {
    geometry,
    count: 3,
    shDegree: 0,
    boundingSphere: new Sphere(new Vector3(0, -1, 0), 3),
    format: 'splat',
    url: 'three.splat',
  };
}

const recipe: SplatLightingRecipe = {
  version: 1,
  matrixWorld: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  emissionWeight: 0.3,
  diffuseWeight: 1,
  wrap: 0.3,
  twoSided: false,
  pointLightSoftness: 0.25,
  normalOrigin: [0, -1, 0],
  radianceSH: DARK_RADIANCE_SH,
  lights: [
    {
      type: 'directional',
      color: [1, 0.9, 0.8],
      intensity: 3,
      position: [5, 10, 2],
      target: [0, 0, 0],
    },
    {
      type: 'point',
      color: [1, 0.6, 0.3],
      intensity: 8,
      position: [0, 1, 0],
      distance: 4,
      decay: 2,
    },
  ],
};

describe('the bake worker', () => {
  it('runs its own text apart from any module, and bakes byte for byte as the page does', () => {
    const splat = asset();
    const posted: Record<string, unknown>[] = [];
    const scope = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      postMessage: (message: Record<string, unknown>) => posted.push(message),
    };
    // The text a worker would run, run here on a stand-in for its `self`.
    // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the worker's own source, built in this package
    const run = new Function('self', bakeWorkerSource()) as (self: typeof scope) => void;
    run(scope);
    const send = (data: unknown): void => {
      scope.onmessage?.({ data });
    };
    const positions = splat.geometry.getAttribute('position').array as Float32Array;
    const covariance = splat.geometry.getAttribute('covariance').array as Float32Array;
    send({ op: 'place', key: 1, count: 3, positions, covariance });
    send({ op: 'bake', id: 7, key: 1, plan: planSplatBake(recipe) });

    const expected = encodeBakedLighting(splat, bakeSplatLighting(splat, recipe), recipe);
    expect(posted[0]).toMatchObject({
      id: 7,
      count: 3,
      fingerprint: expected.fingerprint,
      minStops: expected.minStops,
      maxStops: expected.maxStops,
    });
    expect([...(posted[0].rgb as Uint8Array)]).toEqual([...expected.rgb]);

    // A place it was never sent, or one it forgot, is an error, not a hang.
    send({ op: 'forget', key: 1 });
    send({ op: 'bake', id: 8, key: 1, plan: planSplatBake(recipe) });
    expect(posted[1]).toMatchObject({ id: 8 });
    expect(String(posted[1].error)).toContain('no place 1');
  });

  it('bakes on the page where no worker can start, with the same bytes', async () => {
    const splat = asset();
    const baker = createSplatBaker();
    expect(baker.where).toBe('page');
    const { bake } = await baker.bake(splat, recipe);
    const expected = encodeBakedLighting(splat, bakeSplatLighting(splat, recipe), recipe);
    expect([...bake.rgb]).toEqual([...expected.rgb]);
    expect(bake.fingerprint).toBe(expected.fingerprint);
    // A recipe live lighting would refuse is refused here too.
    await expect(baker.bake(splat, { ...recipe, wrap: 2 })).rejects.toThrow(RangeError);
  });
});
