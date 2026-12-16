import { describe, expect, it, vi } from 'vitest';
import { asAudioContext, createFakeAudioContext } from '@gameable/audio/testing';
import {
  createSpeechPlayer,
  faceSpaceOf,
  gnmCoefficients,
  GNM_CLAMP_STD,
  GNM_FRAME_WIDTH,
  GNM_SPACE_DIM,
  parseGnmVoice,
  type SpeechFaceSpace,
} from './playback';

/** A voice file: scale 2, offset 0.5, std 0.1 on every component (so the limit is 3 x 0.1 x 2 = 0.6). */
const FILE = {
  scale: new Array<number>(GNM_FRAME_WIDTH).fill(2),
  offset: new Array<number>(GNM_FRAME_WIDTH).fill(0.5),
  std: new Array<number>(GNM_FRAME_WIDTH).fill(0.1),
};
const codes = (value: number): number[] => new Array<number>(GNM_FRAME_WIDTH).fill(value);

function fakePlayer(options: Parameters<typeof createSpeechPlayer>[3]) {
  const fake = createFakeAudioContext();
  const context = asAudioContext(fake);
  context.createBuffer = (_channels, length, sampleRate) =>
    ({
      duration: length / sampleRate,
      getChannelData: () => new Float32Array(length),
    }) as unknown as AudioBuffer;
  const expression = vi.fn<(weights: Float32Array, space: SpeechFaceSpace) => void>();
  const seen: { space: SpeechFaceSpace; weights: number[] }[] = [];
  expression.mockImplementation((weights, space) => seen.push({ space, weights: [...weights] }));
  const subtitle = vi.fn();
  const player = createSpeechPlayer(
    context,
    { subtitle, gesture: vi.fn(), speaking: vi.fn(), expression, reset: vi.fn() },
    context.destination,
    options,
  );
  return { fake, player, seen, subtitle };
}

it('marks continued subtitles for append-only consumers while preserving the display text', () => {
  const { fake, player, subtitle } = fakePlayer(undefined);
  const chunk = {
    pcm: new Uint8Array(32000),
    text: 'Hello there.',
    frames: [],
    sentenceNum: 0,
  };
  player.enqueue(chunk);
  player.enqueue({ ...chunk, continuation: true });
  fake.currentTime = 0.5;
  player.update();
  fake.currentTime = 1.5;
  player.update();
  expect(subtitle.mock.calls).toEqual([['Hello there.'], ['Hello there.', true]]);
});

it('announces a continued sentence if the first piece expired before a frame update', () => {
  const { fake, player, subtitle } = fakePlayer(undefined);
  const chunk = {
    pcm: new Uint8Array(32000),
    text: 'Hello there.',
    frames: [],
    sentenceNum: 0,
  };
  player.enqueue(chunk);
  player.enqueue({ ...chunk, continuation: true });
  player.enqueue({ ...chunk, sentenceNum: 1 });
  fake.currentTime = 1.5;
  player.update();
  fake.currentTime = 2.5;
  player.update();
  expect(subtitle.mock.calls).toEqual([['Hello there.'], ['Hello there.']]);
});

