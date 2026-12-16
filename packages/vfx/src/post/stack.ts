import type { FramePost } from '@gameable/core';
import BloomNode from 'three/addons/tsl/display/BloomNode.js';
import {
  acesFilmicToneMapping,
  agxToneMapping,
  dot,
  float,
  mix,
  neutralToneMapping,
  renderOutput,
  screenUV,
  texture,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import {
  Color,
  FogExp2,
  HalfFloatType,
  NoToneMapping,
  RenderPipeline,
  RenderTarget,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from 'three/webgpu';
import type { Node, Scene, WebGPURenderer } from 'three/webgpu';

import { needsPass, resolvePost } from './settings.js';
import { NEUTRAL_POST } from './types.js';
import type { PostCommand, PostSettings } from './types.js';

/**
 * A caller-owned post pass; detach it from the engine before disposal.
 *
 * @example
 * ```ts
 * import { createEngine } from 'gameable/core';
 * import { createPostStack, type PostStack } from 'gameable/vfx';
 * const engine = await createEngine({ canvas: document.createElement('canvas') });
 * const post: PostStack = createPostStack(engine.renderer, engine.scene);
 * engine.setPost(post);
 * post.set({ reset: false, exposure: 1.2 });
 * ```
 */
export interface PostStack extends FramePost {
  /** Apply a partial look, resetting to neutral first when requested. */
  set(cmd: PostCommand): void;
  /** The immutable resolved look. */
  readonly settings: Readonly<PostSettings>;
  /** Whether a frame target and presentation pass are needed. */
  readonly active: boolean;
  /** Release owned targets, materials and fog. */
  dispose(): void;
}

/**
 * Grade the finished linear frame and apply the canvas sRGB output transform once.
 * Uses RenderPipeline to supply BloomNode's render context and suppress the renderer's
 * automatic tone mapping/output conversion. Bloom has its own internal blur passes;
 * the final bloom addition, grade and output transform share one full-screen pass.
 * Contrast pivots around 0.18 in linear light after tone mapping, matching gradePixel.
 * No target or pipeline is created until a non-neutral look is requested.
 *
 * @param renderer - Engine renderer used to present the frame.
 * @param scene - Scene receiving the optional exponential fog.
 * @returns A caller-owned post stack; detach it before disposal.
 *
 * @example
 * ```ts
 * import { createEngine } from 'gameable/core';
 * import { createPostStack } from 'gameable/vfx';
 * const engine = await createEngine({ canvas: document.createElement('canvas') });
 * const post = createPostStack(engine.renderer, engine.scene);
 * engine.setPost(post);
 * post.set({ reset: false, bloom: 0.5, toneMapping: 'aces' });
 * // Later: engine.setPost(null); post.dispose();
 * ```
 */
export function createPostStack(renderer: WebGPURenderer, scene: Scene): PostStack {
  let settings: Readonly<PostSettings> = NEUTRAL_POST;
  let active = false;
  let disposed = false;
  let frame: RenderTarget | null = null;
  let pipeline: RenderPipeline | null = null;
  let bloom: BloomNode | null = null;
  let graphMode: PostSettings['toneMapping'] = 'none';
  let graphBloom = false;
  const size = new Vector2();
  const fog = new FogExp2(new Color(), 0);
  const exposure = uniform(1);
  const contrast = uniform(1);
  const saturation = uniform(1);
  const tint = uniform(new Vector3(1, 1, 1));
  const vignette = uniform(0);
  const strength = uniform(0);
  const threshold = uniform(1);
  const radius = uniform(0.4);

  /** Rebuild only on first use, tone mode changes or bloom on/off changes. */
  const rebuild = (): void => {
    if (frame === null) frame = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: true });
    if (pipeline === null) {
      pipeline = new RenderPipeline(renderer);
      pipeline.outputColorTransform = false;
    }
    bloom?.dispose();
    bloom = null;
    const input = texture(frame.texture, screenUV);
    let rgb: Node<'vec3'> = input.rgb;
    if (settings.bloom > 0) {
      bloom = new BloomNode(input, strength, radius, threshold);
      rgb = rgb.add(bloom.rgb);
    }
    rgb = rgb.mul(exposure);
    // r186 types erase the vector type of the tone functions, which return vec3.
    if (settings.toneMapping === 'aces') rgb = acesFilmicToneMapping(rgb, float(1)) as Node<'vec3'>;
    else if (settings.toneMapping === 'agx') rgb = agxToneMapping(rgb, float(1)) as Node<'vec3'>;
    else if (settings.toneMapping === 'neutral')
      rgb = neutralToneMapping(rgb, float(1)) as Node<'vec3'>;
    // Linear-light contrast around 0.18, identical to gradePixel.
    rgb = rgb.add(rgb.sub(0.18).mul(contrast.sub(1)));
    const luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    rgb = mix(vec3(luma), rgb, saturation).mul(tint);
    const distance = dot(screenUV.sub(0.5), screenUV.sub(0.5)).mul(2).clamp(0, 1);
    rgb = rgb.mul(float(1).sub(vignette.mul(distance)));
    pipeline.outputNode = renderOutput(vec4(rgb, input.a), NoToneMapping, SRGBColorSpace);
    pipeline.needsUpdate = true;
    graphMode = settings.toneMapping;
    graphBloom = settings.bloom > 0;
  };

  return {
    get settings() {
      return settings;
    },
    get active() {
      return active;
    },
    set(cmd) {
      if (disposed) return;
      settings = resolvePost(settings, cmd);
      active = needsPass(settings);
      exposure.value = settings.exposure;
      contrast.value = settings.contrast;
      saturation.value = settings.saturation;
      tint.value.set(...settings.tint);
      vignette.value = settings.vignette;
      strength.value = settings.bloom;
      threshold.value = settings.bloomThreshold;
      radius.value = settings.bloomRadius;
      if (settings.fogDensity > 0) {
        fog.color.setRGB(...settings.fogColor);
        fog.density = settings.fogDensity;
        scene.fog = fog;
      } else if (scene.fog === fog) scene.fog = null;
      if (
        (active && pipeline === null) ||
        (pipeline !== null &&
          (graphMode !== settings.toneMapping || graphBloom !== settings.bloom > 0))
      )
        rebuild();
    },
    target(frameRenderer) {
      if (!active || disposed || frame === null) return null;
      frameRenderer.getDrawingBufferSize(size);
      const width = Math.max(1, size.x),
        height = Math.max(1, size.y);
      if (frame.width !== width || frame.height !== height) frame.setSize(width, height);
      return frame;
    },
    present(frameRenderer) {
      if (!active || disposed || pipeline === null) return;
      frameRenderer.setRenderTarget(null);
      pipeline.render();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      active = false;
      if (scene.fog === fog) scene.fog = null;
      bloom?.dispose();
      pipeline?.dispose();
      frame?.dispose();
    },
  };
}
