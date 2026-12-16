import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { build, type Plugin } from 'vite';
import { gameable } from './plugin';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function game(): string {
  const root = mkdtempSync(join(tmpdir(), 'vite-check-'));
  roots.push(root);
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'index.html'), '<script type="module" src="/src/main.ts"></script>');
  writeFileSync(
    join(root, 'src/main.ts'),
    "function assetId(id: string) { return id; }\nconsole.log(assetId('swrod'));",
  );
  writeFileSync(join(root, 'src/assets.json'), JSON.stringify({ assets: [{ id: 'sword' }] }));
  return root;
}
async function compile(root: string, check?: 'error' | 'warn' | 'off'): Promise<unknown> {
  return build({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [gameable({ mode: 'direct', check, runtime: false }) as Plugin],
    build: { write: false },
  });
}
it('rejects a real Vite build with the source location and suggested asset', async () => {
  const result = compile(game());
  await expect(result).rejects.toHaveProperty('errors.0.pluginCode', 'GAMEABLE_CHECK');
  await expect(result).rejects.toThrow(
    /src\/main.ts\(2,\d+\): error GAMEABLE_UNKNOWN_ASSET:.*did you mean "sword"/,
  );
});
it.each(['warn', 'off'] as const)('builds with check: %s', async (check) => {
  await expect(compile(game(), check)).resolves.toBeDefined();
});
it('never checks the dev server buildStart hook', () => {
  const plugin = gameable();
  plugin.config?.({}, { command: 'serve' });
  plugin.configResolved?.({ root: game() });
  const warn = vi.fn<(warning: { code: string; message: string }) => void>();
  const error = vi.fn((): never => {
    throw new Error('unexpected check');
  });
  plugin.buildStart?.call({ warn, error });
  expect(warn).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
});
it('emits warnings in production without failing the build', () => {
  const root = game();
  writeFileSync(join(root, 'src/main.ts'), 'assetId(computed);');
  const plugin = gameable();
  plugin.config?.({}, { command: 'build' });
  plugin.configResolved?.({ root });
  const warn = vi.fn<(warning: { code: string; message: string }) => void>();
  const error = vi.fn((): never => {
    throw new Error('unexpected error');
  });
  plugin.buildStart?.call({ warn, error });
  expect(warn).toHaveBeenCalledOnce();
  expect(warn.mock.calls[0][0].code).toBe('GAMEABLE_CHECK');
  expect(warn.mock.calls[0][0].message).toContain('warning GAMEABLE_DYNAMIC_ASSET');
  expect(error).not.toHaveBeenCalled();
});
