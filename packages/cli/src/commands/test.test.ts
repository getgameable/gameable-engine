import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';
import { discoverGameTests } from '@gameable/test-harness/node';
import { main } from '../cli.js';

// Command tests compile and start isolated workers; allow time for the full CLI suite.
vi.setConfig({ testTimeout: 30_000 });

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});
function game(source?: string): string {
  const root = mkdtempSync(join(tmpdir(), 'game-tests-'));
  roots.push(root);
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'src/game.ts'), 'export default {};');
  if (source !== undefined) writeFileSync(join(root, 'src/smoke.gametest.ts'), source);
  return root;
}
it('discovers test_ exports in *.gametest.ts files only', () => {
  const root = game(
    `export function test_z() {}\nexport const test_a = async () => {};\nexport function helper() {}\nexport const test_data = 3;`,
  );
  writeFileSync(join(root, 'src/ignored.test.ts'), 'export function test_ignored() {}');
  mkdirSync(join(root, 'src/nested'));
  writeFileSync(join(root, 'src/nested/other.gametest.ts'), 'export function test_nested() {}');
  expect(discoverGameTests(root)).toEqual([
    { file: 'src/nested/other.gametest.ts', name: 'test_nested' },
    { file: 'src/smoke.gametest.ts', name: 'test_a' },
    { file: 'src/smoke.gametest.ts', name: 'test_data' },
    { file: 'src/smoke.gametest.ts', name: 'test_z' },
  ]);
});
it('a passing and a failing test are reported with exit code 2', async () => {
  const root = game(
    `export function test_pass(t) { t.step(); t.expect(1).toBe(1); }\nexport async function test_fail() { throw new Error('door stayed shut'); }`,
  );
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  expect(await main(['test'], root)).toBe(2);
  expect(log.mock.calls.flat()).toEqual(['FAIL test_fail: door stayed shut', 'PASS test_pass']);
  expect(await main(['test', '--filter', 'pass', '--json'], root)).toBe(0);
  expect(JSON.parse(String(log.mock.calls.at(-1)?.[0]))).toEqual({ passed: 1, failed: [] });
});
it('a non-function test_ export fails that test with exit code 2', async () => {
  const root = game('export const test_data = 3; export function test_pass() {}');
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  expect(await main(['test', '--json'], root)).toBe(2);
  expect(JSON.parse(String(log.mock.calls.at(-1)?.[0]))).toEqual({
    passed: 1,
    failed: [
      {
        file: 'src/smoke.gametest.ts',
        name: 'test_data',
        message: 'Test export test_data must be a function (received number)',
      },
    ],
  });
});
it('a syntax error in a test file is exit code 1', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await main(['test'], game('export function test_bad( {'))).toBe(1);
});
it('a game or test import error is exit code 1', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const root = game("throw new Error('cannot load tests'); export function test_bad() {}");
  expect(await main(['test'], root)).toBe(1);
  writeFileSync(join(root, 'src/smoke.gametest.ts'), 'export function test_ok() {}');
  writeFileSync(
    join(root, 'src/game.ts'),
    "throw new Error('cannot load game'); export default {};",
  );
  expect(await main(['test'], root)).toBe(1);
});
it('a test that never finishes fails after the timeout', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const started = performance.now();
  expect(
    await main(['test'], game('export function test_hang() { return new Promise(() => {}); }')),
  ).toBe(2);
  expect(performance.now() - started).toBeGreaterThanOrEqual(10_000);
  expect(log.mock.calls.flat().join('\n')).toContain(
    'FAIL test_hang: Test timed out after 10000 ms',
  );
}, 60_000);
it('no test files exits 0', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  expect(await main(['test'], game())).toBe(0);
  expect(log).toHaveBeenCalledWith('no game tests (src/**/*.gametest.ts)');
});
it('the blank template smoke.gametest.ts passes through gameable test', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const root = fileURLToPath(new URL('../../../../templates/blank', import.meta.url));
  expect(await main(['test'], root)).toBe(0);
  expect(log).toHaveBeenCalledWith('PASS test_smoke');
  expect(await main(['check', '--tests'], root)).toBe(0);
});
it('check skips authored tests unless --tests is given', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const root = game(
    `assetId('missing'); export function test_bad() { throw new Error('failure'); }`,
  );
  expect(await main(['check'], root)).toBe(0);
});
it('check --tests reports test failures and emits one JSON object', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const root = game(`export function test_closed() { throw new Error('door stayed shut'); }`);
  expect(await main(['check', '--tests', '--json'], root)).toBe(2);
  expect(log).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({
    ok: false,
    diagnostics: [],
    tests: { passed: 0, failed: [{ name: 'test_closed', message: 'door stayed shut' }] },
  });
});
