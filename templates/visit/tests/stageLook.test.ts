/** A published place drawn as the studio's stage draws it: its points' shape (src/stage.ts), its light (src/panorama.ts). */
import { Color, Scene, Texture } from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { lightFromPanorama } from '../src/panorama';
import { placeStage } from '../src/stage';

type Engine = Parameters<typeof lightFromPanorama>[0];
type Place = Parameters<typeof lightFromPanorama>[2];
type Shadows = Parameters<typeof lightFromPanorama>[3];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the light of a place', () => {
  const setting = {
    pano: '/place/pano.png',
    placement: { scale: 1, height: 0, x: 0, z: 0, turn: 30 },
  };

  /** A page with a canvas that reads, or that the browser keeps shut. */
  function canvas(readable = true) {
    const drawn = vi.fn();
    vi.stubGlobal('document', {
      createElement: () => ({
        getContext: () => ({
          drawImage: drawn,
          getImageData: (_x: number, _y: number, w: number, h: number) => {
            if (!readable) throw new Error('another origin');
            return { data: new Uint8ClampedArray(w * h * 4) };
          },
        }),
      }),
    });
    return drawn;
  }

  it('is read from the picture the page shows, small and turned with the place, as the stage reads it', () => {
    const drawn = canvas();
    const scene = new Scene();
    const image = { width: 4096, height: 2048 };
    scene.background = new Texture(image as unknown as HTMLImageElement);
    const addPlace = vi.fn();
    const place = {} as Place;
    lightFromPanorama({ scene } as unknown as Engine, setting, place, {
      addPlace,
    } as unknown as Shadows);
    expect(drawn).toHaveBeenCalledExactlyOnceWith(image, 0, 0, 1024, 512);
    expect(addPlace).toHaveBeenCalledExactlyOnceWith(place, {
      panorama: expect.objectContaining({
        width: 1024,
        height: 512,
        colorSpace: 'srgb',
        yaw: 120,
      }) as unknown,
    });
  });

  it("stays the points' own when no picture is shown or the browser does not let it be read", async () => {
    const addPlace = vi.fn();
    const shadows = { addPlace } as unknown as Shadows;
    const scene = new Scene();
    canvas(false);
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#112233' }));
    scene.background = new Texture({ width: 8, height: 4 } as unknown as HTMLImageElement);
    lightFromPanorama(
      { scene } as unknown as Engine,
      { ...setting, pano: null },
      {} as Place,
      shadows,
    );
    scene.background = new Color('#112233');
    lightFromPanorama(
      { scene } as unknown as Engine,
      { ...setting, pano: null },
      {} as Place,
      shadows,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(addPlace).not.toHaveBeenCalled();
  });
});

describe('the points of a place', () => {
  /**
   * Stand a place until its points are handed to the engine.
   *
   * @param splatBlend How the engine blends.
   * @returns The points' shape call, and whom they were handed to.
   */
  async function stood(splatBlend: 'studio' | 'characters') {
    vi.stubGlobal('document', { documentElement: {} });
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#112233' }));
    const points = {
      position: { set: vi.fn(), copy: vi.fn() },
      quaternion: { copy: vi.fn() },
      scale: { setScalar: vi.fn() },
      updateMatrixWorld: vi.fn(),
      setPointShape: vi.fn(),
    };
    const built = new Promise<void>((resolve) => {
      const engine = {
        scene: new Scene(),
        ctx: { config: { splatBlend } },
        assets: { load: () => Promise.resolve({}) },
        get: () => ({
          addBuilt: (_asset: unknown, _options: unknown, before: (o: unknown) => void) => {
            before(points);
            resolve();
            return new Promise(() => undefined);
          },
        }),
      };
      void placeStage(
        engine as unknown as Parameters<typeof placeStage>[0],
        {
          splat: '/place/world.spz',
          lite: null,
          collider: null,
          pano: null,
          base: { scale: 1, floor: 0, flip: false },
          placement: { scale: 1, height: 0, x: 0, z: 0, turn: 0 },
          colorSpace: 'srgb',
          name: 'A room',
        } as unknown as Parameters<typeof placeStage>[1],
        null,
        handed,
      );
    });
    await built;
    return points;
  }
  const handed = vi.fn();

  it("take the stage's shape on a page that blends as the stage does, and are handed on for their light", async () => {
    const points = await stood('studio');
    expect(points.setPointShape).toHaveBeenCalledExactlyOnceWith('studio');
    expect(handed).toHaveBeenCalledExactlyOnceWith(points);
  });

  it("keep the engine's own shape where the page blends the engine's way (a headset)", async () => {
    expect((await stood('characters')).setPointShape).not.toHaveBeenCalled();
  });
});
