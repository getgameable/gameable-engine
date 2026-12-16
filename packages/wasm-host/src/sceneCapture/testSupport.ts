import type { Engine } from '@gameable/core';
import {
  Color,
  Mesh,
  MeshStandardMaterial,
  NoToneMapping,
  Object3D,
  PerspectiveCamera,
  RenderTarget,
  Scene,
  Vector2,
  Vector4,
  WebGPUCoordinateSystem,
  type Camera,
  type Material,
  type BufferGeometry,
} from 'three/webgpu';
import { vi } from 'vitest';

/** Fake synchronous renderer exercising real Three scene, camera and material objects. */
export function captureHarness() {
  const scene = new Scene();
  const owner = new Object3D();
  const screen = new Mesh<BufferGeometry, Material | Material[]>(
    undefined,
    new MeshStandardMaterial(),
  );
  const subject = new Mesh(undefined, new MeshStandardMaterial());
  const hidden = new Mesh();
  scene.add(owner, screen, subject, hidden);
  hidden.visible = false;
  const objects = new Map<number, Object3D>([
    [1, owner],
    [2, screen],
    [3, subject],
    [4, hidden],
  ]);
  const state = {
    face: 0,
    mip: 0,
    target: new RenderTarget(4, 4) as RenderTarget | null,
    viewport: new Vector4(1, 2, 3, 4),
    scissor: new Vector4(5, 6, 7, 8),
    scissorTest: true,
    color: new Color(0x123456),
    alpha: 0.5,
  };
  const render = vi.fn<(scene: Scene, camera: Camera) => void>();
  const renderer = {
    xr: { enabled: false },
    autoClear: false,
    opaque: false,
    transparent: false,
    coordinateSystem: WebGPUCoordinateSystem,
    toneMapping: NoToneMapping,
    getMRT: () => null,
    setMRT: vi.fn<(value: unknown) => void>(),
    getRenderTarget: () => state.target,
    getActiveCubeFace: () => state.face,
    getActiveMipmapLevel: () => state.mip,
    setRenderTarget: (target: RenderTarget | null, face = 0, mip = 0) => {
      state.target = target;
      state.face = face;
      state.mip = mip;
    },
    getViewport: (out: Vector4) => out.copy(state.viewport),
    setViewport: (x: Vector4 | number, y?: number, width?: number, height?: number) => {
      if (typeof x === 'number') state.viewport.set(x, y ?? 0, width ?? 0, height ?? 0);
      else state.viewport.copy(x);
    },
    getScissor: (out: Vector4) => out.copy(state.scissor),
    setScissor: (x: Vector4 | number, y?: number, width?: number, height?: number) => {
      if (typeof x === 'number') state.scissor.set(x, y ?? 0, width ?? 0, height ?? 0);
      else state.scissor.copy(x);
    },
    getScissorTest: () => state.scissorTest,
    setScissorTest: (value: boolean) => {
      state.scissorTest = value;
    },
    getClearColor: (out: Color) => out.copy(state.color),
    getClearAlpha: () => state.alpha,
    setClearColor: (value: Color | number, alpha: number) => {
      state.color.set(value);
      state.alpha = alpha;
    },
    getSize: (out: Vector2) => out.set(800, 600),
    getDrawingBufferSize: (out: Vector2) => out.set(1600, 1200),
    clear: vi.fn<(color: boolean, depth: boolean, stencil: boolean) => void>(),
    render,
  };
  const engine = {
    scene,
    camera: new PerspectiveCamera(),
    renderer,
    splatLayer: null,
  } as unknown as Engine;
  return {
    engine,
    renderer,
    scene,
    owner,
    screen,
    subject,
    hidden,
    objects,
    state,
    render,
    resolve: (entity: number) => objects.get(entity),
  };
}
