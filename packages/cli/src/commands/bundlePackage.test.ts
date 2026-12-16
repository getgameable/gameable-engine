import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

import { createBundlePackageCopier } from './bundlePackage.js';

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return { ...fs, statSync: vi.fn(fs.statSync), copyFileSync: vi.fn(fs.copyFileSync) };
});

const scratch: string[] = [];
afterEach(() => {
  vi.mocked(statSync).mockClear();
  vi.mocked(copyFileSync).mockClear();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixture(files: Record<string, unknown>): { root: string; out: string } {
  const root = mkdtempSync(join(tmpdir(), 'bundle-package-'));
  scratch.push(root);
  for (const [path, value] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), typeof value === 'string' ? value : JSON.stringify(value));
  }
  return { root, out: join(root, 'out') };
}

it('copies world forms, light probes, collision tiles, hulls, sound, panorama and picture sidecars', () => {
  const paths = [
    'place/full.spz',
    'place/lite.spz',
    'place/full.gltf',
    'place/lite.glb',
    'place/collision.glb',
    'place/tiles/0.glb',
    'place/panorama.jpg',
    'place/picture.png',
    'layers/backdrop.spz',
    'layers/backdrop-lite.spz',
    'layers/place.spz',
    'things/chair/full.glb',
    'things/chair/lite.glb',
    'things/chair/points.spz',
    'things/chair/lite.spz',
    'things/chair/hull.glb',
    'things/chair/hulls.json',
    'things/chair/leg.glb',
    'things/chair/leg-hulls.json',
    'sounds/impact.wav',
    'sounds/leg.wav',
    'sounds/room.ogg',
    'place/mesh.bin',
    'place/full.probes.json',
  ];
  const files: Record<string, unknown> = Object.fromEntries(paths.map((path) => [path, 'x']));
  files['place/full.gltf'] = { buffers: [{ uri: 'mesh.bin' }] };
  files['things/chair/hulls.json'] = { hulls: [] };
  files['things/chair/leg-hulls.json'] = { hulls: [] };
  // a .json of the package is read for references: the grid is a JSON file that names none
  files['place/full.probes.json'] = { version: 1, probes: [] };
  files['world.json'] = {
    place: {
      forms: {
        splat: { file: paths[0], lite: paths[1], lightProbes: paths[23] },
        mesh: { file: paths[2], lite: paths[3] },
      },
      collision: { file: paths[4], tiles: { files: [{ file: paths[5] }] } },
      panorama: paths[6],
      picture: paths[7],
    },
    backdrop: { forms: { splat: { file: paths[8], lite: paths[9] } } },
    places: [{ forms: { splat: { file: paths[10] } } }],
    things: [
      {
        id: 'chair',
        forms: {
          mesh: { file: paths[11], lite: paths[12] },
          splat: { file: paths[13], lite: paths[14] },
        },
        body: { shape: 'hull', hulls: paths[16] },
        parts: [{ body: { hull: paths[17], hulls: paths[18] }, sounds: { impact: [paths[20]] } }],
        sounds: { impact: [paths[19]] },
      },
    ],
    sounds: { room: [paths[21]] },
  };
  const { root, out } = fixture(files);
  createBundlePackageCopier(out, root)(join(root, 'world.json'), 'assets/0/world.json');
  for (const path of Object.keys(files))
    expect(readFileSync(join(out, 'assets/0', path))).toEqual(readFileSync(join(root, path)));
});

it('rejects files over 128 MiB before copying their payload', () => {
  const { root, out } = fixture({ 'large.bin': 'x' });
  const file = join(root, 'large.bin');
  const stat = statSync(file);
  vi.mocked(statSync).mockReturnValueOnce(Object.assign(stat, { size: 128 * 1024 * 1024 + 1 }));
  expect(() => {
    createBundlePackageCopier(out, root)(file, 'assets/0/large.bin');
  }).toThrow(/128 MiB/);
  expect(() => readFileSync(join(out, 'assets/0/large.bin'))).toThrow();
});

