import type { CameraState } from '../types';
import { cameraSettingKeys } from './settings';

/** Compare JSON-shaped optional camera settings without serialization or allocation. */
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || !a || typeof b !== 'object' || !b) return false;
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>;
  for (const key in left) if (!equal(left[key], right[key])) return false;
  for (const key in right) if (!(key in left) && right[key] !== undefined) return false;
  return true;
}

/**
 * Minimal view values: defaults, equality and shortest-arc quaternion blending.
 * Numeric settings interpolate; discrete settings select the other view at weight >= 0.5.
 * Allocate values during init; blending mutates caller-owned storage.
 *
 * @example const view = viewInfo.create(); viewInfo.blendViewInfo(view, other, 0.5);
 */
export const viewInfo = {
  /** Create an independent, JSON-safe camera value. */
  create(overrides: Partial<CameraState> = {}): CameraState {
    return {
      mode: 'free',
      projection: 'perspective',
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      fovYDeg: 70,
      near: 0.1,
      far: 1000,
      armLength: 0,
      offset: { x: 0, y: 0, z: 0 },
      ...(JSON.parse(JSON.stringify(overrides)) as Partial<CameraState>),
    };
  },
  /** Expand the frustum by a symmetric fractional margin. */
  applyOverscan(view: CameraState, fraction: number): void {
    view.overscan = Math.max(0, fraction);
  },
  /** Expand individual margins (left/right/top/bottom) without changing target resolution. */
  applyAsymmetricOverscan(
    view: CameraState,
    margins: { x: number; y: number; z: number; w: number },
  ): void {
    view.asymmetricOverscan = margins;
  },
  /** Return the current symmetric fractional margin. */
  getOverscan(view: CameraState): number {
    return view.overscan ?? 0;
  },
  /** Restore the unexpanded frustum. */
  clearOverscan(view: CameraState): void {
    view.overscan = undefined;
    view.asymmetricOverscan = undefined;
  },
  /** Scale a view contribution in place before addWeightedViewInfo; quaternion is not normalized yet. */
  applyBlendWeight(view: CameraState, weight: number): void {
    view.position.x *= weight;
    view.position.y *= weight;
    view.position.z *= weight;
    view.rotation.x *= weight;
    view.rotation.y *= weight;
    view.rotation.z *= weight;
    view.rotation.w *= weight;
    view.fovYDeg *= weight;
    view.near *= weight;
    view.far *= weight;
    view.armLength *= weight;
    view.offset.x *= weight;
    view.offset.y *= weight;
    view.offset.z *= weight;
    for (let i = 0; i < cameraSettingKeys.length; i++)
      scaleSetting(view, cameraSettingKeys[i], weight);
  },
  /** Add a weighted contribution; rotation uses hemisphere-corrected quaternion accumulation. */
  addWeightedViewInfo(view: CameraState, other: CameraState, weight: number): void {
    view.position.x += other.position.x * weight;
    view.position.y += other.position.y * weight;
    view.position.z += other.position.z * weight;
    const q = view.rotation,
      r = other.rotation;
    const sign = q.x * r.x + q.y * r.y + q.z * r.z + q.w * r.w < 0 ? -1 : 1;
    q.x += r.x * weight * sign;
    q.y += r.y * weight * sign;
    q.z += r.z * weight * sign;
    q.w += r.w * weight * sign;
    view.fovYDeg += other.fovYDeg * weight;
    view.near += other.near * weight;
    view.far += other.far * weight;
    view.armLength += other.armLength * weight;
    view.offset.x += other.offset.x * weight;
    view.offset.y += other.offset.y * weight;
    view.offset.z += other.offset.z * weight;
    for (let i = 0; i < cameraSettingKeys.length; i++)
      addSetting(view, other, cameraSettingKeys[i], weight);
  },
  /** Compare pose, projection and optional settings; one-frame cut flags are included. */
  equals(a: CameraState, b: CameraState): boolean {
    return equal(a, b);
  },
  /** Blend into a, clamping weight to 0..1; rotation follows the shortest quaternion arc. */
  blendViewInfo(a: CameraState, b: CameraState, weight: number): void {
    const t = Math.max(0, Math.min(1, weight));
    if (!Number.isFinite(t) || t === 0) return;
    const p = a.position,
      r = b.position;
    p.x += (r.x - p.x) * t;
    p.y += (r.y - p.y) * t;
    p.z += (r.z - p.z) * t;
    const q = a.rotation,
      s = b.rotation;
    let dot = q.x * s.x + q.y * s.y + q.z * s.z + q.w * s.w;
    const sign = dot < 0 ? -1 : 1;
    dot = Math.min(1, Math.abs(dot));
    let left = 1 - t,
      right = t;
    if (dot < 0.9995) {
      const angle = Math.acos(dot),
        sine = Math.sin(angle);
      left = Math.sin((1 - t) * angle) / sine;
      right = Math.sin(t * angle) / sine;
    }
    q.x = q.x * left + s.x * right * sign;
    q.y = q.y * left + s.y * right * sign;
    q.z = q.z * left + s.z * right * sign;
    q.w = q.w * left + s.w * right * sign;
    const length = Math.hypot(q.x, q.y, q.z, q.w);
    if (length > 0) {
      q.x /= length;
      q.y /= length;
      q.z /= length;
      q.w /= length;
    }
    a.fovYDeg += (b.fovYDeg - a.fovYDeg) * t;
    a.near += (b.near - a.near) * t;
    a.far += (b.far - a.far) * t;
    a.armLength += (b.armLength - a.armLength) * t;
    a.offset.x += (b.offset.x - a.offset.x) * t;
    a.offset.y += (b.offset.y - a.offset.y) * t;
    a.offset.z += (b.offset.z - a.offset.z) * t;
    for (let i = 0; i < cameraSettingKeys.length; i++) blendSetting(a, b, cameraSettingKeys[i], t);
    if (t >= 0.5) {
      a.mode = b.mode;
      a.projection = b.projection;
      a.follow = b.follow;
      a.target = b.target;
    }
  },
};

