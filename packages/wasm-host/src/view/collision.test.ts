import type { Engine } from '@gameable/core';
import { Group, Scene } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { collisionScene } from './collision';

describe('collision capture', () => {
  it.each([false, true])('restores the prior debug attachment (enabled: %s)', (enabled) => {
    const scene = new Scene();
    const debug = new Group();
    if (enabled) scene.add(debug);
    const physics = { debugWireframe: (next: Scene | null) => {
      debug.removeFromParent();
      next?.add(debug);
    } };
    const engine = { scene, modules: { tryGet: () => physics } } as unknown as Engine;
    const shot = collisionScene(engine);
    expect(debug.parent).toBe(shot.scene);
    shot.restore();
    expect(debug.parent).toBe(enabled ? scene : null);
  });
});
