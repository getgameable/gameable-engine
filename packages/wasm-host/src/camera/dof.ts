import type { LensBlur, SplatLayer } from '@gameable/core';
import type { CameraState } from '@gameable/sdk';

/** Drive the existing scene-behind-characters DOF pass only when supported and changed. */
export function createCameraDof(layer: Pick<SplatLayer, 'setLensBlur'> | null | undefined) {
  const lens: LensBlur = { focus: 1, fStop: 1.4, strength: 1, maxRadius: 24 };
  let active = false;
  return (camera: CameraState): void => {
    const value = camera.postProcessSettings?.depthOfField;
    const weight = Math.max(0, Math.min(1, camera.postProcessBlendWeight ?? 1));
    const strength = (value?.strength ?? 1) * weight;
    if (!value || camera.projection === 'orthographic' || !(strength > 0)) {
      if (active) layer?.setLensBlur(null);
      active = false;
      return;
    }
    const fStop = value.fStop ?? 1.4,
      radius = value.maxRadius ?? 24;
    if (
      active &&
      lens.focus === value.focus &&
      lens.fStop === fStop &&
      lens.strength === strength &&
      lens.maxRadius === radius
    )
      return;
    lens.focus = value.focus;
    lens.fStop = fStop;
    lens.strength = strength;
    lens.maxRadius = radius;
    layer?.setLensBlur(lens);
    active = true;
  };
}
