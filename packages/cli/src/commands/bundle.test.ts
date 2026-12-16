import { createHash } from 'node:crypto';
import { canonicalComposition } from '@gameable/bundle';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';

import { validateBundleDirectory } from '@gameable/bundle/node';

import { bundleCommand } from './bundle.js';
import { buildGuestForGame } from './build.js';
import { loadGameModule } from '../serve/gameModule.js';
import { parseSettings } from '@gameable/presentation/settings';

vi.mock('../serve/gameModule.js', () => ({
  loadGameModule: vi.fn(() =>
    Promise.resolve({
      definition: {
        features: { characters: true },
        world: { maxEntities: 32 },
        player: { camera: 'thirdPerson', distance: 5, height: 2 },
      },
      physics: { gravity: [0, -9.81, 0] },
    }),
  ),
}));
vi.mock('./build.js', () => ({
  buildGuestForGame: vi.fn((_game: string, options: { guestDir: string }) => {
    mkdirSync(join(options.guestDir, 'nested'), { recursive: true });
    writeFileSync(join(options.guestDir, 'game.js'), 'export const instantiate = () => {};');
    writeFileSync(join(options.guestDir, 'extra.core.wasm'), 'extra wasm');
    writeFileSync(join(options.guestDir, 'nested/other.js'), 'export {};');
    return Promise.resolve({
      toolchain: { wit: fileURLToPath(new URL('../../../../wit', import.meta.url)) },
    });
  }),
}));
const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function game(): string {
  const dir = mkdtempSync(
    join(fileURLToPath(new URL('../../../../', import.meta.url)), '.bundle-test-'),
  );
  scratch.push(dir);
  mkdirSync(join(dir, 'src'));
  mkdirSync(join(dir, 'public'));
  writeFileSync(join(dir, 'package.json'), '{"name":"test-game"}');
  writeFileSync(join(dir, 'public/a.spz'), 'splat');
  writeFileSync(join(dir, 'public/c.bin'), 'collider');
  writeFileSync(
    join(dir, 'src/assets.json'),
    JSON.stringify({
      version: 1,
      baseUrl: '/',
      assets: [
        {
          id: 'arena',
          type: 'splat',
          src: '/a.spz',
          collider: { shape: 'mesh', src: '/c.bin', layer: 'dynamic' },
        },
      ],
    }),
  );
  const installed = join(dir, 'node_modules/gameable');
  mkdirSync(installed, { recursive: true });
  writeFileSync(join(installed, 'package.json'), '{"name":"gameable","version":"0.1.0"}');
  const versions = { core: '0.0.0', modules: [] };
  const runtimeDigest = createHash('sha256').update('built runtime').digest('hex');
  writeFileSync(
    join(installed, 'runtime-composition.json'),
    JSON.stringify({
      ...versions,
      runtimeDigest,
      compositionId: createHash('sha256')
        .update(canonicalComposition(versions) + '\n' + runtimeDigest)
        .digest('hex')
        .slice(0, 16),
      guestContract: 'gameable:engine@0.2.0',
    }),
  );
  return dir;
}
it('packages all guest files and both visual and dynamic collider files, preserving settings', async () => {
  const dir = game();
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(0);
  const target = join(dir, 'dist/games/test-game/1.0.0');
  const m = validateBundleDirectory(target);
  expect(m.files).toHaveLength(7);
  expect(m.files.some((f) => f.path === 'guest/nested/other.js')).toBe(true);
  expect(m.schemaVersion).toBe(2);
  expect(m.engine).toEqual(
    JSON.parse(readFileSync(join(dir, 'node_modules/gameable/runtime-composition.json'), 'utf8')),
  );
  expect(JSON.parse(readFileSync(join(target, 'settings.json'), 'utf8'))).toMatchObject({
    world: { maxEntities: 32 },
    player: { camera: 'thirdPerson', distance: 5, height: 2 },
    maxPlayers: 1,
  });
  const assets = JSON.parse(readFileSync(join(target, 'assets.json'), 'utf8')) as {
    baseUrl?: string;
    assets: { src: string }[];
  };
  expect(assets.baseUrl).toBeUndefined();
  expect(assets.assets[0].src).toMatch(/^assets\//);
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(1);
});
it.each([
  ['--id', '../escape', '--version', '1.0.0'],
  ['--id', 'valid-id', '--version', 'bad'],
  ['--id', 'valid-id'],
  ['--oops'],
  ['--id'],
])('rejects bad arguments %s', async (...args) => {
  expect(await bundleCommand(args, game())).toBe(1);
});
it('fails on missing assets without publishing a partial bundle', async () => {
  const dir = game();
  rmSync(join(dir, 'public/a.spz'));
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(1);
  expect(() => validateBundleDirectory(join(dir, 'dist/games/test-game/1.0.0'))).toThrow();
});
it('prints bundle help', async () => {
  expect(await bundleCommand(['--help'], tmpdir())).toBe(0);
});

it('copies character rig files relative to the visual source', async () => {
  const dir = game();
  mkdirSync(join(dir, 'public/hero'));
  for (const name of ['body.glb', 'rig.bin', 'clips.json', 'motion.bin', 'map.json', 'light.glb'])
    writeFileSync(join(dir, 'public/hero', name), name);
  writeFileSync(
    join(dir, 'src/assets.json'),
    JSON.stringify({
      version: 1,
      baseUrl: '/',
      assets: [
        {
          id: 'hero',
          type: 'character',
          src: 'hero/body.glb',
          rig: {
            backend: 'gnm',
            pack: 'rig.bin',
            clips: ['clips.json'],
            motion: 'motion.bin',
            light: 'light.glb',
            expressionSpace: { kind: 'arkit52', dim: 52, arkitMap: 'map.json' },
          },
        },
      ],
    }),
  );
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(0);
  const target = join(dir, 'dist/games/test-game/1.0.0');
  const m = validateBundleDirectory(target);
  expect(m.files.filter((file) => file.path.startsWith('assets/'))).toHaveLength(6);
  const assets = JSON.parse(readFileSync(join(target, 'assets.json'), 'utf8')) as {
    assets: {
      src: string;
      rig: {
        pack: string;
        clips: string[];
        motion: string;
        light: string;
        expressionSpace: { arkitMap: string };
      };
    }[];
  };
  const hero = assets.assets[0];
  for (const path of [
    hero.rig.pack,
    ...hero.rig.clips,
    hero.rig.motion,
    hero.rig.light,
    hero.rig.expressionSpace.arkitMap,
  ]) {
    const source = new URL(path, pathToFileURL(join(target, hero.src)));
    expect(readFileSync(fileURLToPath(source), 'utf8')).toBe(path.split('/').pop());
  }
}, 60_000);

it('records the installed runtime composition with independently versioned modules', async () => {
  const { compositionId } = await import('@gameable/bundle');
  const dir = game();
  const installed = join(dir, 'node_modules/gameable');
  mkdirSync(installed, { recursive: true });
  writeFileSync(join(installed, 'package.json'), '{"name":"gameable","version":"9.0.0"}');
  const versions = {
    core: '1.2.3',
    runtimeDigest: 'a'.repeat(64),
    modules: [
      { id: 'animation', version: '4.5.6' },
      { id: 'character', version: '2.3.4' },
    ],
  };
  const engine = {
    ...versions,
    compositionId: await compositionId(versions),
    guestContract: 'gameable:engine@0.2.0',
  };
  writeFileSync(join(installed, 'runtime-composition.json'), JSON.stringify(engine));
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(0);
  expect(validateBundleDirectory(join(dir, 'dist/games/test-game/1.0.0')).engine).toEqual(engine);
  writeFileSync(
    join(installed, 'runtime-composition.json'),
    JSON.stringify({ ...engine, core: '1.2.4' }),
  );
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.1'], dir)).toBe(1);
});

it('retains validated authored UI, gameplay and physics in settings.json', async () => {
  const dir = game();
  const settings = parseSettings(
    JSON.parse(
      readFileSync(
        new URL('../../../presentation/src/fixtures/race.json', import.meta.url),
        'utf8',
      ),
    ),
  );
  const characters = settings.gameplay!.characters;
  writeFileSync(
    join(dir, 'src/assets.json'),
    JSON.stringify({
      version: 1,
      assets: characters.map((id) => ({
        id,
        type: 'character',
        src: 'https://assets.example.test/character.json',
        mutable: true,
        rig: { backend: 'aosrig-splat' },
      })),
    }),
  );
  vi.mocked(loadGameModule).mockResolvedValueOnce({
    definition: {
      features: settings.features,
      world: settings.world,
      player: settings.player,
      assets: characters,
      rules: { gameplay: settings.gameplay },
    },
    physics: settings.physics,
    physicsFrom: 'settings.json',
    settings,
  });
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(0);
  expect(
    JSON.parse(readFileSync(join(dir, 'dist/games/test-game/1.0.0/settings.json'), 'utf8')),
  ).toEqual(settings);
});
it('rejects authored host/guest mismatch before publishing a bundle', async () => {
  const dir = game();
  const settings = parseSettings({
    features: {},
    world: {},
    physics: {},
    maxPlayers: 2,
    sendHz: 20,
  });
  vi.mocked(loadGameModule).mockResolvedValueOnce({
    definition: {},
    physics: {},
    physicsFrom: 'settings.json',
    settings,
  });
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(1);
  expect(() => validateBundleDirectory(join(dir, 'dist/games/test-game/1.0.0'))).toThrow();
});

it("lights a settings.json bundle with no block from the start level's lighting, else the game's", async () => {
  const settings = parseSettings({
    features: {},
    world: {},
    physics: {},
    maxPlayers: 1,
    sendHz: 20,
  });
  const level = { format: 1 as const, actors: [] };
  const night = { style: 'night' as const };
  const cases = [
    {
      definition: {
        lighting: { style: 'daylight' as const },
        level: { ...level, lighting: night },
      },
      lit: night,
    },
    { definition: { level: { ...level, lighting: night } }, lit: night },
    { definition: { lighting: night }, lit: night },
  ];
  for (const { definition, lit } of cases) {
    const dir = game();
    vi.mocked(loadGameModule).mockResolvedValueOnce({
      definition,
      physics: {},
      physicsFrom: 'settings.json',
      settings,
    });
    expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(0);
    const bundled = JSON.parse(
      readFileSync(join(dir, 'dist/games/test-game/1.0.0/settings.json'), 'utf8'),
    ) as { lighting?: unknown };
    expect(bundled.lighting).toEqual(lit);
  }
});

it('refuses missing runtime digests, a different runtime directory and changed runtime bytes', async () => {
  const { compositionId } = await import('@gameable/bundle');
  const { runtimeDigest } = await import('@gameable/bundle/node');
  const dir = game();
  const metadata = join(dir, 'node_modules/gameable/runtime-composition.json');
  const versions = { core: '0.0.0', modules: [] };
  writeFileSync(
    metadata,
    JSON.stringify({
      ...versions,
      compositionId: await compositionId(versions),
      guestContract: 'gameable:engine@0.2.0',
    }),
  );
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(1);
  const runtime = join(dir, 'dist/engine/staging');
  mkdirSync(runtime, { recursive: true });
  writeFileSync(join(runtime, 'frame.html'), 'runtime');
  const digest = runtimeDigest(runtime);
  const engine = {
    ...versions,
    runtimeDigest: digest,
    compositionId: await compositionId({ ...versions, runtimeDigest: digest }),
    guestContract: 'gameable:engine@0.2.0',
  };
  writeFileSync(metadata, JSON.stringify(engine));
  // The installed id must name an actual runtime in the selected output.
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(1);
  const built = join(dir, 'dist/engine', engine.compositionId);
  renameSync(runtime, built);
  writeFileSync(join(built, 'composition.json'), JSON.stringify(engine));
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(0);
  writeFileSync(join(built, 'frame.html'), 'runtimE');
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.1'], dir)).toBe(1);
});

it('bundles a game that declares features.vfx and keeps it in settings.json for the page', async () => {
  const dir = game();
  const vfx = { post: { bloom: 0.5, vignette: 0.2 } };
  vi.mocked(loadGameModule).mockResolvedValueOnce({
    definition: { features: { vfx } },
    physics: {},
  } as Awaited<ReturnType<typeof loadGameModule>>);
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(0);
  expect(
    JSON.parse(readFileSync(join(dir, 'dist/games/test-game/1.0.0/settings.json'), 'utf8')),
  ).toMatchObject({ features: { vfx } });
});
it('bundles untrusted sources from settings without loading the game on the host', async () => {
  const dir = game();
  const settings = parseSettings({
    features: {},
    world: {},
    physics: {},
    maxPlayers: 1,
    sendHz: 20,
  });
  writeFileSync(join(dir, 'settings.json'), JSON.stringify(settings));
  writeFileSync(join(dir, 'src/game.ts'), 'throw new Error("must never run on Node");');
  vi.mocked(loadGameModule).mockClear();
  expect(await bundleCommand(['--untrusted', '--id', 'test-game', '--version', '1.0.0'], dir)).toBe(
    0,
  );
  expect(loadGameModule).not.toHaveBeenCalled();
  expect(buildGuestForGame).toHaveBeenLastCalledWith(
    dir,
    expect.objectContaining({ lazyEntry: true }),
  );
  expect(
    JSON.parse(readFileSync(join(dir, 'dist/games/test-game/1.0.0/settings.json'), 'utf8')),
  ).toEqual(settings);
});

it('requires valid settings on the untrusted path without loading the game', async () => {
  const dir = game();
  vi.mocked(loadGameModule).mockClear();
  expect(await bundleCommand(['--untrusted', '--id', 'test-game', '--version', '1.0.0'], dir)).toBe(
    1,
  );
  writeFileSync(join(dir, 'settings.json'), '{"features":"invalid"}');
  expect(await bundleCommand(['--untrusted', '--id', 'test-game', '--version', '1.0.0'], dir)).toBe(
    1,
  );
  expect(loadGameModule).not.toHaveBeenCalled();
});

// Tiny on-disk packages exercise the public bundle command and its inventory.
function packageFixture(
  dir: string,
  files: Record<string, unknown>,
  src = 'hero/character.json',
): void {
  for (const [path, value] of Object.entries(files)) {
    const file = join(dir, 'public/hero', path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
  }
  writeFileSync(
    join(dir, 'src/assets.json'),
    JSON.stringify({
      version: 1,
      assets: [{ id: 'hero', type: 'character', src, rig: { backend: 'aosrig-splat' } }],
    }),
  );
}

it('keeps character JSON bytes, nested corrective JSON and all binary sidecars in their package layout', async () => {
  const dir = game();
  const files = {
    'character.json': {
      format: 'aosrig-splat',
      files: { 'character.ply': { src: 'points.ply' }, skeleton: { src: 'skeleton.json' } },
      corrective: { index: 'corrective/index.json' },
      sharedClips: { src: 'shared/clips.json' },
      face: { arkit: { src: 'face/table.bin' } },
      motion: { src: 'motion/takes.bin' },
      package: { files: [{ path: 'extra.bin' }, { path: 'character.json' }] },
    },
    'skeleton.json': { joints: [] },
    'points.ply': 'p',
    'corrective/index.json': {
      format: 'aosrig-splat-corrective',
      corrections: [
        {
          files: {
            'fade.bin': 'arm/fade.bin',
            'side.bin': 'arm/side.bin',
            'points.ply': 'arm/points.ply',
            'points_bindings.bin': 'arm/bindings.bin',
            'points_side.bin': 'arm/points-side.bin',
          },
        },
      ],
    },
    'corrective/arm/fade.bin': 'f',
    'corrective/arm/side.bin': 's',
    'corrective/arm/points.ply': 'p',
    'corrective/arm/bindings.bin': 'b',
    'corrective/arm/points-side.bin': 's',
    'shared/clips.json': { format: 'soma-clips', clips: ['idle'] },
    'face/table.bin': 'a',
    'motion/takes.bin': 'm',
    'extra.bin': 'e',
    'teeth.json': { points: 1, ply: 'teeth.ply', binding: 'teeth.bin' },
    'teeth.ply': 't',
    'teeth.bin': 'b',
    'mouth.json': { glb: 'mouth.glb', texture: 'mouth.png' },
    'mouth.glb': 'g',
    'mouth.png': 'i',
    'mouth_hidden.bin': 'h',
  };
  packageFixture(dir, files);
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(0);
  const target = join(dir, 'dist/games/test-game/1.0.0');
  const inventory = validateBundleDirectory(target).files.map((file) => file.path);
  for (const path of Object.keys(files)) {
    expect(readFileSync(join(target, 'assets/0', path))).toEqual(
      readFileSync(join(dir, 'public/hero', path)),
    );
    expect(inventory).toContain(`assets/0/${path}`);
  }
  expect(inventory.filter((path) => path.startsWith('assets/'))).toHaveLength(
    Object.keys(files).length,
  );
}, 60_000);

it('copies glTF external buffer and texture URIs alongside the unchanged glTF', async () => {
  const dir = game();
  packageFixture(
    dir,
    {
      'body.gltf': {
        asset: { version: '2.0' },
        buffers: [
          { uri: 'buffers/body.bin' },
          { uri: 'data:application/octet-stream;base64,AA==' },
        ],
        images: [{ uri: 'textures/skin%20color.png' }, { uri: 'https://example.test/remote.png' }],
      },
      'buffers/body.bin': 'b',
      'textures/skin color.png': 't',
    },
    'hero/body.gltf',
  );
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(0);
  const target = join(dir, 'dist/games/test-game/1.0.0');
  const files = validateBundleDirectory(target).files.map((file) => file.path);
  expect(readFileSync(join(target, 'assets/0/body.gltf'))).toEqual(
    readFileSync(join(dir, 'public/hero/body.gltf')),
  );
  expect(files).toEqual(
    expect.arrayContaining([
      'assets/0/body.gltf',
      'assets/0/buffers/body.bin',
      'assets/0/textures/skin color.png',
    ]),
  );
});

it.each([
  '../../secret.bin',
  '/secret.bin',
  'C:/secret.bin',
  'nested/../../../secret.bin',
  '%2e%2e/%2e%2e/secret.bin',
  'nested\\secret.bin',
  'nested%5csecret.bin',
  '%00secret.bin',
  'file:///secret.bin',
  '%66ile:///secret.bin',
])('refuses package path escape %s without publishing', async (src) => {
  const dir = game();
  packageFixture(dir, { 'character.json': { files: { secret: { src } } } });
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(1);
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/escapes source root/));
    expect(() => validateBundleDirectory(join(dir, 'dist/games/test-game/1.0.0'))).toThrow();
  } finally {
    error.mockRestore();
  }
});

