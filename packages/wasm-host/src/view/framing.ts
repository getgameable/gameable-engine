import { Vector3 } from 'three/webgpu';
import type { Bounds, CaptureCamera, CaptureOptions, XYZ } from './types';

/** Focus a separate perspective camera on a bounding sphere, fitting narrow frames too. */
export function frameCamera(bounds: Bounds | null, options: CaptureOptions): CaptureCamera {
  const target: XYZ = Array.isArray(options.target) ? [...options.target] : bounds?.center ?? [0, 0, 0];
  const fovYDeg = options.fovYDeg ?? 50;
  if (!Number.isFinite(fovYDeg) || fovYDeg <= 0 || fovYDeg >= 180)
    throw new Error('capture: fovYDeg must be between 0 and 180');
  const aspect = (options.width ?? 768) / (options.height ?? 512);
  const halfFov = Math.min(fovYDeg * Math.PI / 360, Math.atan(Math.tan(fovYDeg * Math.PI / 360) * aspect));
  const radius = bounds === null ? 1 : new Vector3(...bounds.size).length() / 2;
  const distance = Math.max(radius, 0.01) / Math.tan(halfFov) * (options.distanceScale ?? 1.6);
  const direction = new Vector3(...(options.direction ?? [0, 0, -1]));
  if (direction.lengthSq() === 0) throw new Error('capture: direction must be nonzero');
  const position = options.from ?? new Vector3(...target).addScaledVector(direction.normalize(), -distance).toArray();
  const look = new Vector3(...target).sub(new Vector3(...position)).normalize();
  return { position: [...position], target: [...target], fovYDeg,
    up: Math.abs(look.y) > 0.999 ? [0, 0, 1] : [0, 1, 0] };
}
