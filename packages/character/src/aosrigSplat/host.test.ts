/**
 * The shared build of an exported character's splats: the sinks it asks the host for, and that
 * every sink it made is freed when the build fails or the mouth is not built.
 */
import { Group, type Object3D, type WebGPURenderer } from 'three/webgpu';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AosrigSplatBundle } from './format.js';
import { buildAosrigCharacter, type AosrigHostSink, type AosrigSinkRequest } from './host.js';

let fail = false;
let mouthBuilt = true;
let seen: Record<string, unknown> = {};
vi.mock('./runtime.js', () => ({
  createAosrigSplat: (options: { mouth?: unknown }) => {
    seen = options;
    return fail
      ? Promise.reject(new Error('bad bindings'))
      : Promise.resolve({ mouth: options.mouth && mouthBuilt ? {} : null, dispose: vi.fn() });
  },
}));

/** A package with 100 splats, a correction of 7 and, when asked, 12 teeth points. */
function bundle(teeth: boolean): AosrigSplatBundle {
  return {
    descriptor: { splatCount: 100 },
    files: new Map(),
    corrective: [{ info: { points: 7 } }],
    ...(teeth ? { teeth: { info: { points: 12 } } } : {}),
  } as unknown as AosrigSplatBundle;
}

let requests: AosrigSinkRequest[] = [];
let disposed = 0;
const makeSink = (request: AosrigSinkRequest): Promise<AosrigHostSink> => {
  requests.push(request);
  return Promise.resolve({
    object3D: new Group() as Object3D,
    dispose: () => {
      disposed += 1;
    },
  } as unknown as AosrigHostSink);
};
const renderer = {} as WebGPURenderer;

beforeEach(() => {
  fail = false;
  mouthBuilt = true;
  requests = [];
  disposed = 0;
});

describe('buildAosrigCharacter', () => {
  it.each(['frame', 'studio'] as const)('forwards %s mouth motion without requesting a mouth draw', async (mouthMotion) => {
    await buildAosrigCharacter({ bundle: bundle(false), rig: new Group(), renderer, makeSink, mouth: false, mouthMotion });
    expect(seen.mouthMotion).toBe(mouthMotion);
    expect(seen).not.toHaveProperty('mouth');
  });
  it('hands the runtime what lets it drop its copies of the inputs the card holds', async () => {
    const acquireBuffer = vi.fn(), releaseCopy = vi.fn();
    await buildAosrigCharacter({ bundle: bundle(false), rig: new Group(), renderer, makeSink, mouth: false, acquireBuffer, releaseCopy });
    expect(seen.acquireBuffer).toBe(acquireBuffer);
    expect(seen.releaseCopy).toBe(releaseCopy);
    await buildAosrigCharacter({ bundle: bundle(false), rig: new Group(), renderer, makeSink, mouth: false });
    expect('releaseCopy' in seen).toBe(false);
  });

  it('asks the runtime for surface directions only when the host does', async () => {
    await buildAosrigCharacter({ bundle: bundle(false), rig: new Group(), renderer, makeSink, mouth: false, surfaceNormals: true });
    expect(seen.surfaceNormals).toBe(true);
    await buildAosrigCharacter({ bundle: bundle(false), rig: new Group(), renderer, makeSink, mouth: false });
    expect('surfaceNormals' in seen).toBe(false);
  });

  it('asks for room for the splats and the corrections, on the studio kernel, and hides them', async () => {
    const built = await buildAosrigCharacter({
      bundle: bundle(true),
      rig: new Group(),
      renderer,
      makeSink,
      mouth: true,
    });
    expect(requests).toEqual([
      { capacity: 107, colorSpace: 'srgb', kernel: 'studio' },
      { capacity: 12, colorSpace: 'srgb' },
    ]);
    expect(built.sink.object3D.visible).toBe(false);
    expect(built.teethSink).not.toBeNull();
  });

  it.each([true, false])(
    'sizes the cloth rows according to WebGL2 fallback (%s)',
    async (webgl) => {
      const manifest = new TextEncoder().encode(
        JSON.stringify({ format: 'aosrig-cloth', pieces: [{ count: 2 }] }),
      );
      await buildAosrigCharacter({
        bundle: { ...bundle(false), cloth: { manifest, files: new Map() } },
        rig: new Group(),
        renderer,
        makeSink,
        mouth: false,
        webgl,
      });
      expect(requests.map((r) => r.capacity)).toEqual([webgl ? 107 : 109]);
    },
  );

  it('makes no teeth when the mouth is off or the package has none', async () => {
    await buildAosrigCharacter({
      bundle: bundle(true),
      rig: new Group(),
      renderer,
      makeSink,
      mouth: false,
    });
    await buildAosrigCharacter({
      bundle: bundle(false),
      rig: new Group(),
      renderer,
      makeSink,
      mouth: true,
    });
    expect(requests.map((r) => r.capacity)).toEqual([107, 107]);
  });

  it('frees the teeth when the mouth was not built', async () => {
    mouthBuilt = false;
    const built = await buildAosrigCharacter({
      bundle: bundle(true),
      rig: new Group(),
      renderer,
      makeSink,
      mouth: true,
    });
    expect(built.teethSink).toBeNull();
    expect(disposed).toBe(1);
  });

  it('frees every sink it made when the build fails', async () => {
    fail = true;
    await expect(
      buildAosrigCharacter({
        bundle: bundle(true),
        rig: new Group(),
        renderer,
        makeSink,
        mouth: true,
      }),
    ).rejects.toThrow('bad bindings');
    expect(disposed).toBe(2);
  });
});
