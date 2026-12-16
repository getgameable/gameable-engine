import type { WebGPURenderer } from 'three/webgpu';

import { installDiagnostics } from './store.js';

/**
 * Observe canvas loss and three's public device-loss callback.
 *
 * @param canvas The engine's drawing canvas.
 * @param renderer The initialized renderer.
 * @returns A function that removes observers and restores the callback.
 */
export function observeGraphics(canvas: HTMLCanvasElement, renderer: WebGPURenderer): () => void {
  const store = installDiagnostics();
  let active = true;
  const lost = () => {
    if (active)
      store.report({
        code: 'GAMEABLE_GRAPHICS_LOST',
        severity: 'fatal',
        phase: 'graphics',
        source: '@gameable/core',
        message: 'The graphics device was lost; reload to continue.',
      });
  };
  const restored = () => {
    if (active)
      store.report({
        code: 'GAMEABLE_GRAPHICS_RESTORED',
        severity: 'info',
        phase: 'graphics',
        source: '@gameable/core',
        message: 'The graphics context was restored.',
      });
  };
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);
  // WebGPUBackend forwards device.lost to this public callback (except intentional destroy).
  // Preserve three's console output and avoid reaching into private renderer backend state.
  const original = renderer.onDeviceLost;
  const onDeviceLost: typeof original = (info) => {
    if (info.api === 'WebGPU') lost();
    original.call(renderer, info);
  };
  renderer.onDeviceLost = onDeviceLost;
  return () => {
    if (!active) return;
    active = false;
    canvas.removeEventListener('webglcontextlost', lost);
    canvas.removeEventListener('webglcontextrestored', restored);
    if (renderer.onDeviceLost === onDeviceLost) renderer.onDeviceLost = original;
  };
}
