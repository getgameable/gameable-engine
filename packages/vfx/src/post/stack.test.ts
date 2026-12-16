import { Color, FogExp2, HalfFloatType, RenderPipeline, Scene, Vector2 } from 'three/webgpu';
import type { WebGPURenderer } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';

import { createPostStack } from './stack.js';

describe('post stack without a GPU', () => {
  it('bypasses neutral, allocates lazily, and resizes to the drawing buffer', () => {
    const size = new Vector2(320, 180);
    const getDrawingBufferSize = vi.fn((out: Vector2) => out.copy(size));
    const renderer = { getDrawingBufferSize } as unknown as WebGPURenderer;
    const post = createPostStack(renderer, new Scene());
    expect(post.active).toBe(false);
    expect(post.target(renderer)).toBeNull();
    expect(getDrawingBufferSize).not.toHaveBeenCalled();
    post.set({ reset: false, bloom: 0.5 });
    const target = post.target(renderer);
    expect(post.active).toBe(true);
    expect(target).toMatchObject({ width: 320, height: 180, depthBuffer: true });
    expect(target?.texture.type).toBe(HalfFloatType);
    size.set(640, 360);
    expect(post.target(renderer)).toBe(target);
    expect(target).toMatchObject({ width: 640, height: 360 });
    post.set({ reset: true });
    expect(post.target(renderer)).toBeNull();
    post.dispose();
  });

  it('keeps bloom threshold and radius dormant until bloom is enabled', () => {
    const getDrawingBufferSize = vi.fn((out: Vector2) => out.set(320, 180));
    const renderer = { getDrawingBufferSize } as unknown as WebGPURenderer;
    const post = createPostStack(renderer, new Scene());
    try {
      post.set({ reset: false, bloomThreshold: 2 });
      post.set({ reset: false, bloomRadius: 1 });
      expect(post.active).toBe(false);
      expect(post.target(renderer)).toBeNull();
      expect(getDrawingBufferSize).not.toHaveBeenCalled();
      post.set({ reset: false, bloom: 0.5 });
      expect(post.active).toBe(true);
      expect(post.target(renderer)).not.toBeNull();
      expect(post.settings).toMatchObject({ bloomThreshold: 2, bloomRadius: 1 });
      post.set({ reset: false, bloom: 0 });
      expect(post.active).toBe(false);
      expect(post.target(renderer)).toBeNull();
    } finally {
      post.dispose();
    }
  });

  it('rebuilds only for tone mode or bloom enable changes, including after bypass', () => {
    const renderer = { setRenderTarget: vi.fn() } as unknown as WebGPURenderer;
    const post = createPostStack(renderer, new Scene());
    const graphs: unknown[] = [];
    const render = vi.spyOn(RenderPipeline.prototype, 'render').mockImplementation(function (
      this: RenderPipeline,
    ) {
      graphs.push(this.outputNode);
    });
    try {
      post.set({ reset: false, bloom: 0.5 });
      post.present(renderer);
      post.set({ reset: false, bloom: 1, bloomRadius: 0.6, bloomThreshold: 2, exposure: 2 });
      post.present(renderer);
      expect(graphs[1]).toBe(graphs[0]);
      post.set({ reset: false, toneMapping: 'aces' });
      post.present(renderer);
      expect(graphs[2]).not.toBe(graphs[1]);
      post.set({ reset: true });
      post.present(renderer);
      expect(graphs).toHaveLength(3);
      post.set({ reset: false, exposure: 2 });
      post.present(renderer);
      expect(graphs[3]).not.toBe(graphs[2]);
    } finally {
      render.mockRestore();
      post.dispose();
    }
  });

  it('reuses owned fog, clears it, and leaves game fog intact', () => {
    const scene = new Scene();
    const renderer = {} as WebGPURenderer;
    const post = createPostStack(renderer, scene);
    const own = new FogExp2(new Color(1, 0, 0), 0.2);
    scene.fog = own;
    post.set({ reset: false, exposure: 1 });
    expect(scene.fog).toBe(own);
    post.set({ reset: false, fogDensity: 0.1, fogColor: { x: 0.1, y: 0.2, z: 0.3 } });
    const fog = scene.fog as FogExp2 | null;
    expect(fog).toBeInstanceOf(FogExp2);
    expect(fog?.color).toEqual(new Color().setRGB(0.1, 0.2, 0.3));
    expect(post.active).toBe(false);
    post.set({ reset: false, fogDensity: 0.3 });
    expect(scene.fog).toBe(fog);
    expect(fog?.density).toBe(0.3);
    post.set({ reset: true });
    expect(scene.fog).toBeNull();
    post.set({ reset: false, fogDensity: 0.5 });
    scene.fog = own;
    post.set({ reset: false, fogDensity: 0 });
    expect(scene.fog).toBe(own);
    post.dispose();
    expect(scene.fog).toBe(own);
  });

  it('clears its own fog on disposal and remains bypassed afterwards', () => {
    const scene = new Scene();
    const renderer = {} as WebGPURenderer;
    const post = createPostStack(renderer, scene);
    post.set({ reset: false, fogDensity: 1 });
    post.dispose();
    post.dispose();
    expect(scene.fog).toBeNull();
    post.set({ reset: false, bloom: 1 });
    expect(post.target(renderer)).toBeNull();
  });
});
