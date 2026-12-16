/** The public face API copies native frames into reusable Animator state buffers. */
import { loadAosrigSplatBundle, buildAosrigCharacter } from '@gameable/character/aosrig';
import { arkitIndex, createAnimator } from '@gameable/animation';
import { Group, type WebGPURenderer } from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  loadGameableCharacter,
  type GameableCharacter,
  type LoadGameableCharacterOptions,
} from './index.js';

const head = vi.hoisted(() => ({ dim: 383 }));

vi.mock('@gameable/animation', async (original) => {
  const actual = await original<typeof import('@gameable/animation')>();
  return { ...actual, createAnimator: vi.fn(actual.createAnimator) };
});

// Keep the real loader and Animator; replace file/GPU work with an empty rig and sink.
vi.mock('@gameable/character/aosrig', async (original) => {
  const actual = await original<typeof import('@gameable/character/aosrig')>();
  return {
    ...actual,
    loadAosrigSplatBundle: vi.fn(() =>
      Promise.resolve({
        descriptor: { splatCount: 0 },
        files: new Map(),
        soma: { skeleton: {}, clips: [] },
      }),
    ),
    createSomaRig: () => ({ root: new Group(), bones: [] }),
    characterMeasures: () => null,
    buildAosrigCharacter: vi.fn(() =>
      Promise.resolve({
        runtime: {
          mapper: { dim: head.dim, map: (_input: Float32Array, out: Float32Array) => out.fill(0) },
          setAntialiased: vi.fn(),
          setUvAttachment: vi.fn(() => Promise.resolve()),
          faceDecoder: vi.fn(() => null),
          setJointAffines: vi.fn(),
          setEyeShear: vi.fn(),
          dispose() {},
        },
        sink: { object3D: new Group(), setColorScale() {}, dispose() {} },
        teethSink: null,
      }),
    ),
  };
});

const characters: GameableCharacter[] = [];
afterEach(() => {
  for (const character of characters) character.dispose();
  characters.length = 0;
  vi.clearAllMocks();
});

async function load(dim: number, options: LoadGameableCharacterOptions = {}) {
  head.dim = dim;
  const renderer = {
    _initialized: true,
    backend: { isWebGLBackend: false },
  } as unknown as WebGPURenderer;
  const character = await loadGameableCharacter(
    renderer,
    'https://example.test/character.json',
    options,
  );
  characters.push(character);
  const animator = vi.mocked(createAnimator).mock.results.at(-1)!.value as ReturnType<
    typeof createAnimator
  >;
  const setState = vi.spyOn(animator, 'setState');
  return { character, animator, setState };
}

