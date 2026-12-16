import { afterEach, expect, it, vi } from 'vitest';
import { parseManifest, findEntry, setGameRoot } from './manifest';
import { assetUrl, createAssetRegistry } from './registry';

afterEach(() => {
  setGameRoot(null);
  vi.unstubAllGlobals();
});
it('resolves aliases to the same handle, entry, URL and cached load', async () => {
  const manifest = parseManifest({
    version: 1,
    assets: [{ id: 'new', aliases: ['old'], type: 'audio', src: '/media/a.ogg' }],
  });
  const load = vi.fn(() => Promise.resolve('audio'));
  setGameRoot('https://example.com/games/demo/');
  const registry = createAssetRegistry({ manifest, loaders: { audio: load } });
  expect(findEntry(manifest, 'old')).toBe(manifest.assets[0]);
  expect(registry.resolve('old')).toBe(registry.resolve('new'));
  expect(registry.entry('old')?.id).toBe('new');
  expect(assetUrl('old')).toBe('https://example.com/games/demo/media/a.ogg');
  await registry.load('old');
  await registry.load('new');
  expect(load).toHaveBeenCalledTimes(1);
  registry.dispose();
  expect(() => assetUrl('new')).toThrow();
});
it('rejects duplicate ids and aliases', () => {
  for (const entries of [
    [{ id: 'new', aliases: ['new'] }],
    [{ id: 'new', aliases: ['old', 'old'] }],
    [{ id: 'new', aliases: ['old'] }, { id: 'old' }],
    [
      { id: 'new', aliases: ['old'] },
      { id: 'other', aliases: ['old'] },
    ],
  ])
    expect(() =>
      parseManifest({
        version: 1,
        assets: entries.map((entry) => ({ type: 'audio', src: 'a.ogg', ...entry })),
      }),
    ).toThrow();
});
it('validates inclusion arrays and alias ids', () => {
  expect(
    parseManifest({
      version: 1,
      assets: [],
      include: ['../public/**'],
      exclude: ['../public/private/**'],
    }).include,
  ).toEqual(['../public/**']);
  expect(() => parseManifest({ version: 1, assets: [], include: 'bad' })).toThrow();
  expect(() =>
    parseManifest({
      version: 1,
      assets: [{ id: 'ok', aliases: ['BAD/ID'], type: 'audio', src: 'x' }],
    }),
  ).toThrow();
});
