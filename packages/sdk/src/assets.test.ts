import { expect, it, vi } from 'vitest';
import { createMockHost } from '@gameable/test-harness';
import { assetUrl, createAssetRegistry, parseManifest } from '@gameable/assets';
import { assetId } from './assets';
import { createRuntimeState } from './runtimeState';
import { setActiveRuntime } from './state';

it('an alias resolves and warns once through the guest log', () => {
  const registry = createAssetRegistry({
    manifest: parseManifest({
      version: 1,
      assets: [{ id: 'new', aliases: ['old'], type: 'audio', src: '/x.ogg' }],
    }),
  });
  const host = createMockHost();
  host.resolveId = (name) => registry.resolve(name);
  host.describe = vi.fn((id: number) => ({
    id,
    name: registry.idOf(id) ?? '',
    kind: 'audio' as const,
    tags: [],
    ready: false,
    hasCollider: false,
  }));
  const rt = createRuntimeState(host, {}, 32);
  const previous = setActiveRuntime(rt);
  try {
    expect(assetId('old')).toBe(assetId('new'));
    expect(assetId('old')).toBe(1);
    expect(host.log_).toEqual([
      { level: 'warn', msg: 'GAMEABLE_ASSET_ALIAS_USED: "old" is now "new"' },
    ]);
    expect(assetUrl('old')).toBe(registry.url('new'));
  } finally {
    setActiveRuntime(previous);
    registry.dispose();
  }
});