it('caps cumulative asset package bytes even when every file is within its own limit', () => {
  const { root, out } = fixture({ 'small.bin': 'x' });
  const file = join(root, 'small.bin');
  const stat = statSync(file);
  const copy = createBundlePackageCopier(out, root);
  // Model large inputs without allocating or writing model-sized fixtures.
  for (let i = 0; i < 9; i++)
    vi.mocked(statSync).mockReturnValueOnce(Object.assign(stat, { size: 128 * 1024 * 1024 }));
  for (let i = 0; i < 8; i++) {
    copy(file, `assets/${String(i)}/small.bin`);
    copy(file, `assets/${String(i)}/small.bin`);
  }
  expect(() => {
    copy(file, 'assets/8/small.bin');
  }).toThrow(/1 GiB, 2048 files/);
});

it('bounds the number of emitted package files', () => {
  const { root, out } = fixture({ 'small.bin': 'x' });
  const copy = createBundlePackageCopier(out, root);
  for (let i = 0; i < 2048; i++) {
    copy(join(root, 'small.bin'), `assets/${String(i)}/small.bin`);
    copy(join(root, 'small.bin'), `assets/${String(i)}/small.bin`);
  }
  expect(() => {
    copy(join(root, 'small.bin'), 'assets/2048/small.bin');
  }).toThrow(/2048 files/);
  // 4096 copies into 2048 directories: seconds on NTFS.
}, 60_000);

it('copies sibling characters with one shared parent clip pack, counting it once', () => {
  const character = { sharedClips: { src: '../soma_ready_clips.json' } };
  const { root, out } = fixture({
    'public/characters/tobias/character.json': character,
    'public/characters/alex/character.json': character,
    'public/characters/soma_ready_clips.json': { clips: [] },
  });
  const shared = join(root, 'public/characters/soma_ready_clips.json');
  const copy = createBundlePackageCopier(out, join(root, 'public'));
  for (const [i, name] of ['tobias', 'alex'].entries()) {
    copy(
      join(root, `public/characters/${name}/character.json`),
      `assets/${String(i)}/character.json`,
    );
    expect(readFileSync(join(out, `assets/${String(i)}/character.json`))).toEqual(
      readFileSync(join(root, `public/characters/${name}/character.json`)),
    );
  }
  expect(readFileSync(join(out, 'assets/soma_ready_clips.json'))).toEqual(readFileSync(shared));
  expect(vi.mocked(copyFileSync).mock.calls.filter(([path]) => path === shared)).toHaveLength(1);
});

it('rejects a parent reference outside the public source root', () => {
  const { root, out } = fixture({
    'public/hero/character.json': { sharedClips: { src: '../../outside.json' } },
    'outside.json': { clips: [] },
  });
  expect(() => {
    createBundlePackageCopier(out, join(root, 'public'))(
      join(root, 'public/hero/character.json'),
      'assets/0/character.json',
    );
  }).toThrow(/escapes source root/);
});

it('rejects a symlinked parent file outside the public source root', () => {
  const { root, out } = fixture({
    'public/hero/character.json': { sharedClips: { src: '../soma_ready_clips.json' } },
    'outside.json': { clips: [] },
  });
  symlinkSync(join(root, 'outside.json'), join(root, 'public/soma_ready_clips.json'));
  expect(() => {
    createBundlePackageCopier(out, join(root, 'public'))(
      join(root, 'public/hero/character.json'),
      'assets/0/character.json',
    );
  }).toThrow(/escapes source root/);
});

