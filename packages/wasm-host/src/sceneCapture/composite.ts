import type { SceneCaptureConfig, SceneCapturePostProcess } from '@gameable/sdk';
import {
  AdditiveBlending,
  FloatType,
  LinearSRGBColorSpace,
  MeshBasicNodeMaterial,
  NoBlending,
  NormalBlending,
  QuadMesh,
  RenderTarget,
  Vector3,
  type WebGPURenderer,
} from 'three/webgpu';
import { dot, float, mix, texture, uniform, uv, vec3, vec4 } from 'three/tsl';

/** Reusable numeric grading state; applying a partial look leaves unspecified inherited values alone. */
export class CaptureLook {
  exposure = 1;
  contrast = 1;
  saturation = 1;
  vignette = 0;
  readonly tint = new Vector3(1, 1, 1);
  resolve(config: SceneCaptureConfig, main: SceneCapturePostProcess): void {
    this.exposure = 1;
    this.contrast = 1;
    this.saturation = 1;
    this.vignette = 0;
    this.tint.set(1, 1, 1);
    if (config.inheritPostProcess) this.apply(main, 1);
    this.apply(config.postProcessSettings, config.postProcessBlendWeight);
    for (let i = 0; i < config.blendables.length; i++) {
      const blend = config.blendables[i];
      this.apply(blend.settings, blend.weight);
    }
  }
  private apply(settings: SceneCapturePostProcess, weight: number): void {
    if (settings.exposure !== undefined)
      this.exposure += (settings.exposure - this.exposure) * weight;
    if (settings.contrast !== undefined)
      this.contrast += (settings.contrast - this.contrast) * weight;
    if (settings.saturation !== undefined)
      this.saturation += (settings.saturation - this.saturation) * weight;
    if (settings.vignette !== undefined)
      this.vignette += (settings.vignette - this.vignette) * weight;
    if (settings.tint) {
      this.tint.x += (settings.tint.x - this.tint.x) * weight;
      this.tint.y += (settings.tint.y - this.tint.y) * weight;
      this.tint.z += (settings.tint.z - this.tint.z) * weight;
    }
  }
  get active(): boolean {
    return (
      this.exposure !== 1 ||
      this.contrast !== 1 ||
      this.saturation !== 1 ||
      this.vignette !== 0 ||
      this.tint.x !== 1 ||
      this.tint.y !== 1 ||
      this.tint.z !== 1
    );
  }
}

/** One optional finishing draw for grading, overlay and target accumulation; no additional scene capture. */
export class CaptureComposite {
  readonly look = new CaptureLook();
  private readonly exposure = uniform(1);
  private readonly contrast = uniform(1);
  private readonly saturation = uniform(1);
  private readonly vignette = uniform(0);
  private readonly tint = uniform(new Vector3(1, 1, 1));
  private readonly overlay = uniform(new Vector3());
  private readonly overlayAlpha = uniform(0);
  private scratch: RenderTarget | undefined;
  private material: MeshBasicNodeMaterial | undefined;
  private quad: QuadMesh | undefined;
  active = false;
  /** Select a linear intermediate only when the output needs a finishing draw. */
  source(
    output: RenderTarget,
    config: SceneCaptureConfig,
    main: SceneCapturePostProcess,
    force = false,
  ): RenderTarget {
    const grading = config.source === 'finalColor' && !config.unlit;
    this.look.resolve(config, main);
    this.active =
      force ||
      config.compositeMode !== 'overwrite' ||
      config.overlayColor.a > 0 ||
      (grading && this.look.active);
    if (!this.active) return output;
    if (!this.scratch) {
      this.scratch = new RenderTarget(output.width, output.height, { type: FloatType });
      this.scratch.texture.colorSpace = LinearSRGBColorSpace;
      this.material = new MeshBasicNodeMaterial({ depthTest: false, depthWrite: false });
      const input = texture(this.scratch.texture);
      let rgb = input.rgb.mul(this.exposure);
      rgb = rgb.add(rgb.sub(0.18).mul(this.contrast.sub(1)));
      rgb = mix(vec3(dot(rgb, vec3(0.2126, 0.7152, 0.0722))), rgb, this.saturation).mul(this.tint);
      const distance = dot(uv().sub(0.5), uv().sub(0.5)).mul(2).clamp(0, 1);
      rgb = rgb.mul(float(1).sub(this.vignette.mul(distance)));
      rgb = mix(rgb, this.overlay, this.overlayAlpha);
      this.material.fragmentNode = vec4(rgb, input.a);
      this.quad = new QuadMesh(this.material);
    }
    this.scratch.setSize(output.width, output.height);
    this.exposure.value = grading ? this.look.exposure : 1;
    this.contrast.value = grading ? this.look.contrast : 1;
    this.saturation.value = grading ? this.look.saturation : 1;
    this.vignette.value = grading ? this.look.vignette : 0;
    this.tint.value.copy(this.look.tint);
    if (!grading) this.tint.value.set(1, 1, 1);
    this.overlay.value.set(config.overlayColor.r, config.overlayColor.g, config.overlayColor.b);
    this.overlayAlpha.value = config.overlayColor.a;
    return this.scratch;
  }
  /** Accumulate into the exposed target with renderer blending, then let the caller restore shared state. */
  present(
    renderer: WebGPURenderer,
    output: RenderTarget,
    config: SceneCaptureConfig,
    face = 0,
  ): void {
    if (!this.active || !this.material || !this.quad) return;
    const blending =
      config.compositeMode === 'additive'
        ? AdditiveBlending
        : config.compositeMode === 'composite'
          ? NormalBlending
          : NoBlending;
    if (this.material.blending !== blending) {
      this.material.blending = blending;
      this.material.needsUpdate = true;
    }
    const transparent = config.compositeMode !== 'overwrite';
    const toneMapped = config.source === 'finalColor' && !config.unlit;
    if (this.material.transparent !== transparent || this.material.toneMapped !== toneMapped)
      this.material.needsUpdate = true;
    this.material.transparent = transparent;
    this.material.toneMapped = toneMapped;
    renderer.setRenderTarget(output, face);
    output.viewport.set(0, 0, output.width, output.height);
    output.scissor.copy(output.viewport);
    renderer.setScissorTest(false);
    renderer.autoClear = false;
    this.quad.render(renderer);
  }
  dispose(): void {
    this.scratch?.dispose();
    this.material?.dispose();
  }
}
