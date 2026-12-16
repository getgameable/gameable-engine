/** The place's picture: which file it is, and when a page shows it (src/placeLoad.ts, src/panorama.ts). */
import { Scene, Texture, TextureLoader } from 'three/webgpu';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { smallPicture } from '../src/placeLoad';
import { placeStage } from '../src/stage';
import { showPanorama } from '../src/panorama';

const PLACEMENT = { scale: 1, height: 0, x: 0, z: 0, turn: 0 };
const setting = (pano: string | null) =>
  ({
    splat: '/place/world.spz',
    lite: null,
    collider: null,
    pano,
    base: { scale: 1, floor: 0, flip: false },
    placement: PLACEMENT,
    colorSpace: 'srgb',
    name: 'A street',
  }) as unknown as Parameters<typeof placeStage>[1];

/** An engine of the parts a stage touches; the points are a promise the test holds. */
function engineOf(points: Promise<unknown> = new Promise(() => undefined)) {
  const asked: string[] = [];
  const scene = new Scene();
  const engine = {
    scene,
    assets: {
      load: (name: string) => {
        asked.push(name);
        return points;
      },
    },
    get: () => ({}),
  };
  return { engine: engine as unknown as Parameters<typeof placeStage>[0], asked, scene };
}

/** Hold every picture's load until the test lets it go. */
function holdPictures() {
  const loads: { address: string; done: () => void; fail: () => void }[] = [];
  vi.spyOn(TextureLoader.prototype, 'loadAsync').mockImplementation(
    (address) =>
      new Promise((resolve, reject) => {
        loads.push({
          address,
          done: () => {
            resolve(new Texture());
          },
          fail: () => {
            reject(new Error('it did not come'));
          },
        });
      }),
  );
  return loads;
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

beforeEach(() => {
  // the page's own colour behind everything
  vi.stubGlobal('document', { documentElement: {} });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#112233' }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('smallPicture', () => {
  it('is the file a publish makes, by its name', () => {
    expect(smallPicture('/companion/public/acme/nova/place/1/pano_page.webp')).toBe(true);
    expect(smallPicture('https://cc.example/place/1/pano_page.webp?v=2')).toBe(true);
    expect(smallPicture('/companion/public/acme/nova/place/1/pano.png')).toBe(false);
    expect(smallPicture('/place/1/pano_page.webp.bak')).toBe(false);
    expect(smallPicture(null)).toBe(false);
  });
});

describe('the place', () => {
  it('its picture has the line to itself: the points are asked once the picture is in, or has failed', async () => {
    for (const end of ['done', 'fail'] as const) {
      const loads = holdPictures();
      const { engine, asked } = engineOf();
      void placeStage(engine, setting('/place/pano.png'), null);
      await settle();
      expect(loads.map((l) => l.address)).toEqual(['/place/pano.png']);
      expect(asked).toEqual([]);
      loads[0][end]();
      await settle();
      expect(asked).toEqual(['place']);
      vi.restoreAllMocks();
    }
  });

  it.each(['texture', 'early bytes'])(
    'asks for the splat after the head start and shows a late picture: %s',
    async (stall) => {
      vi.useFakeTimers();
      const loads = holdPictures();
      const { engine, scene, asked } = engineOf();
      const place = setting('/place/pano_page.webp');
      let releaseBytes: (blob: Blob) => void = () => undefined;
      const bytes = new Promise<Blob>((resolve) => {
        releaseBytes = resolve;
      });
      if (stall === 'early bytes') void showPanorama(engine, place, bytes);
      void placeStage(engine, place, null);
      await vi.advanceTimersByTimeAsync(1499);
      expect(asked).toEqual([]);
      expect(loads.map((load) => load.address)).toEqual(
        stall === 'texture' ? ['/place/pano_page.webp'] : [],
      );
      await vi.advanceTimersByTimeAsync(1);
      expect(asked).toEqual(['place']);
      expect(scene.background).not.toBeInstanceOf(Texture);
      if (stall === 'early bytes') {
        releaseBytes(new Blob(['picture'], { type: 'image/webp' }));
        await vi.advanceTimersByTimeAsync(0);
        expect(loads[0]?.address).toMatch(/^blob:/);
      }
      expect(loads).toHaveLength(1);
      loads[0].done();
      await vi.advanceTimersByTimeAsync(0);
      expect(scene.background).toBeInstanceOf(Texture);
      expect(asked).toEqual(['place']);
    },
  );

  it('a place with no picture asks for its points at once', async () => {
    const { engine, asked } = engineOf();
    void placeStage(engine, setting(null), null);
    await settle();
    expect(asked).toEqual(['place']);
  });

  it('a picture the page has asked already is shown from its bytes, once, and the place waits for the same one', async () => {
    const loads = holdPictures();
    const { engine, scene, asked } = engineOf();
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' });
    void showPanorama(engine, setting('/place/pano_page.webp'), Promise.resolve(blob));
    await settle();
    expect(loads).toHaveLength(1);
    expect(loads[0].address).toMatch(/^blob:/);
    void placeStage(engine, setting('/place/pano_page.webp'), null);
    await settle();
    expect(loads).toHaveLength(1);
    expect(asked).toEqual([]);
    loads[0].done();
    await settle();
    expect(scene.background).toBeInstanceOf(Texture);
    expect(asked).toEqual(['place']);
  });
});
