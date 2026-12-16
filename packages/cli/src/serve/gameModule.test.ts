import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { readGameModule } from './gameModule.js';
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function fixture(settings?: unknown, physics?: unknown) {
  const dir = mkdtempSync(join(tmpdir(), 'game-module-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'src'));
  if (settings) writeFileSync(join(dir, 'settings.json'), JSON.stringify(settings));
  if (physics) writeFileSync(join(dir, 'src/physicsOptions.ts'), 'export {};');
  const server = {
    ssrLoadModule: (url: string) =>
      Promise.resolve(
        url === '/src/game.ts'
          ? { default: { world: { gravity: -9.81 } } }
          : { PHYSICS_OPTIONS: physics },
      ),
    close: async () => {},
  };
  return { dir, server };
}
const authored = {
  schemaVersion: 1,
  features: {},
  world: { gravity: -9.81 },
  maxPlayers: 1,
  sendHz: 20,
  physics: { gravity: [0, -9.81, 0], substeps: 2 },
  ui: { theme: { shell: 'gameable', gameplay: 'raceCandy' } },
};
it('loads authored physics without physicsOptions.ts and retains UI', async () => {
  const f = fixture(authored);
  expect(await readGameModule(f.server, f.dir)).toMatchObject({
    settings: authored,
    physics: authored.physics,
    physicsFrom: 'settings.json',
  });
});
it('keeps legacy gravity fallback and strips host-only wasmUrl in legacy physics module', async () => {
  const f = fixture();
  expect(await readGameModule(f.server, f.dir)).toMatchObject({
    physics: { gravity: [0, -9.81, 0] },
  });
  const p = fixture(undefined, { gravity: [0, -9.81, 0], wasmUrl: '/host.wasm' });
  expect((await readGameModule(p.server, p.dir)).physics).toEqual({ gravity: [0, -9.81, 0] });
});
it.each([
  { ...authored, maxPlayers: 2 },
  { ...authored, world: { gravity: -10 } },
  { ...authored, physics: { wasmUrl: 'bad' } },
  { ...authored, gameplay: {} },
])('rejects malformed authored settings or host/guest drift', async (settings) => {
  const f = fixture(settings);
  await expect(readGameModule(f.server, f.dir)).rejects.toThrow();
});
it('rejects conflicting authored and physicsOptions sources', async () => {
  const f = fixture(authored, { gravity: [0, -9.81, 0], substeps: 3 });
  await expect(readGameModule(f.server, f.dir)).rejects.toThrow('physicsOptions');
});
