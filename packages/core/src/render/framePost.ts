import type { RenderTarget, WebGPURenderer } from 'three/webgpu';

/**
 * A processor of the finished, composited frame. The engine borrows it; the owner disposes it.
 *
 * @example
 * ```ts
 * import type { FramePost } from 'gameable/core';
 * const bypass: FramePost = { target: () => null, present: () => {} };
 * engine.setPost(bypass);
 * ```
 */
export interface FramePost {
  /** Return a linear half-float target sized to the drawing buffer, or null to bypass processing. */
  target(renderer: WebGPURenderer): RenderTarget | null;
  /** Present the target returned for this frame to the screen. Called only when target was non-null. */
  present(renderer: WebGPURenderer): void;
}
