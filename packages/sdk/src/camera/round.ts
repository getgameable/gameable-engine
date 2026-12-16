import type { CameraState } from '../types';
import { cameraSettingKeys } from './settings';

/** Round transported view settings once at the frame boundary, matching WIT f32 in direct mode. */
export function roundCameraState(view: CameraState): void {
  view.fovYDeg = Math.fround(view.fovYDeg);
  view.near = Math.fround(view.near);
  view.far = Math.fround(view.far);
  view.armLength = Math.fround(view.armLength);
  roundRecord(view.position);
  roundRecord(view.rotation);
  roundRecord(view.offset);
  if (view.target) roundRecord(view.target);
  for (let i = 0; i < cameraSettingKeys.length; i++) {
    const key = cameraSettingKeys[i];
    roundSetting(view, key);
  }
}
/** Round one correlated optional field. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- K ties the key to its own value type for the indexed write
function roundSetting<K extends (typeof cameraSettingKeys)[number]>(
  view: CameraState,
  key: K,
): void {
  const value = view[key];
  if (typeof value === 'number') view[key] = Math.fround(value) as CameraState[K];
  else if (value && typeof value === 'object') roundRecord(value);
}
/** Camera setting records contain only scalars and nested value records. */
function roundRecord(value: object): void {
  const record = value as Record<string, unknown>;
  for (const key in record) {
    const item = record[key];
    if (typeof item === 'number') record[key] = Math.fround(item);
    else if (item && typeof item === 'object') roundRecord(item);
  }
}
