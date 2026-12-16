/**
 * The load refuses a renderer it cannot draw on, with a message that says so: a renderer that has
 * not been initialised, and the WebGL2 fallback when the app refuses it. Drawing nothing would be the
 * failure with no symptom.
 */
import { createAnimator, createLifeLayer, readLifeSetting } from '@gameable/animation';
import { createSomaRig, loadAosrigSplatBundle } from '@gameable/character/aosrig';
import { Bone, Group, PerspectiveCamera, type WebGPURenderer } from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  GameableCharacterError,
  isSoftwareRenderer,
  loadGameableCharacter,
  pageAllowsSoftwareRenderer,
  type GameableCharacter,
  type LoadGameableCharacterOptions,
} from './index.js';

vi.mock('@gameable/animation', async (original) => {
  const actual = await original<typeof import('@gameable/animation')>();
  return {
    ...actual,
    createAnimator: vi.fn(actual.createAnimator),
    createLifeLayer: vi.fn(actual.createLifeLayer),
  };
});

vi.mock('@gameable/character/aosrig', async (original) => {
  const actual = await original<typeof import('@gameable/character/aosrig')>();
  return {
    ...actual,
    loadAosrigSplatBundle: vi.fn(actual.loadAosrigSplatBundle),
    createSomaRig: vi.fn(() => ({ root: new Group(), bones: [] })),
    characterMeasuresSliced: () => Promise.resolve(null),
    buildAosrigCharacter: () =>
      Promise.resolve({
        runtime: {
          mapper: { dim: 383, map: (_input: Float32Array, out: Float32Array) => out.fill(0) },
          render() {},
          dispose() {},
        },
        sink: { object3D: new Group(), setColorScale() {}, dispose() {} },
        teethSink: null,
      }),
  };
});

describe('loadGameableCharacter', () => {
  it('refuses the WebGL2 fallback with webgpu-required when told to', async () => {
    const renderer = {
      _initialized: true,
      backend: { isWebGLBackend: true },
    } as unknown as WebGPURenderer;
    const load = loadGameableCharacter(renderer, 'https://example.test/character.json', {
      allowWebGL: false,
    });
    await expect(load).rejects.toBeInstanceOf(GameableCharacterError);
    await expect(load).rejects.toMatchObject({ code: 'webgpu-required' });
    await expect(load).rejects.toThrow(/allowWebGL: false/);
  });

  it('refuses a renderer before init() with renderer-not-ready', async () => {
    // As three makes one: the backend exists from the constructor, `init()` has not run.
    const renderer = {
      _initialized: false,
      backend: { isWebGLBackend: false },
    } as unknown as WebGPURenderer;
    await expect(
      loadGameableCharacter(renderer, 'https://example.test/character.json'),
    ).rejects.toMatchObject({ code: 'renderer-not-ready' });
  });
  it('refuses a software renderer with software-renderer, unless told to draw anyway', async () => {
    const gl = {
      RENDERER: 1,
      getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 2 }),
      getParameter: (p: number) =>
        p === 2
          ? 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)'
          : 'WebKit WebGL',
    };
    const renderer = {
      _initialized: true,
      backend: { isWebGLBackend: true, gl },
    } as unknown as WebGPURenderer;
    expect(isSoftwareRenderer(renderer)).toBe(true);
    await expect(
      loadGameableCharacter(renderer, 'https://example.test/character.json'),
    ).rejects.toMatchObject({ code: 'software-renderer' });
    // told to draw anyway: it gets past the check (and fails later, on the fetch)
    await expect(
      loadGameableCharacter(renderer, 'https://no.such.host.invalid/character.json', {
        allowSoftwareRenderer: true,
      }),
    ).rejects.toMatchObject({ code: 'load-failed' });
  });

  it('lets the page opt in to a software renderer, and an explicit option still wins', async () => {
    const renderer = {
      _initialized: true,
      backend: { device: { adapterInfo: { isFallbackAdapter: true } } },
    } as unknown as WebGPURenderer;
    const page = globalThis as { __gameableAllowSoftwareRenderer?: unknown };
    expect(pageAllowsSoftwareRenderer()).toBe(false);
    page.__gameableAllowSoftwareRenderer = true;
    try {
      expect(pageAllowsSoftwareRenderer()).toBe(true);
      // the page allows it: past the check, failing later on the fetch
      await expect(
        loadGameableCharacter(renderer, 'https://no.such.host.invalid/character.json'),
      ).rejects.toMatchObject({ code: 'load-failed' });
      // the app said no: refused all the same
      await expect(
        loadGameableCharacter(renderer, 'https://no.such.host.invalid/character.json', {
          allowSoftwareRenderer: false,
        }),
      ).rejects.toMatchObject({ code: 'software-renderer' });
    } finally {
      delete page.__gameableAllowSoftwareRenderer;
    }
  });

  it('tells a WebGPU fallback adapter, and a real GPU, apart', () => {
    const webgpu = (info: Record<string, unknown>): WebGPURenderer =>
      ({ backend: { device: { adapterInfo: info } } }) as unknown as WebGPURenderer;
    expect(isSoftwareRenderer(webgpu({ isFallbackAdapter: true }))).toBe(true);
    expect(isSoftwareRenderer(webgpu({ vendor: 'google', architecture: 'swiftshader' }))).toBe(
      true,
    );
    expect(isSoftwareRenderer(webgpu({ vendor: 'nvidia', architecture: 'ada' }))).toBe(false);
  });
});

