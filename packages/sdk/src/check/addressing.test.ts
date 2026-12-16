import { expect, it } from 'vitest';
import { checkGame, rewriteAssetReferences, matchesAssetGlob } from './index';

const check = (source: string, file = 'src/page.ts') =>
  checkGame({ files: new Map([[file, source]]) });
it.each([
  ["fetch('/worlds/x')", 1],
  ["fetch('worlds/x')", 0],
  ['fetch(`/worlds/x`)', 1],
  ['fetch(`/worlds/${name}`)', 0],
  ["fetch('//cdn/x')", 0],
  ["fetch('/services/rooms')", 0],
  ["new URL('/worlds/x', location.href)", 1],
  ["const picture = new Image(); picture.src = '/worlds/x'", 1],
  ["const picture = document.createElement('img'); picture.src = '/worlds/x'", 1],
  ['const view = <img src="/worlds/x" />', 1],
  ["const view = <img src={'/worlds/x'} />", 1],
  ["const style = 'background: url(/worlds/x)'", 1],
  ['const style = `background: url("/worlds/x")`', 1],
  ["fetch(gameUrl('/worlds/x'))", 0],
  ["fetch('/worlds/' + name)", 0],
  ["new URL(path, '/worlds/x')", 0],
  ["const value = '/worlds/x'; object.fetch('/worlds/x')", 0],
  ["// fetch('/worlds/x')\n/* img.src = '/x' */", 0],
  ["const re = /fetch('/worlds/x')/;", 0],
  ["video.src = '/worlds/x'; unrelated.src = '/worlds/x'", 0],
  ["fetch('/api/x'); fetch('/companion/x'); fetch('/local/x')", 0],
])('checks literal browser URLs: %s', (source, count) => {
  expect(check(source).filter((d) => d.code === 'GAMEABLE_RAW_ROOT_URL')).toHaveLength(count);
});
it('leaves stylesheets to Vite, which rewrites their url() against the base', () => {
  expect(check('a { background: url("/worlds/x") }', 'src/page.css')).toHaveLength(0);
});
it('checks url() built inside a string in game code', () => {
  expect(check("el.style.background = 'url(/worlds/x)';")).toHaveLength(1);
});
it('accepts aliases with a canonical suggestion and rejects collisions', () => {
  const files = new Map([
    ['src/game.ts', "assetId('old')"],
    ['src/assets.json', JSON.stringify({ assets: [{ id: 'new', aliases: ['old'] }] })],
  ]);
  expect(checkGame({ files })).toMatchObject([
    {
      severity: 'warning',
      code: 'GAMEABLE_ASSET_ALIAS_USED',
      message: '"old" is now "new"; use "new"',
    },
  ]);
  files.set(
    'src/assets.json',
    JSON.stringify({ assets: [{ id: 'new', aliases: ['old'] }, { id: 'old' }] }),
  );
  expect(checkGame({ files }).some((d) => d.code === 'GAMEABLE_ASSET_MANIFEST')).toBe(true);
});
it('checks entry and rig files against manifest-relative exclusions', () => {
  const diagnostics = checkGame({
    files: new Map([
      [
        'src/assets.json',
        JSON.stringify({
          baseUrl: '/',
          exclude: ['../public/hero/**'],
          assets: [{ id: 'hero', src: '/hero/body.glb', rig: { pack: 'rig.bin' } }],
        }),
      ],
    ]),
  });
  expect(diagnostics.filter((d) => d.code === 'GAMEABLE_EXCLUDED_ASSET')).toHaveLength(2);
});
it('matches nested globs and rewrites only recognized references', () => {
  expect(matchesAssetGlob('../public/a.png', [['../public/**', '*.png'].join('/')])).toBe(true);
  expect(matchesAssetGlob('../public/sub/a.png', ['../public/*.png'])).toBe(false);
  expect(
    rewriteAssetReferences(
      'src/game.ts',
      "assetId('old'); const text = 'old'; // assetId('old')",
      'old',
      'new',
    ),
  ).toEqual({ source: "assetId('new'); const text = 'old'; // assetId('old')", count: 1 });
});

it('leaves unrecognized malformed JSON untouched like the level checker', () => {
  expect(rewriteAssetReferences('src/config.json', '{"unfinished":', 'old', 'new')).toEqual({
    source: '{"unfinished":',
    count: 0,
  });
});

it('accepts local filenames containing literal percent signs', () => {
  expect(
    checkGame({
      files: new Map([
        ['src/assets.json', JSON.stringify({ assets: [{ id: 'image', src: '/100%.png' }] })],
      ]),
    }),
  ).toEqual([]);
});

it('suggests the canonical game address', () => {
  expect(check("fetch('/worlds/x')")[0]?.message).toBe(
    "write game:x (the game folder) instead of a leading '/'",
  );
});