it('refuses package symlinks that leave the source root', async () => {
  const dir = game();
  packageFixture(dir, { 'character.json': { files: { secret: { src: 'secret.bin' } } } });
  writeFileSync(join(dir, 'secret.bin'), 'secret');
  symlinkSync(join(dir, 'secret.bin'), join(dir, 'public/hero/secret.bin'));
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(1);
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/escapes source root/));
  } finally {
    error.mockRestore();
  }
});

it('follows rig.light character packages and bakedLighting sidecars', async () => {
  const dir = game();
  packageFixture(dir, {
    'character.json': { files: { points: { src: 'points.bin' } } },
    'points.bin': 'p',
    'light/character.json': { files: { points: { src: 'lite.bin' } } },
    'light/lite.bin': 'l',
  });
  writeFileSync(
    join(dir, 'src/assets.json'),
    JSON.stringify({
      version: 1,
      assets: [
        {
          id: 'hero',
          type: 'character',
          src: 'hero/character.json',
          rig: { backend: 'aosrig-splat', light: 'light/character.json' },
        },
        { id: 'arena', type: 'splat', src: 'a.spz', bakedLighting: 'c.bin' },
      ],
    }),
  );
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(0);
  const target = join(dir, 'dist/games/test-game/1.0.0');
  expect(readFileSync(join(target, 'assets/1/lite.bin'), 'utf8')).toBe('l');
  const assets = JSON.parse(readFileSync(join(target, 'assets.json'), 'utf8')) as {
    assets: { bakedLighting?: string }[];
  };
  expect(readFileSync(join(target, assets.assets[1].bakedLighting!), 'utf8')).toBe('collider');
  validateBundleDirectory(target);
}, 60_000);

