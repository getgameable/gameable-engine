import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, expect, it } from 'vitest';
import { main } from '../cli';

const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});
it('renames, retains aliases, rewrites code and level literals, and refuses existing ids or aliases', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rename-asset-'));
  scratch.push(dir);
  mkdirSync(join(dir, 'src'));
  const manifest = join(dir, 'src/assets.json');
  writeFileSync(
    manifest,
    JSON.stringify({
      version: 1,
      assets: [
        { id: 'old', aliases: ['older'], type: 'splat', src: '/x.spz' },
        { id: 'taken', type: 'audio', src: '/x.ogg' },
      ],
    }),
  );
  writeFileSync(
    join(dir, 'src/game.ts'),
    "assetId('old'); audio.play('old'); const text = 'old'; // assetId('old')",
  );
  writeFileSync(
    join(dir, 'src/level.json'),
    JSON.stringify({
      format: 1,
      place: 'old',
      actors: [{ class: 'MeshActor', position: [0, 0, 0], props: { asset: 'old', label: 'old' } }],
    }),
  );
  expect(await main(['rename-asset', 'old', 'new'], dir)).toBe(0);
  const renamed = JSON.parse(readFileSync(manifest, 'utf8')) as { assets: unknown[] };
  expect(renamed.assets[0]).toMatchObject({
    id: 'new',
    aliases: ['older', 'old'],
  });
  expect(readFileSync(join(dir, 'src/game.ts'), 'utf8')).toBe(
    "assetId('new'); audio.play('new'); const text = 'old'; // assetId('old')",
  );
  expect(JSON.parse(readFileSync(join(dir, 'src/level.json'), 'utf8'))).toMatchObject({
    place: 'new',
    actors: [{ props: { asset: 'new', label: 'old' } }],
  });
  const before = readFileSync(manifest, 'utf8');
  for (const newId of ['taken', 'older', 'BAD/ID'])
    expect(await main(['rename-asset', 'new', newId], dir)).toBe(1);
  expect(readFileSync(manifest, 'utf8')).toBe(before);
});