describe('loadGameableCharacter blink rows and life', () => {
  let character: GameableCharacter | undefined;

  afterEach(() => {
    character?.dispose();
    character = undefined;
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  async function load(options?: LoadGameableCharacterOptions) {
    vi.mocked(loadAosrigSplatBundle).mockResolvedValueOnce({
      descriptor: {
        format: 'aosrig-splat',
        version: 2,
        rig: 'aosrig-v2',
        renderer: 'webgpu',
        units: 'm',
        splatCount: 0,
        headVertexCount: 0,
        jointNames: [],
        files: {},
        plyToCharacter: [],
        bounds: { center: [0, 0, 0], radius: 1 },
        life: { level: 'lively' },
        holds: { arms: true, at: 'rest', joints: ['LeftShoulder'] },
      },
      files: new Map(),
      level: { package: 'test', name: null, points: 0 },
      soma: {
        skeleton: {
          joints: [],
          names: [],
          hips: -1,
          floorY: 0,
          groundOffset: 0,
          segments: [],
          helpers: [],
        },
        clips: [],
      },
    });
    const renderer = {
      _initialized: true,
      backend: { isWebGLBackend: false },
    } as unknown as WebGPURenderer;
    character = await loadGameableCharacter(
      renderer,
      'https://example.test/character.json',
      options,
    );
    return character;
  }

  function useSomaBody(missing?: string) {
    const root = new Group();
    const bones: Bone[] = [];
    const add = (name: string, parent: Group | Bone) => {
      const bone = new Bone();
      bone.name = name;
      parent.add(bone);
      bones.push(bone);
      return bone;
    };
    const hips = add('Hips', add('Root', root));
    const chest = add('Chest', add('Spine2', add('Spine1', hips)));
    add('Head', add('Neck2', add('Neck1', chest)));
    for (const side of ['Left', 'Right']) {
      add(`${side}Shoulder`, chest);
      const shin = add(`${side}Shin`, add(`${side}Leg`, hips));
      shin.position.y = -0.4;
      add(`${side}Foot`, shin).position.y = -0.4;
    }
    if (missing) root.getObjectByName(missing)?.removeFromParent();
    vi.mocked(createSomaRig).mockReturnValueOnce({ root, bones });
    return root;
  }

  it('keeps life off and leaves blinkRows unset by default', async () => {
    expect((await load()).life).toBeNull();
    expect(vi.mocked(loadAosrigSplatBundle).mock.lastCall?.[2]).not.toHaveProperty('blinkRows');
    expect(createLifeLayer).not.toHaveBeenCalled();
  });

  it('passes the studio blink rows to the package loader', async () => {
    const blinkRows = { left: Array<number>(383).fill(0.5), right: Array<number>(383).fill(0.25) };
    await load({ blinkRows });
    expect(vi.mocked(loadAosrigSplatBundle).mock.lastCall?.[2]?.blinkRows).toBe(blinkRows);
  });

  it('creates life from the package settings and passes it and the camera to the animator', async () => {
    const root = useSomaBody();
    const loaded = await load({ life: true });
    expect(loaded.life).not.toBeNull();
    expect(loaded.life?.setting.level).toBe('lively');
    expect(createLifeLayer).toHaveBeenCalledWith(
      expect.objectContaining({ root, holds: ['LeftShoulder'] }),
    );
    expect(vi.mocked(createAnimator).mock.lastCall?.[0].life).toBe(loaded.life);
    const animator = vi.mocked(createAnimator).mock.results.at(-1)!.value as ReturnType<
      typeof createAnimator
    >;
    const update = vi.spyOn(animator, 'update');
    const camera = new PerspectiveCamera();
    loaded.update(1 / 60, camera);
    expect(update).toHaveBeenCalledWith(1 / 60, { bodyYaw: 0, camera });
  });

  it('uses an explicit Life setting instead of the package setting', async () => {
    useSomaBody();
    const life = readLifeSetting({ level: 'calm', blink: false });
    expect((await load({ life })).life?.setting).toEqual(life);
  });

  it('warns once and skips life when the body lacks SOMA joints', async () => {
    useSomaBody('LeftFoot');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await load({ life: true })).life).toBeNull();
    expect(createLifeLayer).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('missing SOMA joints: LeftFoot'));
  });
});
