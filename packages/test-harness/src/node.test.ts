import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { discoverGameTests, runGameTests } from './node';

vi.setConfig({ testTimeout: 30_000 });

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
it('gives every test fresh game module state and strict manifest assets', async () => {
  const root = mkdtempSync(join(tmpdir(), 'game-test-isolation-'));
  roots.push(root);
  mkdirSync(join(root, 'src'));
  writeFileSync(
    join(root, 'src/assets.json'),
    JSON.stringify({ version: 1, assets: [{ id: 'known', type: 'gltf', src: 'unused.gltf' }] }),
  );
  writeFileSync(
    join(root, 'src/game.ts'),
    `
    let count = 0;
    export default {
      assets: ['known'],
      update(ctx) { ctx.hud.set({ count: ++count, started: ctx.started }); }
    };
  `,
  );
  writeFileSync(
    join(root, 'src/state.gametest.ts'),
    `
    export function test_first(t) {
      t.step(); t.expect(t.hud().count).toBe(1);
      t.expect(t.hud().started).toBe(true);
      t.expect(t.log.some(line => line.msg.includes('known'))).toBe(false);
    }
    export async function test_second(t) { t.step(); t.expect(t.hud().count).toBe(1); }
  `,
  );
  expect(await runGameTests(root)).toEqual({ passed: 2, failed: [] });
});

it('discovers aliases without executing test modules', () => {
  const root = mkdtempSync(join(tmpdir(), 'game-test-discovery-'));
  roots.push(root);
  mkdirSync(join(root, 'src'));
  writeFileSync(
    join(root, 'src/exports.gametest.ts'),
    `
    throw new Error('discovery must not execute this');
    function helper() {}
    export { helper as test_alias };
    export const test_data = 3;
    export type test_type = number;
  `,
  );
  expect(discoverGameTests(root)).toEqual([
    { file: 'src/exports.gametest.ts', name: 'test_alias' },
    { file: 'src/exports.gametest.ts', name: 'test_data' },
  ]);
});