it('compiles declaration discovery lazily without loading authored modules on the host', async () => {
  const dir = game();
  writeFileSync(
    join(dir, 'settings.json'),
    JSON.stringify({ features: {}, world: {}, physics: {}, maxPlayers: 1, sendHz: 20 }),
  );
  writeFileSync(
    join(dir, 'src/game.ts'),
    "throw new Error('never run in Node'); export default {};",
  );
  vi.mocked(loadGameModule).mockClear();
  expect(
    await bundleCommand(
      ['--untrusted', '--describe-settings', '--id', 'test-game', '--version', '1.0.0'],
      dir,
    ),
  ).toBe(0);
  expect(loadGameModule).not.toHaveBeenCalled();
  expect(buildGuestForGame).toHaveBeenLastCalledWith(
    dir,
    expect.objectContaining({ lazyEntry: true, describeEntry: true }),
  );
});

it('bundles sibling characters sharing a parent clip pack once at the loader URL', async () => {
  const dir = game();
  const character = { format: 'aosrig-splat', sharedClips: { src: '../soma_ready_clips.json' } };
  for (const name of ['tobias', 'alex']) {
    mkdirSync(join(dir, 'public/characters', name), { recursive: true });
    writeFileSync(
      join(dir, 'public/characters', name, 'character.json'),
      JSON.stringify(character),
    );
  }
  writeFileSync(join(dir, 'public/characters/soma_ready_clips.json'), '{"clips":[]}');
  writeFileSync(
    join(dir, 'src/assets.json'),
    JSON.stringify({
      version: 1,
      assets: ['tobias', 'alex'].map((id) => ({
        id,
        type: 'character',
        src: `characters/${id}/character.json`,
        rig: { backend: 'aosrig-splat' },
      })),
    }),
  );
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(0);
  const target = join(dir, 'dist/games/test-game/1.0.0');
  const files = validateBundleDirectory(target).files.filter((file) =>
    file.path.startsWith('assets/'),
  );
  expect(files.map((file) => file.path).sort()).toEqual([
    'assets/0/character.json',
    'assets/1/character.json',
    'assets/soma_ready_clips.json',
  ]);
  for (const file of files.filter((file) => file.path.endsWith('/character.json'))) {
    const clips = new URL(character.sharedClips.src, pathToFileURL(join(target, file.path)));
    expect(readFileSync(fileURLToPath(clips), 'utf8')).toBe('{"clips":[]}');
  }
});

