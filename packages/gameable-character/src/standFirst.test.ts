/**
 * The time between a character standing and the rest of it coming in (its face, the shared clip pack, the shadows'
 * mesh), on the real load: the package and the card's build are doubles, everything else (the rig, the animator, the
 * clips, the waits) is the load's own.
 */
import { Group, PerspectiveCamera, type WebGPURenderer } from 'three/webgpu';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as Aosrig from '@gameable/character/aosrig';
import type { SomaClip } from '@gameable/character/aosrig';
import { parseSomaSkeleton } from '@gameable/character/aosrig';

import { createSharedCharacterSplat, loadGameableCharacter } from './index.js';

const doubles = vi.hoisted(
  (): {
    bundle: unknown;
    buildRuntime: ((bundle: Aosrig.AosrigSplatBundle) => Promise<unknown>) | null;
    checkSink: boolean;
    loadOptions: Aosrig.AosrigSplatLoadOptions | undefined;
  } => ({ bundle: null, buildRuntime: null, checkSink: false, loadOptions: undefined }),
);
vi.mock('@gameable/character/aosrig', async (original) => ({
  ...(await original<typeof Aosrig>()),
  loadAosrigSplatBundle: (
    _url: string,
    _signal: AbortSignal | undefined,
    options: Aosrig.AosrigSplatLoadOptions,
  ) => {
    doubles.loadOptions = options;
    return Promise.resolve(doubles.bundle);
  },
  buildAosrigCharacter: async ({
    bundle,
    makeSink,
  }: Parameters<typeof Aosrig.buildAosrigCharacter>[0]) => {
    const capacity =
      bundle.descriptor.splatCount +
      (bundle.cloth ? (await original<typeof Aosrig>()).clothRowCount(bundle.cloth.manifest) : 0);
    const sink = doubles.checkSink
      ? await makeSink({ capacity, kernel: 'studio', colorSpace: 'srgb' })
      : { object3D: new Group(), setColorScale: () => undefined, dispose: () => undefined };
    if ('allocate' in sink) sink.allocate(capacity);
    return { runtime: await doubles.buildRuntime?.(bundle), sink, teethSink: null };
  },
  prepareCharacterPrograms: () => undefined,
}));

// A figure of six joints, one over another, and a clip of it standing still.
const JOINTS = ['Root', 'Hips', 'Chest', 'Neck1', 'Neck2', 'Head'];
const skeleton = parseSomaSkeleton(
  {
    format: 'aosrig-v2',
    joints: JOINTS.map((name, i) => ({
      name,
      parent: i - 1,
      local_position: [0, i === 0 ? 0 : 0.3, 0],
      local_rotation_xyzw: [0, 0, 0, 1],
      inverse_bind_matrix_row_major: [
        [1, 0, 0, 0],
        [0, 1, 0, -0.3 * i],
        [0, 0, 1, 0],
        [0, 0, 0, 1],
      ],
    })),
  },
  JOINTS,
);
const named = (name: string): SomaClip => ({
  name,
  loop: true,
  fps: 30,
  frames: 31,
  bones: new Map([
    ['Hips', Float32Array.from({ length: 31 * 4 }, (_, i) => (i % 4 === 3 ? 1 : 0))],
  ]),
  root: Float32Array.from({ length: 31 * 3 }, (_, i) => (i % 3 === 1 ? 0.3 : 0)),
  speed: 0,
  locomotion: false,
  gait: null,
  floor: false,
  contacts: null,
});

const renderer = {
  _initialized: true,
  backend: { isWebGPUBackend: true },
} as unknown as WebGPURenderer;
const camera = new PerspectiveCamera();