describe('GameableCharacter native expressions', () => {
  it.each([
    ['gnm', 383],
    ['gnm68', 68],
    ['arkit52', 52],
  ] as const)('reports %s and its dimension %i', async (kind, dim) => {
    const { character } = await load(dim);
    expect(character.expressionSpace).toEqual({ kind, dim });
  });

  it.each([383, 68])(
    'copies signed %i-channel frames into reusable Animator state',
    async (dim) => {
      const { character, setState, animator } = await load(dim);
      const frame = new Float32Array(dim).fill(-0.5);
      frame[0] = 2.5;
      character.setExpression('native', frame);
      const expression = setState.mock.lastCall![0].expression!;
      expect(expression).not.toBe(frame);
      expect(expression).toEqual(frame);
      animator.update(0);
      expect(animator.expression).toEqual(frame);
      frame[0] = -3;
      expect(expression[0]).toBe(2.5);
      character.setExpression('native', frame);
      expect(setState.mock.lastCall![0].expression).toBe(expression);
      expect(expression[0]).toBe(-3);
    },
  );

  it('zeros non-finite coefficients', async () => {
    const { character, setState } = await load(68);
    const frame = new Float32Array(68).fill(0.25);
    frame.set([NaN, Infinity, -Infinity, -2]);
    character.setExpression('native', frame);
    const expression = setState.mock.lastCall![0].expression!;
    expect(Array.from(expression.slice(0, 5))).toEqual([0, 0, 0, -2, 0.25]);
  });

  it.each([0, 52, 67, 69, 383])(
    'refuses a native frame of length %i for a 68-channel head',
    async (length) => {
      const { character, setState } = await load(68);
      expect(() => {
        character.setExpression('native', new Float32Array(length));
      }).toThrow(
        `native weights length ${String(length)} must equal the character's expression dimension 68`,
      );
      expect(setState).not.toHaveBeenCalled();
    },
  );

  it('switches in both directions and reuses the ARKit and native buffers', async () => {
    const { character, setState } = await load(383);
    character.setExpression('arkit52', { jawOpen: 2, eyeBlinkLeft: 1 });
    const arkit = setState.mock.lastCall![0].expression!;
    expect(arkit.length).toBe(52);
    expect(arkit[arkitIndex('JawOpen')]).toBe(1);
    expect(arkit[arkitIndex('EyeBlinkLeft')]).toBe(1);
    character.setExpression('native', new Float32Array(383).fill(-2));
    const native = setState.mock.lastCall![0].expression!;
    expect(native).not.toBe(arkit);
    character.setExpression('arkit52', new Float32Array(52).fill(0.5));
    expect(setState.mock.lastCall![0].expression).toBe(arkit);
    expect(arkit).toEqual(new Float32Array(52).fill(0.5));
    character.setExpression('native', new Float32Array(383).fill(3));
    expect(setState.mock.lastCall![0].expression).toBe(native);
    expect(native).toEqual(new Float32Array(383).fill(3));
  });

  it('says when a frame carries the eyes, for that frame only', async () => {
    const { character, setState } = await load(383);
    character.setExpression('native', new Float32Array(383), { eyes: true });
    expect(setState.mock.lastCall![0].expressionEyes).toBe(true);
    character.setExpression('native', new Float32Array(383));
    expect(setState.mock.lastCall![0].expressionEyes).toBe(false);
    character.setExpression('arkit52', { eyeBlinkLeft: 1 }, { eyes: true });
    expect(setState.mock.lastCall![0].expressionEyes).toBe(true);
    character.setExpression('arkit52', { jawOpen: 0.5 });
    expect(setState.mock.lastCall![0].expressionEyes).toBe(false);
  });

  it('refuses native input on an ARKit head', async () => {
    const { character, setState } = await load(52);
    expect(() => {
      character.setExpression('native', new Float32Array(52));
    }).toThrow("this character's expression space is arkit52");
    expect(setState).not.toHaveBeenCalled();
    character.setExpression('arkit52', { jawOpen: 0.5 });
    expect(setState.mock.lastCall![0].expression![arkitIndex('JawOpen')]).toBe(0.5);
  });
});

describe('GameableCharacter frozen mouth load option', () => {
  it.each(['frame', 'studio'] as const)(
    'forwards %s mouth motion independently of the mouth draw',
    async (mouthMotion) => {
      await load(383, { mouth: false, mouthMotion });
      expect(vi.mocked(buildAosrigCharacter).mock.lastCall?.[0]).toMatchObject({
        mouth: false,
        mouthMotion,
      });
    },
  );
  it('omits mouth motion by default', async () => {
    await load(383);
    expect(vi.mocked(buildAosrigCharacter).mock.lastCall?.[0]).not.toHaveProperty('mouthMotion');
  });
  it.each(['plain', 'textured'] as const)(
    'loads the %s mesh and enables its draw even with mouth false',
    async (mouthMesh) => {
      await load(383, { mouth: false, mouthMesh });
      expect(vi.mocked(loadAosrigSplatBundle).mock.lastCall?.[2]).toMatchObject({
        mouth: true,
        mouthMesh,
        teeth: false,
      });
      expect(vi.mocked(buildAosrigCharacter).mock.lastCall?.[0]).toMatchObject({
        mouth: true,
        mouthSettings: { mode: mouthMesh },
      });
    },
  );
  it('preserves the default and the existing teeth option', async () => {
    await load(383);
    expect(vi.mocked(loadAosrigSplatBundle).mock.lastCall?.[2]).not.toHaveProperty('mouthMesh');
    expect(vi.mocked(buildAosrigCharacter).mock.lastCall?.[0]).toMatchObject({ mouth: false });
    await load(383, { mouth: true });
    expect(vi.mocked(loadAosrigSplatBundle).mock.lastCall?.[2]).toMatchObject({ teeth: true });
    expect(vi.mocked(buildAosrigCharacter).mock.lastCall?.[0]).toMatchObject({ mouth: true });
  });
});

