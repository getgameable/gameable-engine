import { expect, it, vi } from 'vitest';
import { Camera, Color, Vector4 } from 'three/webgpu';
import type { WebGPURenderer } from 'three/webgpu';
import { createConstrainedViewport } from '../camera/constrainedViewport';

it.each([false, true])(
  'constrains the final viewport and restores renderer state when drawing throws=%s',
  (throws) => {
    const viewport = new Vector4(0, 0, 800, 400),
      scissor = new Vector4(1, 2, 3, 4);
    const color = new Color(0x123456);
    let scissorTest = false,
      clearAlpha = 0.5;
    const renderer = {
      getViewport: (out: Vector4) => out.copy(viewport),
      getScissor: (out: Vector4) => out.copy(scissor),
      getClearColor: (out: Color) => out.copy(color),
      getClearAlpha: () => clearAlpha,
      getScissorTest: () => scissorTest,
      setScissorTest: (next: boolean) => {
        scissorTest = next;
      },
      setClearColor: (next: Color | number, alpha: number) => {
        color.set(next);
        clearAlpha = alpha;
      },
      clear: vi.fn<() => void>(),
      setViewport: (x: number | Vector4, y?: number, w?: number, h?: number) => {
        if (x instanceof Vector4) viewport.copy(x);
        else viewport.set(x, y ?? 0, w ?? 0, h ?? 0);
      },
      setScissor: (x: number | Vector4, y?: number, w?: number, h?: number) => {
        if (x instanceof Vector4) scissor.copy(x);
        else scissor.set(x, y ?? 0, w ?? 0, h ?? 0);
      },
    };
    const renderScene = vi.fn<() => void>(() => {
      expect(viewport.toArray()).toEqual([200, 0, 400, 400]);
      expect(scissor.toArray()).toEqual([200, 0, 400, 400]);
      expect(scissorTest).toBe(true);
      if (throws) throw new Error('draw failed');
    });
    const camera = new Camera();
    camera.userData['constrainedAspectRatio'] = 1;
    const canvas = { clientWidth: 800, clientHeight: 400 } as HTMLCanvasElement;
    const drawViewport = createConstrainedViewport(
      renderer as unknown as WebGPURenderer,
      canvas,
      camera,
    );
    const draw = () => {
      drawViewport(renderScene);
    };
    if (throws) expect(draw).toThrow('draw failed');
    else draw();
    expect(renderScene).toHaveBeenCalledOnce();
    expect(renderer.clear).toHaveBeenCalledOnce();
    expect(viewport.toArray()).toEqual([0, 0, 800, 400]);
    expect(scissor.toArray()).toEqual([1, 2, 3, 4]);
    expect(scissorTest).toBe(false);
    expect(color.getHex()).toBe(0x123456);
    expect(clearAlpha).toBe(0.5);
  },
);