it('still bundles installed asset packages outside public/', async () => {
  const dir = game();
  packageFixture(dir, {}, '@aosrig/hero/character.json');
  const folder = join(dir, 'node_modules/gameable/assets/hero');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'character.json'), '{"files":{"points":{"src":"points.bin"}}}');
  writeFileSync(join(folder, 'points.bin'), 'points');
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(0);
  const target = join(dir, 'dist/games/test-game/1.0.0');
  expect(readFileSync(join(target, 'assets/0/points.bin'), 'utf8')).toBe('points');
  validateBundleDirectory(target);
});

it.each([{ flags: [] }, { flags: ['--untrusted'] }])(
  'rejects unknown assets before loading or building ($flags)',
  async ({ flags }) => {
    const dir = game();
    writeFileSync(join(dir, 'src/game.ts'), "assetId('swrod');");
    writeFileSync(join(dir, 'src/assets.json'), JSON.stringify({ assets: [{ id: 'sword' }] }));
    vi.mocked(buildGuestForGame).mockClear();
    vi.mocked(loadGameModule).mockClear();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0', ...flags], dir)).toBe(
        1,
      );
      expect(error.mock.calls.flat().join('\n')).toMatch(
        /src\/game.ts\(1,\d+\): error GAMEABLE_UNKNOWN_ASSET/,
      );
      expect(buildGuestForGame).not.toHaveBeenCalled();
      expect(loadGameModule).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
    }
  },
);

