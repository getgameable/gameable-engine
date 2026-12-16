import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { validateBundleManifest } from './manifest.js';
import { inventoryBundle, validateBundleDirectory } from './node.js';

function valid() {
  return {
    schemaVersion: 1,
    gameId: 'tiny-game',
    version: '1.2.3-beta.1+build',
    slug: 'tiny-game',
    engine: { version: '0.1.0', guestContract: 'gameable:engine@0.2.0' },
    modules: [{ id: 'characters', version: '0.1.0' }],
    guest: { entry: 'game.js' },
    settings: 'settings.json',
    assets: 'assets.json',
    files: ['game.js', 'settings.json', 'assets.json'].map((path) => ({
      path,
      bytes: 0,
      sha256: '0'.repeat(64),
      contentType: 'application/json',
    })),
  };
}

describe('bundle manifest', () => {
  it('accepts valid manifests', () => {
    expect(validateBundleManifest(valid()).gameId).toBe('tiny-game');
  });
  it.each([0, 4, '1', undefined])('rejects schemaVersion %s', (schemaVersion) => {
    expect(() => validateBundleManifest({ ...valid(), schemaVersion })).toThrow('schemaVersion');
  });
  it.each(['ab', 'A-game', 'a_game', '-game', 'x'.repeat(64)])('rejects id %s', (gameId) => {
    expect(() => validateBundleManifest({ ...valid(), gameId })).toThrow('gameId');
  });
  it.each(['', 'a/b', 'UPPER', 'x'.repeat(81)])('rejects slug %s', (slug) => {
    expect(() => validateBundleManifest({ ...valid(), slug })).toThrow('slug');
  });
  it.each(['1', 'v1.0.0', '01.0.0', '1.0.0-01', '1.0.0-', '1.0.0+'])(
    'rejects version %s',
    (version) => {
      expect(() => validateBundleManifest({ ...valid(), version })).toThrow('semver');
      expect(() =>
        validateBundleManifest({ ...valid(), engine: { ...valid().engine, version } }),
      ).toThrow('semver');
      expect(() =>
        validateBundleManifest({ ...valid(), modules: [{ id: 'physics-jolt', version }] }),
      ).toThrow('semver');
    },
  );
  it.each([
    '/game.js',
    '../game.js',
    'guest/../game.js',
    'C:/game.js',
    'guest\\game.js',
    'https://host/game.js',
    '%2e%2e/game.js',
    './game.js',
  ])('rejects path %s', (path) => {
    const m = valid();
    m.files[0].path = path;
    expect(() => validateBundleManifest(m)).toThrow('path');
    expect(() => validateBundleManifest({ ...valid(), guest: { entry: path } })).toThrow('path');
  });
  it('rejects duplicate paths', () => {
    const m = valid();
    m.files.push(m.files[0]);
    expect(() => validateBundleManifest(m)).toThrow('Duplicate');
  });
  it.each(['game.js', 'settings.json', 'assets.json'])(
    'requires inventory entry for %s',
    (path) => {
      const m = valid();
      m.files = m.files.filter((f) => f.path !== path);
      expect(() => validateBundleManifest(m)).toThrow('Missing files entry');
    },
  );
  it('rejects invalid module ids and contracts', () => {
    expect(() =>
      validateBundleManifest({ ...valid(), modules: [{ id: '../module', version: '1.0.0' }] }),
    ).toThrow('module id');
    expect(() =>
      validateBundleManifest({ ...valid(), engine: { version: '1.0.0', guestContract: 'bad' } }),
    ).toThrow('guestContract');
  });
  it('checks all file sizes and hashes and rejects missing and unlisted payloads', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bundle-validator-'));
    try {
      for (const f of valid().files) writeFileSync(join(dir, f.path), 'abcd');
      const m = { ...valid(), files: inventoryBundle(dir) };
      expect(validateBundleDirectory(dir, m).files).toHaveLength(3);
      writeFileSync(join(dir, 'game.js'), 'a');
      expect(() => validateBundleDirectory(dir, m)).toThrow('Size mismatch');
      writeFileSync(join(dir, 'game.js'), 'dcba');
      expect(() => validateBundleDirectory(dir, m)).toThrow('SHA-256 mismatch');
      writeFileSync(join(dir, 'game.js'), 'abcd');
      writeFileSync(join(dir, 'extra.bin'), 'x');
      expect(() => validateBundleDirectory(dir, m)).toThrow('Unlisted files');
      rmSync(join(dir, 'extra.bin'));
      rmSync(join(dir, 'game.js'));
      expect(() => validateBundleDirectory(dir, m)).toThrow('Missing file');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

it('hashes canonical exact compositions deterministically, independent of module order', async () => {
  const { compositionId, canonicalComposition } = await import('./manifest.js');
  const { createHash } = await import('node:crypto');
  const versions = {
    core: '1.2.3',
    modules: [
      { id: 'rooms', version: '2.0.0' },
      { id: 'net', version: '1.0.0' },
    ],
  };
  const canonical =
    '{"core":"1.2.3","modules":[{"id":"net","version":"1.0.0"},{"id":"rooms","version":"2.0.0"}]}';
  expect(canonicalComposition(versions)).toBe(canonical);
  const id = await compositionId(versions);
  expect(id).toBe(createHash('sha256').update(canonical).digest('hex').slice(0, 16));
  expect(await compositionId({ ...versions, modules: [...versions.modules].reverse() })).toBe(id);
  expect(await compositionId({ ...versions, core: '1.2.4' })).not.toBe(id);
  expect(await compositionId({ ...versions, modules: [{ id: 'net', version: '1.0.1' }] })).not.toBe(
    id,
  );
});

it('validates schema 2 exact modules without coupling their versions to core', async () => {
  const { compositionId } = await import('./manifest.js');
  const versions = { core: '1.0.0', modules: [{ id: 'net', version: '2.0.0' }] };
  const engine = {
    ...versions,
    compositionId: await compositionId(versions),
    guestContract: 'gameable:engine@0.2.0',
  };
  const manifest = { ...valid(), modules: undefined, schemaVersion: 2, engine };
  expect(validateBundleManifest(manifest)).toEqual(manifest);
  for (const patch of [
    { core: '^1.0.0' },
    { compositionId: '../bad' },
    { modules: [versions.modules[0], versions.modules[0]] },
    { modules: [{ id: 'net', version: '*' }] },
    { modules: undefined },
  ])
    expect(() =>
      validateBundleManifest({ ...manifest, engine: { ...engine, ...patch } }),
    ).toThrow();
});

it('schema 3 validates shared origins while old schemas reject from fields', () => {
  const manifest = {
    ...valid(),
    schemaVersion: 3,
    engine: {
      compositionId: '0123456789abcdef',
      core: '0.1.0',
      modules: [],
      guestContract: 'gameable:engine@0.2.0',
    },
    files: valid().files.map((file) => ({ ...file, from: '1.0.0' })),
  };
  expect(validateBundleManifest(manifest).files[0].from).toBe('1.0.0');
  for (const from of ['../other', 'https://elsewhere.test', manifest.version]) {
    expect(() =>
      validateBundleManifest({
        ...manifest,
        files: [{ ...manifest.files[0], from }, ...manifest.files.slice(1)],
      }),
    ).toThrow('shared file');
  }
  expect(() => validateBundleManifest({ ...valid(), files: manifest.files })).toThrow(
    'shared file',
  );
});
