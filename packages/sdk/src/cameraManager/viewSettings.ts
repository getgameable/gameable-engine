import type { CameraState } from '../types';
import { copyCameraSettings } from '../camera/settings';

/**
 * Copy component settings through the shared camera contract, clearing stale optional values.
 *
 * @param out
 * @param source
 * @example copyViewSettings(destination, source);
 */
export function copyViewSettings(out: Partial<CameraState>, source: CameraState): void {
  out.projection = source.projection;
  out.near = source.near;
  out.far = source.far;
  out.cameraCut = source.cameraCut;
  copyCameraSettings(out as CameraState, source);
}
