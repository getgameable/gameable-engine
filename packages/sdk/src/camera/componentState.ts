import type { ActorHandle } from '../actors/types';
import type { CameraPostProcessSettings, CameraState, Quat, Vec3 } from '../types';

const KEY = 'camera:effects:';
const scalar = ['exposure', 'vignette', 'contrast', 'saturation'] as const;
/** Saved component effects. Each instance owns its additive pose and grading scratch. */
export interface CameraEffects {
  position: Vec3;
  rotation: Quat;
  fov: number;
  blends: { id: string; settings: CameraPostProcessSettings; weight: number }[];
  extra: { settings: CameraPostProcessSettings; weight: number }[];
  post: CameraPostProcessSettings;
}

/** Initialize effects during component creation or an explicit structural edit. */
export function cameraEffects(self: ActorHandle, name: string): CameraEffects {
  const key = KEY + name;
  let value = self.state[key] as CameraEffects | undefined;
  if (!value) {
    value = {
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      fov: 0,
      blends: [],
      extra: [],
      post: { tint: { x: 1, y: 1, z: 1 } },
    };
    self.state[key] = value;
  }
  return value;
}

/** Right-compose a local offset, using caller-owned quaternion storage. */
export function composeRotation(q: Quat, r: Quat): void {
  const x = q.x,
    y = q.y,
    z = q.z,
    w = q.w;
  q.x = w * r.x + x * r.w + y * r.z - z * r.y;
  q.y = w * r.y - x * r.z + y * r.w + z * r.x;
  q.z = w * r.z + x * r.y - y * r.x + z * r.w;
  q.w = w * r.w - x * r.x - y * r.y - z * r.z;
}

/** Translate by a vector rotated by q, without temporary quaternion/vector objects. */
export function translateLocal(out: Vec3, q: Quat, p: Vec3): void {
  const tx = 2 * (q.y * p.z - q.z * p.y);
  const ty = 2 * (q.z * p.x - q.x * p.z);
  const tz = 2 * (q.x * p.y - q.y * p.x);
  out.x += p.x + q.w * tx + q.y * tz - q.z * ty;
  out.y += p.y + q.w * ty + q.z * tx - q.x * tz;
  out.z += p.z + q.w * tz + q.x * ty - q.y * tx;
}

/** Apply saved local offsets and ordered blendables to an emitted view, allocation-free. */
export function applyCameraEffects(self: ActorHandle, name: string, out: CameraState): void {
  const effects = self.state[KEY + name] as CameraEffects | undefined;
  if (!effects) return;
  translateLocal(out.position, out.rotation, effects.position);
  composeRotation(out.rotation, effects.rotation);
  out.fovYDeg += effects.fov;
  if (effects.blends.length === 0 && effects.extra.length === 0) return;
  const post = effects.post,
    base = out.postProcessSettings;
  for (let i = 0; i < scalar.length; i++) {
    const key = scalar[i];
    post[key] = base?.[key] ?? (key === 'vignette' ? 0 : 1);
  }
  post.depthOfField = base?.depthOfField;
  const tint = post.tint;
  if (tint) {
    tint.x = base?.tint?.x ?? 1;
    tint.y = base?.tint?.y ?? 1;
    tint.z = base?.tint?.z ?? 1;
  }
  for (let i = 0; i < effects.blends.length + effects.extra.length; i++) {
    const blend =
      i < effects.blends.length ? effects.blends[i] : effects.extra[i - effects.blends.length];
    const t = Math.max(0, Math.min(1, blend.weight));
    for (let k = 0; k < scalar.length; k++) {
      const key = scalar[k],
        current = post[key] ?? 1;
      post[key] = current + ((blend.settings[key] ?? current) - current) * t;
    }
    if (t >= 0.5 && blend.settings.depthOfField) post.depthOfField = blend.settings.depthOfField;
    if (tint && blend.settings.tint) {
      tint.x += (blend.settings.tint.x - tint.x) * t;
      tint.y += (blend.settings.tint.y - tint.y) * t;
      tint.z += (blend.settings.tint.z - tint.z) * t;
    }
  }
  out.postProcessSettings = post;
}
