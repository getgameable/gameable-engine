/** The page's drawn face (src/drawnFace.ts): when its files are asked, what it hangs on, and what moves it. */
import { describe, expect, it, vi } from 'vitest';

import { pageFace, type PageFaceOptions } from '../src/drawnFace';

type Module = Awaited<ReturnType<NonNullable<PageFaceOptions['load']>>>;
type Made = Parameters<Module['createDrawnFace']>[0];

const BASE = 'https://app.example/play/visit/?visit=/v';
const AT = 'https://cdn.example/pack/character.json';
const JAW = 17;

/**
 * A package on a server, and the engine's part as a stand-in that records what it is given.
 *
 * @param files The descriptor's own list of files.
 * @param blink The owner's setting.
 * @returns The face, what was asked, and what the engine's part was given.
 */
function made(files: Record<string, { src: string }>, blink?: boolean) {
  const asked: string[] = [];
  const fetch = vi.fn((input: RequestInfo | URL) => {
    const address = input instanceof URL ? input.href : (input as string);
    asked.push(address);
    const answer = address.endsWith('character.json')
      ? { files }
      : { joint: 'c_head', features: [{ name: 'mouth', poses: { rest: 'a.png', aa: 'b.png' } }] };
    return Promise.resolve(Response.json(answer));
  });
  const drawing = {
    object: { name: 'face' },
    joint: 'c_head',
    showing: { mouth: 'rest' },
    speak: vi.fn(),
    update: vi.fn(),
    dispose: vi.fn(),
  };
  const create = vi.fn<(options: Made) => Promise<typeof drawing>>(() => Promise.resolve(drawing));
  const load = vi.fn(() =>
    Promise.resolve({
      parseDrawnFace: (raw: unknown) => raw,
      createDrawnFace: create,
      arkitWeights: (w: ArrayLike<number>) => ({ jawOpen: w[JAW] }),
    } as unknown as Module),
  );
  const face = pageFace({
    descriptor: AT,
    fetch,
    base: BASE,
    load,
    ...(blink === undefined ? {} : { blink }),
  });
  return { face, asked, create, load, drawing };
}

const WITH_FACE = {
  'character.ply': { src: 'character.ply' },
  'face2d.json': { src: 'face2d.v3.json' },
  'a.png': { src: 'https://cdn.example/shared/a.111.png' },
};

const bridge = (found = true) => ({ attach: vi.fn(() => (found ? {} : null)) });
type Bridge = Parameters<ReturnType<typeof pageFace>['hang']>[0];

const weights = (jaw: number): number[] => {
  const w = new Array<number>(52).fill(0);
  w[JAW] = jaw;
  return w;
};

describe('a character without a drawn face', () => {
  it('asks for nothing more and loads no code; its files come as they are', async () => {
    const { face, asked, load } = made({ 'character.ply': { src: 'character.ply' } });
    const answer = await face.fetch(AT);
    expect(await answer.json()).toHaveProperty('files');
    const characters = bridge();
    expect(await face.hang(characters as unknown as Bridge, 1)).toBe(false);
    expect(asked).toEqual([AT]);
    expect(load).not.toHaveBeenCalled();
    expect(characters.attach).not.toHaveBeenCalled();
    expect(face.showing).toBeNull();
    // the page calls these every frame whatever the character is
    face.express('arkit52', weights(1));
    face.update(1);
    face.hush();
    face.dispose();
  });
});

describe('a character with a drawn face', () => {
  it('reads it from where the descriptor says each file is, through the fetch it is given', async () => {
    const { face, asked, create } = made(WITH_FACE, false);
    // the loader may ask with a relative address or any other file first
    await face.fetch('https://cdn.example/pack/character.ply');
    expect(asked).toHaveLength(1);
    expect(await (await face.fetch(AT)).json()).toHaveProperty('files');
    await face.fetch(AT);
    await vi.waitFor(() => {
      expect(create).toHaveBeenCalledOnce();
    });
    expect(asked.filter((a) => a.includes('face2d'))).toEqual([
      'https://cdn.example/pack/face2d.v3.json',
    ]);
    const given = create.mock.calls[0][0];
    expect(given.blink).toBe(false);
    expect(given.file.features[0].poses).toEqual({
      rest: 'https://cdn.example/shared/a.111.png',
      aa: 'https://cdn.example/pack/b.png',
    });
    await given.load?.('https://cdn.example/pack/b.png');
    expect(asked.at(-1)).toBe('https://cdn.example/pack/b.png');
  });

  it('makes its other shapes only once the character stands, and hangs on its joint', async () => {
    const { face, create, drawing } = made(WITH_FACE);
    await face.fetch(AT);
    await vi.waitFor(() => {
      expect(create).toHaveBeenCalledOnce();
    });
    const next = vi.fn();
    void create.mock.calls[0][0].between?.().then(next);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(next).not.toHaveBeenCalled();
    const characters = bridge();
    expect(await face.hang(characters as unknown as Bridge, 7)).toBe(true);
    expect(characters.attach).toHaveBeenCalledExactlyOnceWith(7, 'c_head', drawing.object);
    expect(face.showing).toEqual({ mouth: 'rest' });
    await vi.waitFor(() => {
      expect(next).toHaveBeenCalledOnce();
    });
    face.dispose();
    expect(drawing.dispose).toHaveBeenCalledOnce();
  });

  it('is let go when the character has no such joint', async () => {
    const said = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const { face, drawing } = made(WITH_FACE);
    await face.fetch(AT);
    expect(await face.hang(bridge(false) as unknown as Bridge, 1)).toBe(false);
    expect(drawing.dispose).toHaveBeenCalledOnce();
    expect(face.showing).toBeNull();
    said.mockRestore();
  });

  it('moves by the voice: the weights of now, and each sentence planned ahead on the audio clock', async () => {
    const { face, drawing } = made(WITH_FACE);
    await face.fetch(AT);
    await face.hang(bridge() as unknown as Bridge, 1);
    face.update(1);
    expect(drawing.update).toHaveBeenLastCalledWith(1, null);
    face.express('arkit52', weights(0.5));
    face.update(2);
    expect(drawing.update).toHaveBeenLastCalledWith(2, { jawOpen: 0.5 });
    // a head model's own codes say nothing of a drawing
    face.express('arkit52', weights(0));
    face.express('gnm', [1, 1, 1]);
    face.update(3);
    expect(drawing.update).toHaveBeenLastCalledWith(3, null);

    const clock = () => 10;
    const sentence = (at: number, times: number[]) => ({
      text: 'Hello',
      sentenceNum: 0,
      at,
      step: 0.1,
      levels: new Float32Array([0.2, 0.4, 0.6]),
      clock,
      frames: times.map((timeCode) => ({ timeCode, blendshapeWeights: weights(timeCode) })),
    });
    face.sentence(sentence(10, [0, 0.1, 0.25, 0.5]));
    const first = drawing.speak.mock.calls[0][0] as { frames: { t: number; loud: number }[] };
    expect(first.frames.map((f) => [f.t, Number(f.loud.toFixed(1))])).toEqual([
      [10, 0.2],
      [10.1, 0.4],
      [10.25, 0.6],
      [10.5, 0],
    ]);
    // the next one takes over where it starts
    face.sentence(sentence(10.4, [0]));
    const second = drawing.speak.mock.calls[1][0] as { frames: { t: number }[] };
    expect(second.frames.map((f) => f.t)).toEqual([10, 10.1, 10.25, 10.4]);
    face.hush();
    expect(drawing.speak).toHaveBeenLastCalledWith(null);
  });
});
