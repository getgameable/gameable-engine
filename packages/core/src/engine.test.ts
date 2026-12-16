import { PerspectiveCamera, RenderTarget, Scene, type WebGPURenderer } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_PIXEL_RATIO_CAP, isWebGPUBackend, resolveEngineConfig } from './engine.js';
import { Engine as EngineHost } from './engine/Engine.js';
import { createConstrainedViewport } from './camera/constrainedViewport.js';
import { createQuality } from './quality.js';
import { DEFAULT_MAX_SUBSTEPS } from './loop.js';

/**
 * A renderer stub carrying nothing but a backend.
 *
 * @param backend The `renderer.backend` value to expose.
 * @returns Something `isWebGPUBackend` will accept.
 */
function withBackend(backend: unknown): WebGPURenderer {
  return { backend } as WebGPURenderer;
}

describe('resolveEngineConfig', () => {
  it('applies the documented defaults', () => {
    expect(resolveEngineConfig()).toEqual({
      quality: 'auto',
      fixedHz: 60,
      fixedDt: 1 / 60,
      maxSubsteps: DEFAULT_MAX_SUBSTEPS,
      backend: 'auto',
      antialias: true,
      pixelRatioCap: DEFAULT_PIXEL_RATIO_CAP,
      splatBlend: 'characters',
      debug: false,
      headless: false,
    });
  });

  it('is off the headset clock unless asked (xr: true): the field is absent, as before the headset work', () => {
    expect(resolveEngineConfig({ xr: true }).xr).toBe(true);
    expect(resolveEngineConfig({}).xr).toBeUndefined();
    expect(resolveEngineConfig({ xr: false }).xr).toBeUndefined();
  });

  it("carries the splat blend through; the characters' layer by default, the line's linear blend on request", () => {
    expect(resolveEngineConfig({ renderer: { splatBlend: 'studio' } }).splatBlend).toBe('studio');
    expect(resolveEngineConfig({ renderer: { splatBlend: 'linear' } }).splatBlend).toBe('linear');
    expect(resolveEngineConfig({ renderer: { splatBlend: 'pass' } }).splatBlend).toBe('pass');
    expect(resolveEngineConfig({ renderer: { backend: 'webgpu' } }).splatBlend).toBe('characters');
  });

  it('derives fixedDt from fixedHz', () => {
    expect(resolveEngineConfig({ fixedHz: 120 }).fixedDt).toBeCloseTo(1 / 120, 12);
    expect(resolveEngineConfig({ fixedHz: 30 }).fixedDt).toBeCloseTo(1 / 30, 12);
  });

  it('rejects a non-positive fixedHz', () => {
    expect(() => resolveEngineConfig({ fixedHz: 0 })).toThrow(RangeError);
    expect(() => resolveEngineConfig({ fixedHz: -60 })).toThrow(/fixedHz/);
  });

  it('carries the renderer options through', () => {
    const config = resolveEngineConfig({
      renderer: { backend: 'webgl', antialias: false, pixelRatioCap: 1 },
      debug: true,
      maxSubsteps: 3,
    });

    expect(config.backend).toBe('webgl');
    expect(config.antialias).toBe(false);
    expect(config.pixelRatioCap).toBe(1);
    expect(config.debug).toBe(true);
    expect(config.maxSubsteps).toBe(3);
  });

  it('keeps antialias on when only the backend is given', () => {
    expect(resolveEngineConfig({ renderer: { backend: 'webgpu' } }).antialias).toBe(true);
  });

  it("draws a headset's eyes in two passes unless asked for one (multiview): the field is absent otherwise", () => {
    expect(resolveEngineConfig().multiview).toBeUndefined();
    expect(resolveEngineConfig({ renderer: { multiview: true } }).multiview).toBe(true);
  });
});