// A promise and its end.
function gate<T>() {
  let open!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

// a turn of the page's queue, for the chains under way
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

// whether a promise has resolved by now
async function settled(promise: Promise<unknown>): Promise<boolean> {
  let done = false;
  void promise.then(() => {
    done = true;
  });
  await settle();
  return done;
}

vi.mock('@gameable/splat', async (original) => ({
  ...(await original<typeof import('@gameable/splat')>()),
  createAnimatedSplat: (_renderer: unknown, { capacity }: { capacity: number }) => {
    let used = 0;
    return Promise.resolve({
      object3D: new Group(),
      capacity,
      get available() {
        return capacity - used;
      },
      get largestFree() {
        return capacity - used;
      },
      allocate(count: number) {
        if (count > capacity - used)
          throw new RangeError(`cannot allocate ${String(count)} rows in ${String(capacity)}`);
        used += count;
        return { count, offset: 0 };
      },
      free(range: { count: number }) {
        used -= range.count;
      },
      clearSlots() {},
      setColorScale() {},
      dispose() {},
    });
  },
}));

function makeRuntime(inPlace: boolean) {
  const installed = vi.fn<(bytes: ArrayBuffer | null) => Promise<void>>().mockResolvedValue();
  const runtime = {
    uvAttachmentFrom: null as 'package' | null,
    facePackageDecoder: null as Aosrig.AosrigSplatRuntime['facePackageDecoder'],
    async setUvAttachment(bytes: ArrayBuffer | null) {
      await installed(bytes);
      if (runtime.facePackageDecoder) {
        runtime.facePackageDecoder.applied = false;
        runtime.facePackageDecoder.block = null;
      }
      runtime.uvAttachmentFrom = null;
    },
    async setPackageUvAttachment(
      uv: Parameters<NonNullable<Aosrig.AosrigSplatRuntime['setPackageUvAttachment']>>[0],
    ) {
      if (uv.uvAttachment) {
        await installed(new Uint8Array(uv.uvAttachment).buffer);
        runtime.uvAttachmentFrom = 'package';
      }
      runtime.facePackageDecoder = uv.faceDecoder
        ? { info: uv.faceDecoder.info, block: uv.faceDecoder.block, applied: true, reason: null }
        : uv.faceDecoderRefused
          ? { ...uv.faceDecoderRefused, applied: false, block: null }
          : null;
    },
    faceDecoder: () => (runtime.facePackageDecoder?.applied ? { rows: 1, uncovered: 0 } : null),
  };
  const complete = Object.assign(runtime, {
    mapper: { dim: 4, map: () => undefined },
    render: () => undefined,
    setAntialiased: () => undefined,
    ...(inPlace ? { setExpressionTable: () => Promise.resolve() } : {}),
    hair: null,
    cloth: { reset: vi.fn() },
    dispose: vi.fn(),
  });
  return { runtime: complete, installed };
}

// a character standing: its idle and run are its own, the pack and the face still to come
async function standing(
  later: Record<string, unknown> = {},
  inPlace = true,
  options: Parameters<typeof loadGameableCharacter>[2] = {},
  cloth?: Aosrig.AosrigSplatBundle['cloth'],
  loadRenderer = renderer,
) {
  const pack = gate<SomaClip[]>();
  const head = gate<Uint8Array>();
  const asked: string[] = [];
  const { runtime, installed } = makeRuntime(inPlace);
  const rebuilt = makeRuntime(true);
  doubles.buildRuntime = async (bundle) => {
    if (bundle.later) return runtime;
    await rebuilt.runtime.setPackageUvAttachment(bundle);
    return rebuilt.runtime;
  };
  doubles.bundle = {
    descriptor: {
      splatCount: 1,
      jointNames: JOINTS,
      plyToCharacter: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
      faceDecoder: DEC1_INFO,
      sharedClips: { src: 'pack.json', sha256: '', format: 'soma-clips', clips: ['wave', 'bow'] },
    },
    files: new Map(),
    cloth,
    soma: { skeleton, clips: [named('idle'), named('run')] },
    later: {
      head: () => {
        asked.push('head');
        return head.promise;
      },
      uvAttachment: null,
      uvAntialiased: null,
      sharedClips: () => {
        asked.push('pack');
        return pack.promise;
      },
      body: null,
      ...later,
    },
  };
  const character = await loadGameableCharacter(
    loadRenderer,
    'https://example.test/character.json',
    {
      attachPass: false,
      ...options,
    },
  );
  return {
    character,
    pack,
    head,
    asked,
    installed,
    rebuilt,
    runtime,
    frame: () => {
      character.update(1 / 60, camera);
    },
  };
}

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  doubles.checkSink = false;
  vi.restoreAllMocks();
});

it.each([2, 3])(
  'reserves every cloth row before choosing a shared sink of capacity %i',
  async (capacity) => {
    doubles.checkSink = true;
    const shared = await createSharedCharacterSplat(renderer, { capacity });
    const manifest = new TextEncoder().encode(
      JSON.stringify({ format: 'aosrig-cloth', pieces: [{ count: 2 }] }),
    );
    try {
      const { character } = await standing({}, true, { shared }, { manifest, files: new Map() });
      expect(shared.available).toBe(capacity === 2 ? 2 : 0);
      character.dispose();
      expect(shared.available).toBe(capacity);
    } finally {
      shared.dispose();
    }
  },
);

