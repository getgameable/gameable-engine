import type { CameraState, CameraPostProcessSettings, PostCmd } from '@gameable/sdk';
import type { VfxSink } from '../engineAdapter';

const scalar = ['exposure', 'vignette', 'contrast', 'saturation'] as const;

/** Compose camera grading over the existing post-command baseline without per-frame allocation. */
export function createCameraPost(sink: VfxSink | undefined) {
  const baseline: PostCmd = {
    reset: false,
    exposure: 1,
    vignette: 0,
    contrast: 1,
    saturation: 1,
    tint: { x: 1, y: 1, z: 1 },
  };
  const output: PostCmd = { ...baseline, tint: { x: 1, y: 1, z: 1 } };
  const camera: CameraPostProcessSettings = { tint: { x: 1, y: 1, z: 1 } };
  let weight = 0,
    hasTint = false,
    active = false;
  const compose = (): void => {
    for (let i = 0; i < scalar.length; i++) {
      const key = scalar[i];
      const base = baseline[key] ?? (key === 'vignette' ? 0 : 1);
      output[key] = base + ((camera[key] ?? base) - base) * weight;
    }
    const base = baseline.tint,
      tint = output.tint,
      override = camera.tint;
    if (base && tint && override) {
      tint.x = base.x + ((hasTint ? override.x : base.x) - base.x) * weight;
      tint.y = base.y + ((hasTint ? override.y : base.y) - base.y) * weight;
      tint.z = base.z + ((hasTint ? override.z : base.z) - base.z) * weight;
    }
    sink?.setPost(output);
  };
  return {
    setBaseline(command: PostCmd): void {
      if (command.reset) {
        baseline.exposure = 1;
        baseline.vignette = 0;
        baseline.contrast = 1;
        baseline.saturation = 1;
        if (baseline.tint) {
          baseline.tint.x = 1;
          baseline.tint.y = 1;
          baseline.tint.z = 1;
        }
      }
      for (let i = 0; i < scalar.length; i++) {
        const key = scalar[i];
        if (command[key] !== undefined) baseline[key] = command[key];
      }
      if (command.tint && baseline.tint) Object.assign(baseline.tint, command.tint);
      // Preserve all existing post fields and reset semantics before camera overrides.
      sink?.setPost(command);
      if (active) compose();
    },
    apply(state: CameraState): void {
      const settings = state.postProcessSettings;
      const next = settings ? Math.max(0, Math.min(1, state.postProcessBlendWeight ?? 1)) : 0;
      if (next === 0 && !active) return;
      weight = next;
      for (let i = 0; i < scalar.length; i++) camera[scalar[i]] = settings?.[scalar[i]];
      hasTint = settings?.tint !== undefined;
      if (settings?.tint && camera.tint) Object.assign(camera.tint, settings.tint);
      active = next > 0;
      compose();
    },
  };
}
