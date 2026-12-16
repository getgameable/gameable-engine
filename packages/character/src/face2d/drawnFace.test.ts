import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  bendPoint,
  BlinkTimer,
  createDrawnFace,
  featherAlpha,
  parseDrawnFace,
  spriteEyeWeights,
  spriteMouthWeights,
} from './drawnFace';
import { planMouth } from './spriteLipSync';
import { PoseStepper } from './spriteMotion';

const feature = {
  name: 'mouth',
  joint: 'head',
  position: [0.1, -0.1, 0],
  quaternion: [0, 0, 0, 1],
  scale: [1, 1, 1],
  width: 0.5,
  height: 0.4,
  layerPx: [512, 410],
  bend: { h: 0, v: 0, twist: 0 },
  feather: 0.1,
  opacity: 1,
  order: 0,
  mirror: false,
  look: {},
  motion: {},
  rest: 'rest',
  poses: { rest: 'face/mouth_rest.png', aa: 'face/mouth_aa.png' },
};

describe('the drawn face', () => {
  it('reads face2d.json and refuses a feature that is not complete', () => {
    const file = parseDrawnFace({
      format: 'gameable-face2d',
      version: 1,
      joint: 'head',
      features: [feature],
    });
    expect(file.features[0].name).toBe('mouth');
    expect(() =>
      parseDrawnFace({
        format: 'gameable-face2d',
        version: 1,
        joint: 'head',
        features: [{ ...feature, width: 0 }],
      }),
    ).toThrow(/not complete/);
    expect(() => parseDrawnFace({ format: 'other' })).toThrow(/not a drawn face/);
  });

  it('bends as the studio bends: flat with no bend, the width kept round the head', () => {
    expect(bendPoint(0.2, 0.1, 0.5, 0.4, { h: 0, v: 0, twist: 0 })).toEqual([0.2, 0.1, 0]);
    const [x, , z] = bendPoint(0.25, 0, 0.5, 0.4, { h: 90, v: 0, twist: 0 });
    // the edge goes back round the head: the arc's radius is w / th, and the arc length is kept
    const R = 0.5 / (Math.PI / 2);
    expect(x).toBeCloseTo(R * Math.sin(0.25 / R), 6);
    expect(z).toBeLessThan(0);
  });

  it('feathers to nothing at the edge and is whole inside', () => {
    const a = featherAlpha(20, 10, 0.2);
    expect(a[0]).toBeLessThan(60);
    expect(a[5 * 20 + 10]).toBe(255);
  });

  it('asks for the open mouth on an open jaw, the closed one on pressed lips, and the eye shuts on a blink', () => {
    const open = spriteMouthWeights({ jawOpen: 0.8 });
    expect(open.aa).toBeGreaterThan(0.7);
    const pressed = spriteMouthWeights({ mouthClose: 0.9 });
    expect(pressed.closed).toBeGreaterThan(0.8);
    expect(spriteEyeWeights({ eyeBlinkLeft: 1 }).closed).toBeCloseTo(1, 6);
    expect(spriteEyeWeights({ eyeBlinkRight: 0.5 }).half).toBeCloseTo(1, 6);
  });

  it('shows one shape at a time and holds it', () => {
    const s = new PoseStepper('rest');
    const m = { style: 'snappy' as const, holdMs: 80 };
    expect(s.step({ aa: 0.9 }, 'rest', 0, m)).toEqual([['aa', 1]]);
    // a rival right after is held off by the hold
    expect(s.step({ oo: 0.95, aa: 0 }, 'rest', 40, m)).toEqual([['aa', 1]]);
    expect(s.step({ oo: 0.95, aa: 0 }, 'rest', 100, m)).toEqual([['oo', 1]]);
  });

  it('blinks on a timer, a short close and open again', () => {
    const b = new BlinkTimer(() => 0.5);
    let shut = 0;
    let max = 0;
    for (let t = 0; t < 10; t += 1 / 60) {
      const w = b.weight(t);
      max = Math.max(max, w);
      if (w > 0.9) shut++;
    }
    expect(max).toBeGreaterThan(0.95);
    expect(shut).toBeGreaterThan(0);
    expect(shut).toBeLessThan(30);
  });

  it('plans a sentence: an m closes the mouth on its frames', () => {
    const frames = [];
    for (let i = 0; i < 30; i++) {
      const m = i >= 10 && i < 14;
      frames.push({
        t: i / 30,
        w: m ? { mouthRollLower: 0.8, mouthRollUpper: 0.8 } : { jawOpen: 0.5 },
        loud: 0.6,
      });
    }
    const plan = planMouth(frames, (p) => ['rest', 'closed', 'aa', 'fv'].includes(p), {
      holdS: 0.08,
      base: 'rest',
    });
    expect(plan).not.toBeNull();
    expect(plan?.steps.map((s) => s.pose)).toContain('closed');
    expect(plan?.steps.map((s) => s.pose)).toContain('aa');
  });
});