describe('native face frames', () => {
  it('tells the two widths apart, and takes 383 only when the player takes native frames', () => {
    expect(faceSpaceOf(52, false)).toBe('arkit52');
    expect(faceSpaceOf(52, true)).toBe('arkit52');
    expect(faceSpaceOf(383, true)).toBe('gnm');
    expect(faceSpaceOf(383, false)).toBeNull();
    expect(faceSpaceOf(387, true)).toBeNull();
    expect(faceSpaceOf(0, true)).toBeNull();
  });

  it('reads the voice file and derives the clamp from its std', () => {
    const voice = parseGnmVoice(FILE)!;
    expect(voice.scale[0]).toBe(2);
    expect(voice.offset[382]).toBe(0.5);
    expect(voice.limit![7]).toBeCloseTo(GNM_CLAMP_STD * 0.1 * 2);
    expect(parseGnmVoice({ scale: FILE.scale, offset: FILE.offset })!.limit).toBeUndefined();
    expect(parseGnmVoice({ ...FILE, std: [1] })!.limit).toBeUndefined();
    expect(parseGnmVoice({ ...FILE, scale: [1, 2] })).toBeNull();
    expect(parseGnmVoice({ ...FILE, offset: codes(Number.NaN) })).toBeNull();
    expect(parseGnmVoice(null)).toBeNull();
  });

  it('turns codes into coefficients, scale x (code - offset), held within 3 x std x scale', () => {
    const voice = parseGnmVoice(FILE)!;
    const out = gnmCoefficients(codes(0.6), voice);
    expect(out.length).toBe(GNM_SPACE_DIM);
    expect(out[0]).toBeCloseTo(0.2); // 2 x (0.6 - 0.5), inside the limit
    expect(out[GNM_FRAME_WIDTH]).toBe(0); // the gaze tail stays zero
    expect(gnmCoefficients(codes(5), voice)[3]).toBeCloseTo(0.6); // 9 clamped to +0.6
    expect(gnmCoefficients(codes(-5), voice)[3]).toBeCloseTo(-0.6); // -11 clamped to -0.6
    expect(gnmCoefficients(codes(Number.NaN), voice)[3]).toBe(0);
    const open = parseGnmVoice({ scale: FILE.scale, offset: FILE.offset })!;
    expect(gnmCoefficients(codes(5), open)[3]).toBeCloseTo(9); // no std: no clamp
  });

  it('plays 383-wide frames as gnm coefficients at their own times, eased at the ends', () => {
    const { fake, player, seen } = fakePlayer({ gnmVoice: parseGnmVoice(FILE)! });
    const frames = [0, 1, 2].map((t) => ({
      timeCode: t,
      blendshapeWeights: codes(t === 0 ? 0.5 : t === 1 ? 0.7 : 5),
    }));
    player.enqueue({ pcm: new Uint8Array(3 * 32000), text: 'Ding!', frames });
    fake.currentTime = 0.02 + 0.5; // half way between the first two frames, past the ease-in
    player.update();
    let last = seen.at(-1)!;
    expect(last.space).toBe('gnm');
    expect(last.weights.length).toBe(GNM_SPACE_DIM);
    expect(last.weights[10]).toBeCloseTo(0.2); // half of 2 x (0.7 - 0.5)
    expect(last.weights[GNM_FRAME_WIDTH + 1]).toBe(0);
    fake.currentTime = 0.02 + 1.5; // between the second frame and a clamped third
    player.update();
    last = seen.at(-1)!;
    expect(last.weights[10]).toBeCloseTo((0.4 + 0.6) / 2);
    fake.currentTime = 0.02 + 3 - 0.01; // inside the last 0.15 s: easing out
    player.update();
    expect(seen.at(-1)!.weights[10]).toBeLessThan(0.6);
    expect(seen.at(-1)!.weights[10]).toBeGreaterThan(0);
    fake.currentTime = 4;
    player.update();
    // back to rest in the space it spoke in, then the ARKit rest the player always sends
    expect(seen.at(-2)).toEqual({
      space: 'gnm',
      weights: new Array<number>(GNM_SPACE_DIM).fill(0),
    });
    expect(seen.at(-1)!.space).toBe('arkit52');
  });

  it('plays the audio with a resting face while the voice file is still loading', () => {
    let voice: ReturnType<typeof parseGnmVoice> = null;
    const { fake, player, seen } = fakePlayer({ gnmVoice: () => voice });
    player.enqueue({
      pcm: new Uint8Array(32000),
      text: 'Hi',
      frames: [{ timeCode: 0, blendshapeWeights: codes(0.7) }],
    });
    fake.currentTime = 0.5;
    player.update();
    expect(seen.at(-1)).toEqual({ space: 'arkit52', weights: new Array<number>(52).fill(0) });
    voice = parseGnmVoice(FILE);
    player.enqueue({
      pcm: new Uint8Array(32000),
      text: 'Hi',
      frames: [{ timeCode: 0, blendshapeWeights: codes(0.7) }],
    });
    fake.currentTime = 1.5;
    player.update();
    expect(seen.at(-1)!.space).toBe('gnm');
  });

  it('refuses 383-wide frames without a voice, and a frame of the wrong width, as before', () => {
    const plain = fakePlayer(undefined).player;
    expect(() => {
      plain.enqueue({
        pcm: new Uint8Array(32000),
        text: '',
        frames: [{ timeCode: 0, blendshapeWeights: codes(0.5) }],
      });
    }).toThrow('Invalid facial track');
    const native = fakePlayer({ gnmVoice: parseGnmVoice(FILE)! }).player;
    expect(() => {
      native.enqueue({
        pcm: new Uint8Array(32000),
        text: '',
        frames: [
          { timeCode: 0, blendshapeWeights: codes(0.5) },
          { timeCode: 0.1, blendshapeWeights: new Array<number>(52).fill(0) },
        ],
      });
    }).toThrow('Invalid facial track');
  });

  it('keeps the 52-wide path as it was, even on a player that takes native frames', () => {
    const { fake, player, seen } = fakePlayer({ gnmVoice: parseGnmVoice(FILE)! });
    player.enqueue({
      pcm: new Uint8Array(32000),
      text: 'An alibi',
      frames: [
        { timeCode: 0, blendshapeWeights: new Array<number>(52).fill(0) },
        { timeCode: 1, blendshapeWeights: new Array<number>(52).fill(1) },
      ],
    });
    fake.currentTime = 0.52;
    player.update();
    expect(seen.at(-1)!.space).toBe('arkit52');
    expect(seen.at(-1)!.weights.length).toBe(52);
    expect(seen.at(-1)!.weights[0]).toBeCloseTo(0.5); // no easing on ARKit, as before
  });
});
