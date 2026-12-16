import { Color, Vector4 } from 'three/webgpu';
import type { Camera, WebGPURenderer } from 'three/webgpu';

/** Preserve the renderer viewport while drawing an aspect-constrained camera. Internal. */
export function createConstrainedViewport(
  renderer: WebGPURenderer,
  canvas: HTMLCanvasElement,
  camera: Camera,
): (draw: () => void, enabled?: boolean) => void {
  const viewport = new Vector4(),
    scissor = new Vector4(),
    clear = new Color();
  return (draw, enabled = true): void => {
    const aspect: unknown = camera.userData['constrainedAspectRatio'];
    if (!enabled || typeof aspect !== 'number' || !Number.isFinite(aspect) || !(aspect > 0)) {
      draw();
      return;
    }
    renderer.getViewport(viewport);
    renderer.getScissor(scissor);
    renderer.getClearColor(clear);
    const alpha = renderer.getClearAlpha(),
      scissorTest = renderer.getScissorTest();
    const width = canvas.clientWidth || 1,
      height = canvas.clientHeight || 1;
    const w = Math.min(width, height * aspect),
      h = Math.min(height, width / aspect);
    renderer.setScissorTest(false);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.setClearColor(clear, alpha);
    renderer.setViewport((width - w) / 2, (height - h) / 2, w, h);
    renderer.setScissor((width - w) / 2, (height - h) / 2, w, h);
    renderer.setScissorTest(true);
    try {
      draw();
    } finally {
      renderer.setViewport(viewport);
      renderer.setScissor(scissor);
      renderer.setScissorTest(scissorTest);
    }
  };
}