describe('making a drawn face', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /**
   * A page that decodes any picture and draws nothing, and the files asked of it.
   *
   * @returns The load to hand the face, and the addresses it was asked for.
   */
  function page() {
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 0;
        src = '';
        decode = () => Promise.resolve();
      },
    );
    vi.stubGlobal('document', {
      createElement: () => ({
        getContext: () => ({
          save: () => undefined,
          restore: () => undefined,
          drawImage: () => undefined,
          getImageData: (_x: number, _y: number, w: number, h: number) => ({
            data: new Uint8ClampedArray(w * h * 4),
          }),
          putImageData: () => undefined,
        }),
      }),
    });
    const asked: string[] = [];
    const load = (address: string): Promise<Blob> => {
      asked.push(new URL(address).pathname);
      return Promise.resolve(new Blob(['a picture']));
    };
    return { asked, load };
  }
  const file = () =>
    parseDrawnFace({
      format: 'gameable-face2d',
      version: 1,
      joint: 'head',
      features: [
        {
          ...feature,
          layerPx: [8, 6],
          poses: { aa: 'aa.png', rest: 'rest.png', closed: 'closed.png' },
        },
      ],
    });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

  it('makes every shape before it is handed back, by the load it is given', async () => {
    const { asked, load } = page();
    const face = await createDrawnFace({ file: file(), base: 'https://cc.example/p/', load });
    expect(asked.sort()).toEqual(['/p/aa.png', '/p/closed.png', '/p/rest.png']);
    expect(face.showing).toEqual({ mouth: 'rest' });
    face.dispose();
  });

  it("with 'between', is handed back on its rest shape and makes the others one at a time", async () => {
    const { asked, load } = page();
    const waits: (() => void)[] = [];
    const between = () => new Promise<void>((resolve) => waits.push(resolve));
    const options = { file: file(), base: 'https://cc.example/p/', load, between, blink: false };
    const face = await createDrawnFace(options);
    await settle();
    expect(asked).toEqual(['/p/rest.png']);
    expect(face.showing).toEqual({ mouth: 'rest' });
    // an open jaw before the open mouth is made: the resting one stays
    const open = { jawOpen: 1 } as unknown as Parameters<typeof face.update>[1];
    for (let t = 0; t < 1; t += 0.1) face.update(t, open);
    expect(face.showing).toEqual({ mouth: 'rest' });
    waits[0]();
    await settle();
    expect(asked).toEqual(['/p/rest.png', '/p/aa.png']);
    for (let t = 1; t < 2; t += 0.1) face.update(t, open);
    expect(face.showing).toEqual({ mouth: 'aa' });
    // gone: nothing more is asked
    face.dispose();
    waits[1]();
    await settle();
    expect(asked).toHaveLength(2);
  });

  it('keeps the shape before one that does not come', async () => {
    const { load } = page();
    const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const face = await createDrawnFace({
      file: file(),
      base: 'https://cc.example/p/',
      load: (address) =>
        address.endsWith('rest.png') ? load(address) : Promise.reject(new Error('404')),
      between: () => Promise.resolve(),
    });
    await settle();
    expect(said).toHaveBeenCalledTimes(2);
    expect(face.showing).toEqual({ mouth: 'rest' });
    face.dispose();
  });
});