/** Blend scalar settings or select optional structured/discrete values. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- K ties the key to its own value type for the indexed write
function blendSetting<K extends (typeof cameraSettingKeys)[number]>(
  a: CameraState,
  b: CameraState,
  key: K,
  t: number,
): void {
  const x = a[key],
    y = b[key];
  if (typeof x === 'number' && typeof y === 'number') a[key] = (x + (y - x) * t) as CameraState[K];
  else if (x && y && typeof x === 'object' && typeof y === 'object') blendRecord(x, y, t);
  else if (t >= 0.5) a[key] = y;
}

/** Scale numeric optional view contributions. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- K ties the key to its own value type for the indexed write
function scaleSetting<K extends (typeof cameraSettingKeys)[number]>(
  view: CameraState,
  key: K,
  weight: number,
): void {
  const value = view[key];
  if (typeof value === 'number') view[key] = (value * weight) as CameraState[K];
}
/** Accumulate numeric optional contributions, selecting discrete fields for positive weights. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- K ties the key to its own value type for the indexed write
function addSetting<K extends (typeof cameraSettingKeys)[number]>(
  view: CameraState,
  other: CameraState,
  key: K,
  weight: number,
): void {
  const value = other[key],
    current = view[key];
  if (typeof value === 'number')
    view[key] = ((typeof current === 'number' ? current : 0) + value * weight) as CameraState[K];
  else if (weight > 0) view[key] = value;
}

/** Blend existing structured settings in place, selecting omitted members at half weight. */
function blendRecord(a: object, b: object, t: number): void {
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>;
  for (const key in right) {
    const x = left[key],
      y = right[key];
    if (typeof x === 'number' && typeof y === 'number') left[key] = x + (y - x) * t;
    else if (x && y && typeof x === 'object' && typeof y === 'object') blendRecord(x, y, t);
    else if (t >= 0.5) left[key] = y;
  }
}
