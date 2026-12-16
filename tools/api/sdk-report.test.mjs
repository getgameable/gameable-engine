import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const directory = dirname(fileURLToPath(import.meta.url));
const script = join(directory, 'sdk-report.mjs');

// Real CLI checks over isolated source fixtures: no SDK sources are mutated.
test('SDK report gates the public type surface', async (t) => {
  const fixture = mkdtempSync(join(directory, '.sdk-report-test-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  mkdirSync(join(fixture, 'src'));
  const manifest = {
    name: '@gameable/sdk',
    version: '0.0.0',
    type: 'module',
    exports: {
      '.': { 'gameable-source': './src/index.ts', types: './dist/index.d.ts' },
      './extra': { 'gameable-source': './src/extra.ts', types: './dist/extra.d.ts' },
      './package.json': './package.json',
      './wit/*.wit': './dist/wit/*.wit',
    },
  };
  writeFileSync(join(fixture, 'package.json'), JSON.stringify(manifest));
  writeFileSync(
    join(fixture, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'bundler',
        rootDir: 'src',
        types: [],
        skipLibCheck: true,
      },
      include: ['src'],
    }),
  );
  const baseline = {
    'index.ts':
      "export { greet as hello } from './surface';\nexport type { Reply } from './surface';\n",
    'surface.ts':
      'export interface Reply { text: string }\nexport function greet(name: string): Reply { return { text: name }; }\n',
    'extra.ts': 'export const version = 1;\n',
  };
  const reset = () => {
    for (const [name, source] of Object.entries(baseline))
      writeFileSync(join(fixture, 'src', name), source);
    writeFileSync(join(fixture, 'package.json'), JSON.stringify(manifest));
  };
  const run = (check = true) => {
    const result = spawnSync(
      process.execPath,
      [script, '--package-dir', fixture, ...(check ? ['--check'] : [])],
      {
        encoding: 'utf8',
        timeout: 60_000,
      },
    );
    assert.ifError(result.error);
    return { status: result.status, output: result.stdout + result.stderr };
  };
  reset();
  const generated = run(false);
  assert.equal(generated.status, 0, generated.output);
  const reportPath = join(fixture, 'api/sdk.api.md');
  const report = readFileSync(reportPath, 'utf8');
  assert.match(report, /export function hello\(name: string\): Reply;/);
  assert.match(report, /## `\.\/extra`/);
  assert.match(report, /\.\/wit\/\*\.wit/);

  const cases = [
    ['unchanged surface passes', () => {}, true],
    [
      'adding a root export fails',
      () => {
        writeFileSync(
          join(fixture, 'src/index.ts'),
          baseline['index.ts'] + 'export const added = true;\n',
        );
      },
    ],
    [
      'removing a root export fails',
      () => {
        writeFileSync(join(fixture, 'src/index.ts'), "export type { Reply } from './surface';\n");
      },
    ],
    [
      'changing a re-exported signature fails',
      () => {
        writeFileSync(
          join(fixture, 'src/surface.ts'),
          baseline['surface.ts']
            .replace('name: string', 'name: number')
            .replace('text: name', 'text: String(name)'),
        );
      },
    ],
    [
      'changing a value export to type-only fails',
      () => {
        writeFileSync(
          join(fixture, 'src/index.ts'),
          baseline['index.ts'].replace('export {', 'export type {'),
        );
      },
    ],
    [
      'changing a reachable interface fails',
      () => {
        writeFileSync(
          join(fixture, 'src/surface.ts'),
          baseline['surface.ts'].replace('text: string', 'text: string; code?: number'),
        );
      },
    ],
    [
      'changing a subpath signature fails',
      () => {
        writeFileSync(join(fixture, 'src/extra.ts'), 'export const version = 2;\n');
      },
    ],
    [
      'adding a public subpath fails',
      () => {
        writeFileSync(
          join(fixture, 'package.json'),
          JSON.stringify({
            ...manifest,
            exports: {
              ...manifest.exports,
              './new': { 'gameable-source': './src/extra.ts', types: './dist/new.d.ts' },
            },
          }),
        );
      },
    ],
    [
      'removing a public subpath fails',
      () => {
        const exports = { ...manifest.exports };
        delete exports['./extra'];
        writeFileSync(join(fixture, 'package.json'), JSON.stringify({ ...manifest, exports }));
      },
    ],
    [
      'implementation and doc edits leave the report unchanged',
      () => {
        writeFileSync(
          join(fixture, 'src/surface.ts'),
          baseline['surface.ts']
            .replace('export function', '/** Different documentation. */\nexport function')
            .replace('text: name', 'text: name.toUpperCase()'),
        );
      },
      true,
    ],
    [
      'CRLF checkout passes',
      () => {
        writeFileSync(reportPath, report.replaceAll('\n', '\r\n'));
      },
      true,
    ],
  ];
  for (const [name, mutate, passes = false] of cases) {
    await t.test(name, () => {
      reset();
      writeFileSync(reportPath, report);
      mutate();
      const before = readFileSync(reportPath, 'utf8');
      const checked = run();
      assert.equal(checked.status, passes ? 0 : 1, checked.output);
      assert.equal(
        readFileSync(reportPath, 'utf8'),
        before,
        '--check must not update the baseline',
      );
      if (!passes) {
        assert.match(checked.output, /--- .*\(committed\)/);
        assert.match(checked.output, /\+\+\+ .*\(current\)/);
        assert.match(checked.output, /@@ -\d+,\d+ \+\d+,\d+ @@/);
        assert.match(checked.output, /SDK API report is stale/);
      }
    });
  }
  await t.test('regeneration acknowledges an intentional API change', () => {
    reset();
    writeFileSync(join(fixture, 'src/extra.ts'), 'export const version = 2;\n');
    assert.equal(run(false).status, 0);
    const checked = run();
    assert.equal(checked.status, 0, checked.output);
  });
});