describe('GameableCharacter surface overrides', () => {
  it('forwards both independent APIs and clears to the runtime, stopping after disposal', async () => {
    const { character } = await load(383);
    const built = await (vi.mocked(buildAosrigCharacter).mock.results.at(-1)!.value as ReturnType<
      typeof buildAosrigCharacter
    >);
    const names = ['Head'];
    const affines = new Float32Array(12);
    const eyes = {
      left: { centre: [0, 0, 0] as const, radius: 1, shear: [0.1, 0, 0] as const },
      right: { centre: [3, 0, 0] as const, radius: 1, shear: [0, 0.1, 0] as const },
    };
    character.setJointAffines(names, affines);
    character.setEyeShear(eyes);
    expect(built.runtime.setJointAffines).toHaveBeenCalledWith(names, affines);
    expect(built.runtime.setEyeShear).toHaveBeenCalledWith(eyes);
    character.setJointAffines([], null);
    character.setEyeShear(null);
    expect(built.runtime.setJointAffines).toHaveBeenLastCalledWith([], null);
    expect(built.runtime.setEyeShear).toHaveBeenLastCalledWith(null);
    character.dispose();
    character.setJointAffines(names, affines);
    character.setEyeShear(eyes);
    expect(built.runtime.setJointAffines).toHaveBeenCalledTimes(2);
    expect(built.runtime.setEyeShear).toHaveBeenCalledTimes(2);
  });
});

describe('GameableCharacter runtime UV attachment', () => {
  it('is opt-in, forwards bytes and clear, and stops after disposal', async () => {
    const { character } = await load(383);
    const built = await (vi.mocked(buildAosrigCharacter).mock.results.at(-1)!.value as ReturnType<
      typeof buildAosrigCharacter
    >);
    expect(built.runtime.setUvAttachment).not.toHaveBeenCalled();
    const bytes = new ArrayBuffer(32);
    await character.setUvAttachment(bytes);
    expect(built.runtime.setUvAttachment).toHaveBeenLastCalledWith(bytes);
    await character.setUvAttachment(null);
    expect(built.runtime.setUvAttachment).toHaveBeenLastCalledWith(null);
    character.dispose();
    await character.setUvAttachment(bytes);
    expect(built.runtime.setUvAttachment).toHaveBeenCalledTimes(2);
  });
});

describe('GameableCharacter package decoder block', () => {
  async function loadWithPackageDecoder() {
    const { character } = await load(383);
    const { runtime } = (await vi.mocked(buildAosrigCharacter).mock.results.at(-1)!
      .value) as Awaited<ReturnType<typeof buildAosrigCharacter>>;
    const file = { src: 'sidecar.bin', sha256: 'a'.repeat(64) };
    const block = Uint8Array.of(68, 69, 67, 49);
    const decoder = {
      info: { src: 'uvbind.bin', at: 32, rows: 1, cage: file, remap: file, basis: file },
      applied: true,
      reason: null,
      block,
    };
    runtime.facePackageDecoder = decoder;
    runtime.uvAttachmentFrom = 'package';
    vi.mocked(runtime.faceDecoder).mockReturnValue({ rows: 1, uncovered: 0 });
    return { character, runtime, block };
  }

  it('hands out the active package block once, even after a failed replacement', async () => {
    const { character, runtime, block } = await loadWithPackageDecoder();
    vi.mocked(runtime.setUvAttachment).mockRejectedValueOnce(new Error('compile failed'));
    await expect(character.setUvAttachment(new ArrayBuffer(32))).rejects.toThrow('compile failed');
    expect(character.facePackageDecoder?.applied).toBe(true);
    expect(new Uint8Array(character.takeFaceDecoderBlock()!)).toEqual(block);
    expect(character.takeFaceDecoderBlock()).toBeNull();
  });

  it.each([new ArrayBuffer(32), null])(
    'withholds the old package block after setUvAttachment(%s)',
    async (bytes) => {
      const { character, runtime } = await loadWithPackageDecoder();
      vi.mocked(runtime.setUvAttachment).mockImplementationOnce(() => {
        runtime.uvAttachmentFrom = null;
        runtime.facePackageDecoder!.applied = false;
        vi.mocked(runtime.faceDecoder).mockReturnValue(bytes ? { rows: 1, uncovered: 0 } : null);
        return Promise.resolve();
      });
      await character.setUvAttachment(
        bytes,
        bytes ? { decoderRows: Uint32Array.of(0) } : undefined,
      );
      expect(character.facePackageDecoder?.applied).toBe(false);
      expect(character.takeFaceDecoderBlock()).toBeNull();
    },
  );
});

it('forwards explicit AA controls and ignores them after disposal', async () => {
  const { character } = await load(68);
  const built = (await vi.mocked(buildAosrigCharacter).mock.results.at(-1)!.value) as Awaited<
    ReturnType<typeof buildAosrigCharacter>
  >;
  expect(built.runtime.setAntialiased).not.toHaveBeenCalled();
  character.setAntialiased(true);
  expect(built.runtime.setAntialiased).toHaveBeenLastCalledWith(true);
  character.setAntialiased(false);
  expect(built.runtime.setAntialiased).toHaveBeenLastCalledWith(false);
  character.dispose();
  character.setAntialiased(true);
  expect(built.runtime.setAntialiased).toHaveBeenCalledTimes(2);
});