it('includes unreferenced files at their public URLs and excludes files, including indirect dependencies', async () => {
  const dir = game();
  mkdirSync(join(dir, 'public/media'));
  writeFileSync(join(dir, 'public/media/keep.txt'), 'dynamic');
  writeFileSync(join(dir, 'public/media/private.txt'), 'excluded');
  writeFileSync(
    join(dir, 'public/media/mesh.gltf'),
    JSON.stringify({ buffers: [{ uri: 'private.txt' }] }),
  );
  writeFileSync(join(dir, 'src/content.txt'), 'manifest-relative include');
  const path = join(dir, 'src/assets.json');
  const raw = JSON.parse(readFileSync(path, 'utf8')) as {
    include: string[];
    exclude: string[];
    [key: string]: unknown;
  };
  raw.include = ['../public/media/**', 'content.txt'];
  raw.exclude = ['../public/media/private.txt'];
  writeFileSync(path, JSON.stringify(raw));
  expect(await bundleCommand(['--id', 'test-game', '--version', '1.0.0'], dir)).toBe(0);
  const target = join(dir, 'dist/games/test-game/1.0.0');
  const manifest = validateBundleDirectory(target);
  expect(readFileSync(join(target, 'media/keep.txt'), 'utf8')).toBe('dynamic');
  expect(readFileSync(join(target, 'src/content.txt'), 'utf8')).toBe('manifest-relative include');
  expect(manifest.files.some((file) => file.path.includes('private'))).toBe(false);
  raw.exclude.push('../public/a.spz');
  writeFileSync(path, JSON.stringify(raw));
  expect(await bundleCommand(['--id', 'test-game', '--version', '2.0.0'], dir)).toBe(1);
});

