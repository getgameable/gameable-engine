import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';
import { main } from '../cli.js';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});
function game(): string {
  const root = mkdtempSync(join(tmpdir(), 'check-command-'));
  roots.push(root);
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'src/game.ts'), "assetId('swrod');");
  writeFileSync(join(root, 'src/assets.json'), JSON.stringify({ assets: [{ id: 'sword' }] }));
  return root;
}
it('dispatches check and reports errors with file, line and column', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  expect(await main(['check'], game())).toBe(1);
  expect(log.mock.calls.flat().join('\n')).toMatch(
    /src\/game.ts\(1,\d+\): error GAMEABLE_UNKNOWN_ASSET/,
  );
});
it('returns JSON diagnostics and resolves --root against cwd', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const root = game();
  expect(await main(['check', '--json', '--root', root], tmpdir())).toBe(1);
  expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({
    ok: false,
    diagnostics: [{ file: 'src/game.ts', severity: 'error', code: 'GAMEABLE_UNKNOWN_ASSET' }],
  });
});
it('accepts the blank template', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  expect(
    await main(['check'], fileURLToPath(new URL('../../../../templates/blank', import.meta.url))),
  ).toBe(0);
});
it('reports warnings after errors and continues successfully with warnings alone', async () => {
  const root = game();
  writeFileSync(join(root, 'src/game.ts'), "assetId(computed);\nassetId('swrod');");
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  expect(await main(['check'], root)).toBe(1);
  expect(log.mock.calls[0][0]).toContain(': error ');
  expect(log.mock.calls[1][0]).toContain(': warning ');
  writeFileSync(join(root, 'src/game.ts'), 'assetId(computed);');
  expect(await main(['check'], root)).toBe(0);
});

it('summarizes inclusion and diagnoses an excluded entry', async () => {
  const root = game();
  mkdirSync(join(root, 'public/media'), { recursive: true });
  writeFileSync(join(root, 'public/media/keep.txt'), 'keep');
  writeFileSync(join(root, 'src/game.ts'), '');
  writeFileSync(
    join(root, 'src/assets.json'),
    JSON.stringify({
      version: 1,
      include: ['../public/media/**'],
      exclude: ['../public/media/private.txt'],
      assets: [{ id: 'private', type: 'audio', src: '/media/private.txt' }],
    }),
  );
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  expect(await main(['check'], root)).toBe(1);
  expect(log.mock.calls.flat().join('\n')).toContain('GAMEABLE_EXCLUDED_ASSET');
  expect(log.mock.calls.flat().join('\n')).toContain(
    'Inclusion: 1 extra files, 1 include / 1 exclude rules',
  );
});
