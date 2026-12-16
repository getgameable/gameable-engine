import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { readGameFiles } from './node';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it('reads supported sources and manifests in deterministic POSIX order, skipping tests and outputs', () => {
  const root = mkdtempSync(join(tmpdir(), 'gameable-check-'));
  roots.push(root);
  function file(path: string, text = 'text'): void {
    const target = join(root, path);
    mkdirSync(join(target, '..'), { recursive: true });
    writeFileSync(target, text);
  }
  const included = [
    'src/z.tsx',
    'src/deep/a.js',
    'src/b.mjs',
    'src/a.ts',
    'src/assets.json',
    'assets.json',
    'public/assets.json',
  ];
  for (const path of included) file(path);
  for (const directory of ['node_modules', 'dist', 'build', '.gameable', 'tests', '__tests__'])
    file(`src/deep/${directory}/hidden.ts`);
  for (const path of [
    'src/a.test.ts',
    'src/smoke.gametest.ts',
    'src/a.test.json',
    'src/large.ts',
    'src/image.png',
    'outside.ts',
    'public/other.json',
  ])
    file(path, path === 'src/large.ts' ? 'x'.repeat(2 * 1024 * 1024 + 1) : 'skip');
  file('src/limit.ts', 'x'.repeat(2 * 1024 * 1024));
  symlinkSync(join(root, 'src/a.ts'), join(root, 'src/link.ts'));
  symlinkSync(join(root, 'src'), join(root, 'src/loop'), 'dir');
  const files = readGameFiles(root);
  expect([...files.keys()]).toEqual([...included, 'src/limit.ts'].sort());
  expect(files.get('src/a.ts')).toBe('text');
  expect([...readGameFiles(root)]).toEqual([...files]);
});

it('accepts a project without a src directory or manifests', () => {
  const root = mkdtempSync(join(tmpdir(), 'gameable-empty-'));
  roots.push(root);
  expect(readGameFiles(root).size).toBe(0);
});
