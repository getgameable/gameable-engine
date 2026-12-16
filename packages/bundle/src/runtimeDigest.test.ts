import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { compositionId } from './manifest.js';
import { runtimeDigest } from './runtimeDigest.js';

const scratch: string[] = [];
afterEach(() => {
  for (const path of scratch.splice(0)) rmSync(path, { recursive: true, force: true });
});
function runtime() {
  const dir = mkdtempSync(join(tmpdir(), 'runtime-digest-'));
  scratch.push(dir);
  return dir;
}

it('hashes every served file including manifests, nested assets and frame.html, excluding only composition.json', async () => {
  const dir = runtime();
  const paths = ['player.js', 'frame.html', 'manifest.json', 'chunks/a.js', 'assets/a.wasm'];
  for (const path of paths) {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), 'runtime');
  }
  const versions = { core: '0.0.0', modules: [] };
  const digest = runtimeDigest(dir);
  const id = await compositionId({ ...versions, runtimeDigest: digest });
  for (const path of paths) {
    writeFileSync(join(dir, path), 'runtimE');
    expect(await compositionId({ ...versions, runtimeDigest: runtimeDigest(dir) })).not.toBe(id);
    writeFileSync(join(dir, path), 'runtime');
  }
  writeFileSync(join(dir, 'composition.json'), 'ignored metadata');
  expect(runtimeDigest(dir)).toBe(digest);
  renameSync(join(dir, 'frame.html'), join(dir, 'other.html'));
  expect(runtimeDigest(dir)).not.toBe(digest);
});

it('ignores root paths, timestamps and creation order', () => {
  const first = runtime();
  const second = runtime();
  for (const path of ['z.js', 'a.js']) writeFileSync(join(first, path), path);
  for (const path of ['a.js', 'z.js']) {
    writeFileSync(join(second, path), readFileSync(join(first, path)));
    utimesSync(join(second, path), 0, 0);
  }
  expect(runtimeDigest(first)).toBe(runtimeDigest(second));
  writeFileSync(join(second, 'extra'), '');
  expect(runtimeDigest(first)).not.toBe(runtimeDigest(second));
});

it('rejects symlinks instead of ignoring served files', () => {
  const dir = runtime();
  writeFileSync(join(dir, 'player.js'), 'runtime');
  symlinkSync(join(dir, 'player.js'), join(dir, 'alias.js'));
  expect(() => runtimeDigest(dir)).toThrow('Not a regular runtime file');
});