describe('isWebGPUBackend', () => {
  it('is true for a WebGPU backend', () => {
    expect(isWebGPUBackend(withBackend({ isWebGPUBackend: true }))).toBe(true);
  });

  it('is false for the WebGL fallback', () => {
    expect(isWebGPUBackend(withBackend({ isWebGLBackend: true }))).toBe(false);
  });

  it('trusts an explicit false over the absence of isWebGLBackend', () => {
    expect(isWebGPUBackend(withBackend({ isWebGPUBackend: false }))).toBe(false);
  });

  it('falls back to "not the WebGL backend" for an unknown backend', () => {
    expect(isWebGPUBackend(withBackend({}))).toBe(true);
  });

  it('is false when there is no backend at all', () => {
    expect(isWebGPUBackend(withBackend(undefined))).toBe(false);
  });
});

describe('Engine frame post routing', () => {
  /**
   * Exercise the real render method with renderer/layer stubs and no browser boot.
   *
   * @param layer The splat layer stub, or null for direct scene rendering.
   * @param xr Whether the engine is configured for XR.
   * @param isPresenting Whether an XR session is active.
   * @returns The engine, renderer stub and one-frame draw helper.
   */
  function frameEngine(
    layer: { render: ReturnType<typeof vi.fn>; renderPlain?: ReturnType<typeof vi.fn> } | null,
    xr = false,
    isPresenting = false,
  ) {
    const renderer = {
      render: vi.fn(),
      setRenderTarget: vi.fn(),
      xr: { isPresenting },
    } as unknown as WebGPURenderer;
    const engine = Object.assign(Object.create(EngineHost.prototype) as EngineHost, {
      ctx: { config: resolveEngineConfig({ xr }) },
      renderer,
      scene: new Scene(),
      camera: new PerspectiveCamera(),
      splatLayer: layer,
    });
    // Object.create skips constructor callbacks; wire them to the real render path.
    Object.assign(engine, {
      renderScene: (EngineHost.prototype as unknown as { renderScene(): void }).renderScene.bind(
        engine,
      ),
      drawCameraView: createConstrainedViewport(
        renderer,
        { clientWidth: 800, clientHeight: 600 } as HTMLCanvasElement,
        engine.camera,
      ),
    });
    const draw = () => {
      (engine as unknown as { render(): void }).render();
    };
    return { engine, renderer, draw };
  }

  it('passes the post target to the splat layer, then presents exactly once', () => {
    const layer = { render: vi.fn() };
    const { engine, renderer, draw } = frameEngine(layer);
    const target = new RenderTarget();
    const post = { target: vi.fn(() => target), present: vi.fn() };
    engine.setPost(post);
    draw();
    expect(post.target).toHaveBeenCalledWith(renderer);
    expect(layer.render).toHaveBeenCalledWith(engine.scene, engine.camera, target);
    expect(post.present).toHaveBeenCalledExactlyOnceWith(renderer);
    expect(layer.render.mock.invocationCallOrder[0]).toBeLessThan(
      post.present.mock.invocationCallOrder[0],
    );
    expect(renderer.render).not.toHaveBeenCalled();
    target.dispose();
  });

  it.each([false, true])('scopes render state through post and XR completion (XR: %s)', (xr) => {
    const { engine, draw } = frameEngine(null, xr, xr);
    const calls: string[] = [];
    engine.setPost({
      target: () => null,
      present() {},
    });
    const detach = engine.addRenderState({
      begin() {
        calls.push('begin');
      },
      end() {
        calls.push('end');
      },
    });
    draw();
    expect(calls).toEqual(['begin', 'end']);
    detach();
    draw();
    expect(calls).toEqual(['begin', 'end']);
  });

  it('restores render state when the post pass throws', () => {
    const { engine, draw } = frameEngine(null);
    const target = new RenderTarget();
    let active = false;
    engine.addRenderState({
      begin() {
        active = true;
      },
      end() {
        active = false;
      },
    });
    engine.setPost({
      target: () => target,
      present() {
        expect(active).toBe(true);
        throw new Error('post');
      },
    });
    expect(draw).toThrow('post');
    expect(active).toBe(false);
    target.dispose();
  });

  it('does not present when the post returns null, or after detaching', () => {
    const layer = { render: vi.fn() };
    const { engine, draw } = frameEngine(layer);
    const post = { target: vi.fn(() => null), present: vi.fn() };
    engine.setPost(post);
    draw();
    expect(layer.render).toHaveBeenCalledWith(engine.scene, engine.camera, null);
    expect(post.present).not.toHaveBeenCalled();
    engine.setPost(null);
    draw();
    expect(post.target).toHaveBeenCalledTimes(1);
  });

  it('routes the scene through the target without a splat layer and restores the screen', () => {
    const { engine, renderer, draw } = frameEngine(null);
    const target = new RenderTarget();
    const present = vi.fn();
    engine.setPost({ target: () => target, present });
    draw();
    expect(renderer.setRenderTarget).toHaveBeenNthCalledWith(1, target);
    expect(renderer.render).toHaveBeenCalledWith(engine.scene, engine.camera);
    expect(renderer.setRenderTarget).toHaveBeenNthCalledWith(2, null);
    expect(present).toHaveBeenCalledExactlyOnceWith(renderer);
    engine.setPost(null);
    draw();
    expect(renderer.setRenderTarget).toHaveBeenCalledTimes(2);
    target.dispose();
  });

  it('still routes through the post pass before an XR session starts', () => {
    const layer = { render: vi.fn(), renderPlain: vi.fn() };
    const { engine, renderer, draw } = frameEngine(layer, true);
    const target = new RenderTarget();
    const post = { target: vi.fn(() => target), present: vi.fn() };
    engine.setPost(post);
    draw();
    expect(post.target).toHaveBeenCalledExactlyOnceWith(renderer);
    expect(layer.render).toHaveBeenCalledExactlyOnceWith(engine.scene, engine.camera, target);
    expect(post.present).toHaveBeenCalledExactlyOnceWith(renderer);
    expect(layer.renderPlain).not.toHaveBeenCalled();
    target.dispose();
  });

  it.each([true, false])(
    'bypasses post processing during an XR session (splat layer: %s)',
    (withLayer) => {
      const layer = { render: vi.fn(), renderPlain: vi.fn() };
      const { engine, renderer, draw } = frameEngine(withLayer ? layer : null, true, true);
      const post = { target: vi.fn(() => null), present: vi.fn() };
      engine.setPost(post);
      draw();
      expect(post.target).not.toHaveBeenCalled();
      expect(post.present).not.toHaveBeenCalled();
      expect(layer.render).not.toHaveBeenCalled();
      expect(renderer.setRenderTarget).not.toHaveBeenCalled();
      if (withLayer) {
        expect(layer.renderPlain).toHaveBeenCalledExactlyOnceWith(engine.scene, engine.camera);
        expect(renderer.render).not.toHaveBeenCalled();
      } else {
        expect(renderer.render).toHaveBeenCalledExactlyOnceWith(engine.scene, engine.camera);
        expect(layer.renderPlain).not.toHaveBeenCalled();
      }
    },
  );
});

it('applies the quality pixel-ratio cap through resize without changing simulation rates', () => {
  vi.stubGlobal('devicePixelRatio', 3);
  try {
    const quality = createQuality('low');
    const renderer = { setPixelRatio: vi.fn(), setSize: vi.fn() };
    const config = resolveEngineConfig({ fixedHz: 120 });
    const engine = Object.assign(Object.create(EngineHost.prototype) as EngineHost, {
      quality,
      ctx: { config },
      renderer,
      camera: new PerspectiveCamera(),
      events: { emit: vi.fn() },
    });
    engine.resize(800, 600);
    expect(renderer.setPixelRatio).toHaveBeenLastCalledWith(1);
    quality.set('medium');
    engine.resize(800, 600);
    expect(renderer.setPixelRatio).toHaveBeenLastCalledWith(1.5);
    expect(config.fixedHz).toBe(120);
    expect(config.fixedDt).toBe(1 / 120);
  } finally {
    vi.unstubAllGlobals();
  }
});