it('rejects different source files at the same bundle destination', () => {
  const character = { sharedClips: { src: '../soma_ready_clips.json' } };
  const { root, out } = fixture({
    'public/first/hero/character.json': character,
    'public/first/soma_ready_clips.json': { clips: ['first'] },
    'public/second/hero/character.json': character,
    'public/second/soma_ready_clips.json': { clips: ['second'] },
  });
  const copy = createBundlePackageCopier(out, join(root, 'public'));
  copy(join(root, 'public/first/hero/character.json'), 'assets/0/character.json');
  expect(() => {
    copy(join(root, 'public/second/hero/character.json'), 'assets/1/character.json');
  }).toThrow(/destination.*(?:clash|collision|conflict)/i);
  expect(JSON.parse(readFileSync(join(out, 'assets/soma_ready_clips.json'), 'utf8'))).toEqual({
    clips: ['first'],
  });
});

it('rejects a parent reference whose destination leaves the bundle', () => {
  const { root, out } = fixture({
    'public/characters/hero/character.json': { sharedClips: { src: '../../clips.json' } },
    'public/clips.json': { clips: [] },
  });
  expect(() => {
    createBundlePackageCopier(out, join(root, 'public'))(
      join(root, 'public/characters/hero/character.json'),
      'assets/character.json',
    );
  }).toThrow(/destination escapes bundle/);
  expect(() => readFileSync(join(root, 'clips.json'))).toThrow();
});

it('rejects a parent reference that would overwrite the bundle settings', () => {
  const { root, out } = fixture({
    'public/characters/hero/character.json': { sharedClips: { src: '../../settings.json' } },
    'public/settings.json': { name: 'hijacked' },
  });
  expect(() => {
    createBundlePackageCopier(out, join(root, 'public'))(
      join(root, 'public/characters/hero/character.json'),
      'assets/0/character.json',
    );
  }).toThrow(/destination escapes bundle/);
  expect(() => readFileSync(join(out, 'settings.json'))).toThrow();
});

it('leaves out an absent shared clip pack, as the sandbox templates ship it', () => {
  const { root, out } = fixture({
    'public/characters/hero/character.json': { sharedClips: { src: '../soma_ready_clips.json' } },
  });
  createBundlePackageCopier(out, join(root, 'public'))(
    join(root, 'public/characters/hero/character.json'),
    'assets/0/character.json',
  );
  expect(readFileSync(join(out, 'assets/0/character.json'), 'utf8')).toContain('soma_ready_clips');
  expect(() => readFileSync(join(out, 'assets/soma_ready_clips.json'))).toThrow();
});

it('leaves out a file a package JSON names but does not ship', () => {
  const { root, out } = fixture({
    'public/characters/hero/character.json': { files: { mouth: { src: 'mouth.json' } } },
    'public/characters/hero/mouth.json': { texture: 'mouth_texture.png' },
  });
  createBundlePackageCopier(out, join(root, 'public'))(
    join(root, 'public/characters/hero/character.json'),
    'assets/0/character.json',
  );
  expect(readFileSync(join(out, 'assets/0/mouth.json'), 'utf8')).toContain('mouth_texture.png');
  expect(() => readFileSync(join(out, 'assets/0/mouth_texture.png'))).toThrow();
});

it('copies character file parts including a shared sibling without a package listing', () => {
  const parts = ['head-a.bin', '../_shared/aosrig-0123456789abcdef.bin', 'head-c.bin'];
  const descriptor = { files: { 'head.aosrig': { parts: parts.map((src) => ({ src })) } } };
  const { root, out } = fixture({
    'public/hero/character.json': descriptor,
    'public/hero/head-a.bin': 'a',
    'public/_shared/aosrig-0123456789abcdef.bin': 'shared',
    'public/hero/head-c.bin': 'c',
  });
  createBundlePackageCopier(out, join(root, 'public'))(
    join(root, 'public/hero/character.json'),
    'assets/hero/character.json',
  );
  expect(
    JSON.parse(readFileSync(join(out, 'assets/hero/character.json'), 'utf8')) as unknown,
  ).toEqual(descriptor);
  for (const [i, part] of parts.entries())
    expect(readFileSync(join(out, 'assets/hero', part), 'utf8')).toBe(['a', 'shared', 'c'][i]);
});
