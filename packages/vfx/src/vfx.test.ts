import { expect, it, vi } from 'vitest';
import { Scene } from 'three/webgpu';
import type { Engine, Quality } from '@gameable/core';
import { createVfx } from './vfx.js';
vi.mock('./post/index.js', () => ({ createPostStack: () => ({ set: vi.fn(), dispose: vi.fn() }) }));
it('scales existing pool capacity options at creation and after a quality change', () => {
  let changed = (): void => undefined;
  const quality = {
    vfxCapacityScale: 0.35,
    subscribe(listener: () => void) {
      changed = listener;
      return () => undefined;
    },
  };
  const engine = {
    scene: new Scene(),
    quality: quality as unknown as Quality,
    graph: { get: () => undefined },
    setPost: vi.fn(),
  } as unknown as Engine;
  const vfx = createVfx(engine, { capacity: 100 });
  const capacity = (): number =>
    (vfx.particles.objects[0] as unknown as { geometry: { instanceCount: number } }).geometry
      .instanceCount;
  expect(capacity()).toBe(35);
  vfx.effect({
    action: 'play',
    effect: 1,
    preset: 'fire',
    position: { x: 0, y: 0, z: 0 },
    direction: { x: 0, y: 1, z: 0 },
    scale: 1,
    intensity: 1,
  });
  vfx.update(0.1);
  expect(vfx.particles.stats.emitters).toBe(1);
  const total = vfx.particles.stats.total;
  quality.vfxCapacityScale = 0.7;
  changed();
  expect(capacity()).toBe(70);
  expect(vfx.particles.stats.emitters).toBe(1);
  vfx.update(0.1);
  expect(vfx.particles.stats.total).toBeGreaterThan(total);
  quality.vfxCapacityScale = 1;
  changed();
  expect(capacity()).toBe(100);
  vfx.dispose();
  expect(engine.scene.children).toHaveLength(0);
});
