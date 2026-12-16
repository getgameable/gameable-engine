import { vi } from 'vitest';
import { Group, PerspectiveCamera, Scene } from 'three/webgpu';
import type { Engine } from '@gameable/core';

/**
 * Lightweight host exercising real three geometry without a GPU.
 *
 * @returns Fixture host and deterministic frame driver.
 * @example
 * console.log(typeof visualHost);
 */
export function visualHost() {
  const listeners = new Set<(frame: { dtReal: number }) => void>();
  const scene = new Scene();
  const graph = new Map<number, Group>();
  const camera = new PerspectiveCamera(60, 1, 0.1, 1000);
  camera.position.set(0, 7, 11);
  camera.lookAt(0, 2, -12);
  camera.updateMatrixWorld();
  const engine = {
    scene,
    graph,
    camera,
    renderer: { shadowMap: { enabled: false } },
    modules: new Map(),
    events: {
      on: (_: string, fn: (frame: { dtReal: number }) => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    },
  } as unknown as Engine;
  return {
    engine,
    scene,
    graph,
    listeners,
    frame: () => {
      scene.updateMatrixWorld();
      for (const fn of listeners) fn({ dtReal: 1 / 60 });
    },
  };
}
/**
 * Canvas fixture independent of native canvas bindings.
 *
 * @example
 * mockCanvas();
 */
export function mockCanvas() {
  const gradient = { addColorStop: vi.fn() };
  // Select the 2D overload: the WebGPU types also add a GPUCanvasContext overload.
  const canvas: { getContext(contextId: '2d'): CanvasRenderingContext2D | null } =
    HTMLCanvasElement.prototype;
  vi.spyOn(canvas, 'getContext').mockReturnValue({
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    fillRect() {},
    strokeRect() {},
    fillText() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
  } as unknown as CanvasRenderingContext2D);
}