it('pins a remote source with its sha256 and copy while mutable:true and service routes stay remote', async () => {
  const dir = game();
  const source = 'https://assets.test/shot.ogg';
  const bytes = Buffer.from('remote sound');
  const get = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(bytes));
  try {
    writeFileSync(
      join(dir, 'src/assets.json'),
      JSON.stringify({
        version: 1,
        assets: [
          { id: 'pinned', type: 'audio', src: source },
          { id: 'live', type: 'audio', src: source, mutable: true },
          { id: 'companion', type: 'audio', src: 'https://cc.test/companion/public/a/clips.ogg' },
        ],
      }),
    );
    expect(await bundleCommand(['--id', 'remote-game', '--version', '1.0.0'], dir)).toBe(0);
    const bundle = join(dir, 'dist/games/remote-game/1.0.0');
    const { assets } = JSON.parse(readFileSync(join(bundle, 'assets.json'), 'utf8')) as {
      assets: { src: string; sha256?: string }[];
    };
    expect(assets[0].sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(readFileSync(join(bundle, assets[0].src))).toEqual(bytes);
    expect(assets[1]).toEqual({ id: 'live', type: 'audio', src: source, mutable: true });
    expect(assets[2].src).toBe('https://cc.test/companion/public/a/clips.ogg');
    expect(assets[2].sha256).toBeUndefined();
    expect(get).toHaveBeenCalledTimes(1);
  } finally {
    get.mockRestore();
  }
});