it('does not fetch cloth for the standalone WebGL2 fallback', async () => {
  const fallback = {
    _initialized: true,
    backend: { isWebGLBackend: true },
  } as unknown as WebGPURenderer;
  const { character } = await standing({}, true, { cloth: true }, undefined, fallback);
  character.dispose();
  expect(doubles.loadOptions?.cloth).toBe(false);
});

it('exposes the active cloth runtime after a two-runtime face swap', async () => {
  const { character, frame, head, rebuilt, runtime } = await standing(
    { uvAttachment: () => Promise.resolve(PACKAGE_UV) },
    false,
  );
  try {
    expect(character.cloth).toBe(runtime.cloth);
    frame();
    head.open(new Uint8Array(1));
    await vi.waitFor(() => {
      expect(rebuilt.installed).toHaveBeenCalled();
    });
    frame();
    frame();
    await character.faceReady;
    expect(runtime.dispose).toHaveBeenCalledOnce();
    character.cloth?.reset();
    expect(rebuilt.runtime.cloth.reset).toHaveBeenCalledOnce();
    expect(runtime.cloth.reset).not.toHaveBeenCalled();
  } finally {
    character.dispose();
  }
});

describe('a clip played before the shared pack is in', () => {
  it('plays when the pack is in', async () => {
    const { character, pack, frame } = await standing();
    character.play('wave');
    expect(character.clip).toBe('idle');
    frame();
    pack.open([named('wave')]);
    await character.clipsReady;
    await settle();
    expect(character.clip).toBe('wave');
    character.dispose();
  });

  it('is dropped for a clip played after it', async () => {
    const { character, pack, frame } = await standing();
    character.play('wave');
    character.play('run');
    expect(character.clip).toBe('run');
    frame();
    pack.open([named('wave')]);
    await character.clipsReady;
    await settle();
    expect(character.clip).toBe('run');
    character.dispose();
  });

  it('is dropped for a later one that waits too', async () => {
    const { character, pack, frame } = await standing();
    character.play('wave');
    character.play('bow');
    frame();
    pack.open([named('wave'), named('bow')]);
    await character.clipsReady;
    await settle();
    expect(character.clip).toBe('bow');
    character.dispose();
  });

  it('waits though the package does not list it, and is said when the pack has none either', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { character, pack, frame } = await standing();
    expect(() => {
      character.play('salute');
    }).not.toThrow();
    frame();
    pack.open([named('salute')]);
    await character.clipsReady;
    await settle();
    expect(character.clip).toBe('salute');
    // after the pack is in, a clip it does not have is refused at once, as ever
    expect(() => {
      character.play('nowhere');
    }).toThrow(/no clip "nowhere"/);
    character.dispose();

    const other = await standing();
    other.character.play('nowhere');
    other.frame();
    other.pack.open([named('wave')]);
    await other.character.clipsReady;
    await settle();
    expect(other.character.clip).toBe('idle');
    expect(warn.mock.calls.flat().join(' ')).toMatch(/no clip "nowhere"/);
    other.character.dispose();
  });
});

describe('a character disposed before all of it is in', () => {
  it('settles what its host waits for, and asks for nothing more', async () => {
    const { character, asked } = await standing();
    expect(await settled(character.faceReady)).toBe(false);
    expect(await settled(character.clipsReady)).toBe(false);
    character.dispose();
    expect(await settled(character.faceReady)).toBe(true);
    expect(await settled(character.clipsReady)).toBe(true);
    expect(asked).toEqual([]);
  });

  it('settles them too when it goes while its face is on its way', async () => {
    const { character, head, pack, asked, frame } = await standing();
    frame();
    await settle();
    expect(asked.sort()).toEqual(['head', 'pack']);
    character.dispose();
    expect(await settled(character.faceReady)).toBe(true);
    head.open(new Uint8Array(1));
    pack.open([named('wave')]);
    await settle();
    expect(await settled(character.clipsReady)).toBe(true);
    expect(character.clips).toEqual(['idle', 'run']);
  });
});

describe('the shadows of a character that stands first', () => {
  it('are tried again, when turned on again, after the mesh did not come', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let asks = 0;
    const { character } = await standing({
      body: () => {
        asks += 1;
        return Promise.reject(new Error('the line dropped'));
      },
    });
    character.castShadow = true;
    await settle();
    expect(asks).toBe(1);
    expect(warn.mock.calls.flat().join(' ')).toMatch(/casts no shadow/);
    // (said again every frame by an app that sets it every frame: not asked for again)
    character.castShadow = true;
    await settle();
    expect(asks).toBe(1);
    character.castShadow = false;
    character.castShadow = true;
    await settle();
    expect(asks).toBe(2);
    character.dispose();
  });
});

