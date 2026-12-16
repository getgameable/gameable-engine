import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { checkGame, formatDiagnostic } from './index';
import { defineActor, resetActorRegistry } from '../actors/registry';
import { scene } from '../actors/components';

const assets = JSON.stringify({ version: 1, assets: [{ id: 'sword' }, { id: 'wind' }] });
function check(source: string, extra: [string, string][] = []) {
  return checkGame({
    files: new Map([['assets.json', assets], ['src/game.ts', source], ...extra]),
  });
}
const level = (cls: string, props = {}) =>
  JSON.stringify({ format: 1, actors: [{ class: cls, position: [0, 0, 0], props }] }, null, 2);

describe('checkGame', () => {
  it('ignores game-owned tests supplied directly to the checker', () => {
    expect(check('', [['src/smoke.gametest.ts', "assetId('missing');"]])).toEqual([]);
  });
  it('a typo in assetId is an error with a suggestion and the right line/column', () => {
    expect(check("// setup\n  assetId('swrod');")).toEqual([
      {
        file: 'src/game.ts',
        line: 2,
        column: 11,
        severity: 'error',
        code: 'GAMEABLE_UNKNOWN_ASSET',
        message: 'asset "swrod" is not in assets.json; did you mean "sword"?',
      },
    ]);
  });
  it('assetId inside a comment or a template interpolation is ignored', () => {
    expect(
      check(
        '// assetId("bad")\n/* assetId("bad") */\nconst t = `hello ${assetId("bad")} ${`nested ${assetId("bad")}`}`;',
      ),
    ).toEqual([]);
  });
  it('a computed assetId(name) is one GAMEABLE_DYNAMIC_ASSET warning', () => {
    expect(check('assetId(name)')).toMatchObject([
      { code: 'GAMEABLE_DYNAMIC_ASSET', severity: 'warning' },
    ]);
  });
  it('honors named SDK import aliases without importing game code', () => {
    expect(
      check(
        "import { assetId as id, audio as sound, defineActor as actor } from 'gameable'; id('swrod'); sound.play('swrod'); actor('Custom', {});",
        [['src/level.json', level('Custom')]],
      ),
    ).toHaveLength(2);
  });
  it('checks all premade asset prop consumers by their registered class names', () => {
    for (const [cls, prop] of [
      ['Pickup', 'asset'],
      ['Character', 'character'],
      ['WheeledVehicle', 'wheelAsset'],
      ['AmbientSound', 'sound'],
      ['HingedDoor', 'lockedSound'],
      ['PressurePlate', 'releaseSound'],
      ['Lever', 'switchSound'],
    ]) {
      expect(check('', [['src/level.json', level(cls, { [prop]: 'swrod' })]])).toMatchObject([
        { code: 'GAMEABLE_UNKNOWN_ASSET', path: `$.actors[0].props.${prop}` },
      ]);
    }
  });
  it('stays independent of registry state and does not log deprecations', () => {
    defineActor('Injected', { components: { root: scene() } });
    expect(check('', [['src/level.json', level('Injected')]])).toMatchObject([
      { code: 'GAMEABLE_LEVEL_INVALID' },
    ]);
    const warn = vi.spyOn(console, 'warn');
    try {
      expect(check('', [['src/level.json', level('StaticMeshActor', { asset: 'sword' })]])).toEqual(
        [],
      );
      expect(warn).not.toHaveBeenCalled();
      resetActorRegistry();
      expect(check('', [['src/level.json', level('MeshActor', { asset: 'sword' })]])).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
  it('caps dynamic warnings at 20 in deterministic file order', () => {
    const files = [
      ['assets.json', assets],
      ['src/z.ts', 'assetId(name);'.repeat(21)],
      ['src/a.ts', 'assetId(other);'],
    ] as [string, string][];
    const diagnostics = checkGame({ files: new Map(files) });
    expect(diagnostics).toHaveLength(20);
    expect(diagnostics[0].file).toBe('src/a.ts');
    expect(checkGame({ files: new Map(files.reverse()) })).toEqual(diagnostics);
  });
  it('a level with an unknown class fails; the same class declared with defineActor passes', () => {
    const files: [string, string][] = [['src/level.json', level('Custom')]];
    expect(check('', files)).toMatchObject([
      { code: 'GAMEABLE_LEVEL_INVALID', path: '$.actors[0].class' },
    ]);
    expect(check("defineActor('Custom', { components: { root: scene() } })", files)).toEqual([]);
    expect(check("defineActor<MyProps>('Custom', {})", files)).toEqual([]);
    expect(check('', files)).toHaveLength(1); // no class state retained between checks
  });
  it('recognizes the SDK actor declaration wrappers', () => {
    for (const name of ['defineAIController', 'defineGameMode', 'definePlayerController']) {
      expect(check(`${name}('Custom', {})`, [['src/level.json', level('Custom')]])).toEqual([]);
    }
  });
  it('a level prop referencing a missing asset fails with its JSON path', () => {
    expect(check('', [['src/level.json', level('MeshActor', { asset: 'swrod' })]])).toMatchObject([
      {
        code: 'GAMEABLE_UNKNOWN_ASSET',
        path: '$.actors[0].props.asset',
        line: 12,
      },
    ]);
  });
  it('validates premade prop metadata and level place', () => {
    const result = check('', [
      [
        'src/level.json',
        JSON.stringify({
          format: 1,
          place: 'swrod',
          actors: [{ class: 'PointLight', position: [0, 0, 0], props: { intensity: -1 } }],
        }),
      ],
    ]);
    expect(result.some((d) => d.path === '$.place' && d.code === 'GAMEABLE_UNKNOWN_ASSET')).toBe(
      true,
    );
    expect(
      result.some(
        (d) => d.path === '$.actors[0].props.intensity' && d.code === 'GAMEABLE_LEVEL_INVALID',
      ),
    ).toBe(true);
  });
  it('a game without a manifest yields no asset diagnostics', () => {
    expect(
      checkGame({
        files: new Map([
          ['src/game.ts', "assetId('missing'); assetId(name)"],
          ['src/level.json', level('MeshActor', { asset: 'missing' })],
        ]),
      }),
    ).toEqual([]);
  });
  it('invalid manifest JSON reports line and column', () => {
    expect(check('', [['assets.json', '{\n  "assets": [\n}']])).toMatchObject([
      {
        code: 'GAMEABLE_ASSET_MANIFEST',
        severity: 'error',
        line: 3,
        column: 1,
      },
    ]);
  });
  it('rejects invalid manifest shapes and reports an explicitly missing manifest', () => {
    for (const data of [null, [], {}, { assets: [{}] }, { assets: [null] }]) {
      expect(check('', [['assets.json', JSON.stringify(data)]])).toMatchObject([
        { code: 'GAMEABLE_ASSET_MANIFEST' },
      ]);
    }
    expect(checkGame({ files: new Map(), manifestPath: 'custom.json' })).toMatchObject([
      { file: 'custom.json', code: 'GAMEABLE_ASSET_MANIFEST' },
    ]);
  });
  it('checks facade calls, playlists, prefab fields and escaped ids', () => {
    expect(
      check(
        "ctx.audio.play('swrod'); music.stems(['swrod']); cutscene.preload('swrod'); character.say(1, 'text', 'swrod'); prefab({asset: 'swrod', body: {fit: 'swrod'}}); mesh('swrod'); audioComponent('swrod'); defineGame({assets: ['swrod']});",
      ),
    ).toHaveLength(9);
    expect(check("assetId('sw\\u006frd'); assetId(42);")).toEqual([]);
  });
  it('ignores nonliteral string expressions, regex bodies and code outside src', () => {
    expect(check("const re = /assetId('missing')/; assetId('sword' + suffix)")).toMatchObject([
      { code: 'GAMEABLE_DYNAMIC_ASSET' },
    ]);
    expect(check('', [['tools/test.ts', "assetId('missing')"]])).toEqual([]);
  });
});

it('formatDiagnostic output matches the tsc-like shape exactly', () => {
  expect(
    formatDiagnostic({
      file: 'src/level.json',
      code: 'GAMEABLE_LEVEL_INVALID',
      severity: 'error',
      message: 'Fix class',
      path: '$.actors[0].class',
    }),
  ).toBe('src/level.json(1,1): error GAMEABLE_LEVEL_INVALID: Fix class [$.actors[0].class]');
  expect(
    formatDiagnostic({
      file: 'src/game.ts',
      line: 5,
      column: 8,
      code: 'GAMEABLE_DYNAMIC_ASSET',
      severity: 'warning',
      message: 'Use a literal',
    }),
  ).toBe('src/game.ts(5,8): warning GAMEABLE_DYNAMIC_ASSET: Use a literal');
});

it('every template in templates/* passes', () => {
  const root = fileURLToPath(new URL('../../../../templates/', import.meta.url));
  const collect = (
    dir: string,
    prefix = '',
    files = new Map<string, string>(),
  ): Map<string, string> => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', 'dist', '.gameable', '.git'].includes(entry.name)) continue;
      const relative = `${prefix}${entry.name}`;
      if (entry.isDirectory()) collect(`${dir}/${entry.name}`, `${relative}/`, files);
      else if (/\.(?:ts|tsx|js|mjs|json)$/.test(entry.name))
        files.set(relative, readFileSync(`${dir}/${entry.name}`, 'utf8'));
    }
    return files;
  };
  for (const template of readdirSync(root, { withFileTypes: true }).filter((entry) =>
    entry.isDirectory(),
  )) {
    const errors = checkGame({ files: collect(`${root}/${template.name}`) }).filter(
      (d) => d.severity === 'error',
    );
    expect(errors.map(formatDiagnostic), template.name).toEqual([]);
  }
});