it('fails a bundle with GAMEABLE_REMOTE_ASSET_UNAVAILABLE naming the URL', async () => {
  const dir = game();
  const url = 'https://assets.test/missing.ogg';
  writeFileSync(
    join(dir, 'src/assets.json'),
    JSON.stringify({ version: 1, assets: [{ id: 'shot', type: 'audio', src: url }] }),
  );
  const get = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 404 }));
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect(await bundleCommand(['--id', 'remote-game', '--version', '1.0.0'], dir)).toBe(1);
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining(`GAMEABLE_REMOTE_ASSET_UNAVAILABLE: ${url}`),
    );
  } finally {
    get.mockRestore();
    error.mockRestore();
  }
});

it('pins the relative dependencies of a remote glTF beside its unchanged JSON', async () => {
  const dir = game();
  const url = 'https://assets.test/models/body.gltf';
  const document = JSON.stringify({
    asset: { version: '2.0' },
    buffers: [{ uri: '../buffers/body.bin' }],
  });
  writeFileSync(
    join(dir, 'src/assets.json'),
    JSON.stringify({ version: 1, assets: [{ id: 'body', type: 'gltf', src: url }] }),
  );
  const get = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const href = input instanceof Request ? input.url : input.toString();
    if (href === url) return Promise.resolve(new Response(document));
    if (href === 'https://assets.test/buffers/body.bin')
      return Promise.resolve(new Response('body'));
    throw new Error('Unexpected download');
  });
  try {
    expect(await bundleCommand(['--id', 'remote-game', '--version', '1.0.0'], dir)).toBe(0);
    const bundle = join(dir, 'dist/games/remote-game/1.0.0');
    const { assets } = JSON.parse(readFileSync(join(bundle, 'assets.json'), 'utf8')) as {
      assets: { src: string; sha256?: string }[];
    };
    expect(assets[0].sha256).toBe(createHash('sha256').update(document).digest('hex'));
    expect(readFileSync(join(bundle, assets[0].src), 'utf8')).toBe(document);
    expect(readFileSync(join(bundle, assets[0].src, '../../buffers/body.bin'), 'utf8')).toBe(
      'body',
    );
  } finally {
    get.mockRestore();
  }
});
