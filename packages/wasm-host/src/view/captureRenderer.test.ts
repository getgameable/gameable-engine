import type { Engine } from '@gameable/core';
import {
  BoxGeometry, Color, Mesh, MeshStandardMaterial, PerspectiveCamera, RenderTarget,
  Scene, Vector4, type Camera,
} from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { capture } from './capture';

function harness(): {
  engine: Engine;
  subject: Mesh;
  other: Mesh;
  state: { target: RenderTarget | null; viewport: Vector4; scissor: Vector4; scissorTest: boolean; color: Color; alpha: number };
  render: ReturnType<typeof vi.fn>;
} {
  const scene = new Scene();
  const subject = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
  const other = new Mesh(new BoxGeometry());
  scene.add(subject, other);
  const state = { target: new RenderTarget(4, 4) as RenderTarget | null,
    viewport: new Vector4(1, 2, 3, 4), scissor: new Vector4(5, 6, 7, 8),
    scissorTest: true, color: new Color(0x123456), alpha: 0.5 };
  const render = vi.fn<(scene: Scene, camera: Camera) => void>();
  const renderer = {
    autoClear: false,
    opaque: true,
    transparent: true,
    getMRT: () => null,
    setMRT: () => {},
    getRenderTarget: () => state.target,
    setRenderTarget: (target: RenderTarget | null) => { state.target = target; },
    getViewport: (out: Vector4) => out.copy(state.viewport),
    setViewport: (x: Vector4 | number, y?: number, width?: number, height?: number) => {
      if (typeof x === 'number') state.viewport.set(x, y ?? 0, width ?? 0, height ?? 0);
      else state.viewport.copy(x);
    },
    getScissor: (out: Vector4) => out.copy(state.scissor),
    setScissor: (value: Vector4) => { state.scissor.copy(value); },
    getScissorTest: () => state.scissorTest,
    setScissorTest: (value: boolean) => { state.scissorTest = value; },
    getClearColor: (out: Color) => out.copy(state.color),
    getClearAlpha: () => state.alpha,
    setClearColor: (value: Color | number, alpha: number) => { state.color.set(value); state.alpha = alpha; },
    render,
    readRenderTargetPixelsAsync: (_target: RenderTarget, _x: number, _y: number, width: number, height: number) =>
      Promise.resolve(new Uint8Array(width * height * 4).fill(255)),
  };
  const engine = { scene, camera: new PerspectiveCamera(), renderer, splatLayer: null } as unknown as Engine;
  return { engine, subject, other, state, render };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('capture renderer state', () => {
  it('uses its own camera, counts coverage and restores before readback completes', async () => {
    vi.stubGlobal('OffscreenCanvas', undefined);
    vi.stubGlobal('document', { createElement: () => ({
      width: 0, height: 0,
      getContext: () => ({ createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }), putImageData: () => {} }),
      toDataURL: () => 'data:image/jpeg;base64,test',
    }) });
    const { engine, subject, other, state, render } = harness();
    const previous = state.target;
    const material = subject.material;
    const cameraPosition = engine.camera.position.clone();
    const pending = capture(engine, () => ({ root: subject, placeholder: false, asset: 0 }), {
      target: 1, showOnly: [1], viewMode: 'unlit', width: 64, height: 32,
    });
    expect(other.visible).toBe(true);
    expect(subject.material).toBe(material);
    expect(state.target).toBe(previous);
    expect(state.viewport.toArray()).toEqual([1, 2, 3, 4]);
    expect(state.scissor.toArray()).toEqual([5, 6, 7, 8]);
    expect(state.scissorTest).toBe(true);
    expect(state.color.getHex()).toBe(0x123456);
    expect(state.alpha).toBe(0.5);
    expect(engine.renderer.autoClear).toBe(false);
    expect(render.mock.calls[0]?.[1]).not.toBe(engine.camera);
    expect(engine.camera.position).toEqual(cameraPosition);
    const result = await pending;
    expect(result.dataUrl).toBe('data:image/jpeg;base64,test');
    expect(result.target).toEqual({ onScreen: true, pixels: 2048, coverage: 1 });
  });

  it('restores shared state when the renderer throws', async () => {
    const { engine, subject, other, state, render } = harness();
    const previous = state.target;
    const background = engine.scene.background;
    const material = subject.material;
    render.mockImplementation(() => { throw new Error('render failed'); });
    await expect(capture(engine, () => ({ root: subject, placeholder: false, asset: 0 }), {
      target: 1, showOnly: [1], viewMode: 'unlit', background: '#ffffff',
    })).rejects.toThrow('render failed');
    expect(other.visible).toBe(true);
    expect(subject.material).toBe(material);
    expect(engine.scene.background).toBe(background);
    expect(state.target).toBe(previous);
    expect(state.viewport.toArray()).toEqual([1, 2, 3, 4]);
  });
});