const DEC1_INFO = {
  src: 'uvbind.bin',
  at: 32,
  rows: 1,
  cage: { src: 'cage.bin', sha256: 'a'.repeat(64) },
  remap: { src: 'remap.json', sha256: 'a'.repeat(64) },
  basis: { src: 'basis.bin', sha256: 'a'.repeat(64) },
};
const PACKAGE_UV = {
  uvAttachment: Uint8Array.of(1),
  faceDecoder: { info: DEC1_INFO, rows: Uint32Array.of(0), block: Uint8Array.of(3) },
};

describe('deferred package UV attachment', () => {
  it.each([null, Uint8Array.of(2).buffer])('keeps a completed caller write (%s)', async (bytes) => {
    const uv = gate<typeof PACKAGE_UV>();
    const { character, frame, head, installed } = await standing({
      uvAttachment: () => uv.promise,
    });
    await character.setUvAttachment(bytes);
    frame();
    head.open(new Uint8Array(1));
    uv.open(PACKAGE_UV);
    await character.faceReady;
    expect(installed.mock.calls).toEqual([[bytes]]);
    expect(character.uvAttachmentFrom).toBeNull();
    expect(character.facePackageDecoder?.applied).toBe(false);
    expect(character.takeFaceDecoderBlock()).toBeNull();
    character.dispose();
  });

  it.each([null, Uint8Array.of(2).buffer])(
    'keeps a caller write (%s) made during sliced installation',
    async (bytes) => {
      const packing = gate<undefined>();
      const { character, frame, head, installed } = await standing({
        uvAttachment: () => Promise.resolve(PACKAGE_UV),
      });
      installed.mockReturnValueOnce(packing.promise);
      frame();
      head.open(new Uint8Array(1));
      await vi.waitFor(() => {
        expect(installed).toHaveBeenCalledExactlyOnceWith(PACKAGE_UV.uvAttachment.buffer);
      });
      const caller = character.setUvAttachment(bytes);
      packing.open(undefined);
      await character.faceReady;
      await caller;
      expect(installed.mock.calls).toEqual([[PACKAGE_UV.uvAttachment.buffer], [bytes]]);
      expect(character.uvAttachmentFrom).toBeNull();
      expect(character.facePackageDecoder?.applied).toBe(false);
      expect(character.takeFaceDecoderBlock()).toBeNull();
      character.dispose();
    },
  );

  it('carries a completed caller replacement across a two-runtime face swap', async () => {
    const { character, frame, head, rebuilt } = await standing(
      { uvAttachment: () => Promise.resolve(PACKAGE_UV) },
      false,
    );
    const bytes = Uint8Array.of(2).buffer;
    await character.setUvAttachment(bytes);
    frame();
    head.open(new Uint8Array(1));
    await vi.waitFor(() => {
      expect(rebuilt.installed.mock.calls).toEqual([[PACKAGE_UV.uvAttachment.buffer], [bytes]]);
    });
    frame();
    frame();
    await character.faceReady;
    expect(character.uvAttachmentFrom).toBeNull();
    expect(character.facePackageDecoder?.applied).toBe(false);
    expect(character.takeFaceDecoderBlock()).toBeNull();
    character.dispose();
  });

  it.each([false, true])(
    'keeps the package DEC1 block when a caller write rejects (during install: %s)',
    async (during) => {
      const packing = gate<undefined>();
      const { character, frame, head, installed } = await standing({
        uvAttachment: () => Promise.resolve(PACKAGE_UV),
      });
      if (during) {
        installed.mockReturnValueOnce(packing.promise);
        frame();
        head.open(new Uint8Array(1));
        await vi.waitFor(() => {
          expect(installed).toHaveBeenCalledTimes(1);
        });
      }
      installed.mockRejectedValueOnce(new Error('bad caller binding'));
      const rejected = expect(character.setUvAttachment(Uint8Array.of(2).buffer)).rejects.toThrow(
        'bad caller binding',
      );
      if (during) packing.open(undefined);
      await rejected;
      if (!during) {
        frame();
        head.open(new Uint8Array(1));
      }
      await character.faceReady;
      expect(character.uvAttachmentFrom).toBe('package');
      expect(character.facePackageDecoder?.applied).toBe(true);
      expect(character.takeFaceDecoderBlock()).toEqual(PACKAGE_UV.faceDecoder.block.buffer);
      expect(character.takeFaceDecoderBlock()).toBeNull();
      character.dispose();
    },
  );
});
