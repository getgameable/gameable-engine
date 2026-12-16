import {
  sceneCapture,
  type SceneCaptureConfig,
  type SceneCapturePostProcess,
  type MaterialValue,
} from '@gameable/sdk';
import { Vector3, Quaternion } from 'three/webgpu';

const SOURCES = ['finalColor', 'sceneColor', 'depth', 'normal', 'baseColor'] as const;
const MODES = ['all', 'showOnlyList', 'hiddenList', 'scene', 'legacy', 'showOnly'] as const;
const LISTS = ['hiddenActors', 'hiddenComponents', 'showOnlyActors', 'showOnlyComponents'] as const;

/** Retained state for the reserved material parameter transport. */
export class CaptureParameters {
  readonly config: SceneCaptureConfig = sceneCapture.defaults();
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  explicitPose = false;
  requested = true;
  serial = 0;
  version = 0;

  /** Accept only fields declared by the protocol; never assign arbitrary object keys. */
  apply(name: string, value: MaterialValue): void {
    const c = this.config;
    if (value.tag !== 'scalar' && value.tag !== 'boolean') return;
    const n = Number(value.val);
    if (!Number.isFinite(n)) return;
    if (name === 'request') {
      if (n !== this.serial) {
        this.requested = true;
        this.serial = n;
      }
      return;
    }
    this.version++;
    if (name === 'lightingLayers.low' || name === 'lightingLayers.high') {
      c.lightingLayers =
        (name.endsWith('.low')
          ? (c.lightingLayers & 0xffff0000) | n
          : (c.lightingLayers & 0xffff) | (n << 16)) >>> 0;
      return;
    }
    if (name === 'priority.low' || name === 'priority.high') {
      c.priority = name.endsWith('.low')
        ? (c.priority & 0xffff0000) | n
        : (c.priority & 0xffff) | (n << 16);
      return;
    }
    if (name === 'pose') {
      this.explicitPose = Boolean(n);
      return;
    }
    if (name === 'compositeMode') {
      c.compositeMode = (['overwrite', 'additive', 'composite'] as const)[n] ?? c.compositeMode;
      return;
    }
    if (name.startsWith('overlay.')) {
      const axis = name.slice(8);
      if (axis === 'r' || axis === 'g' || axis === 'b' || axis === 'a') c.overlayColor[axis] = n;
      return;
    }
    if (name.startsWith('post.')) {
      this.post(c.postProcessSettings, name.slice(5), n);
      return;
    }
    if (name.startsWith('blend.')) {
      const fields = name.split('.');
      const id = Number(fields[1]);
      if (!Number.isInteger(id) || id <= 0) return;
      let blend = c.blendables.find((item) => item.id === id);
      if (!blend) {
        blend = { id, weight: 0, settings: {} };
        c.blendables.push(blend);
      }
      if (fields[2] === 'weight') blend.weight = n;
      else this.post(blend.settings, fields.slice(2).join('.'), n);
      return;
    }
    if (name === 'kind') {
      c.kind = n === 1 ? 'cube' : '2d';
      return;
    }
    if (name.startsWith('showFlags.')) {
      const flag = name.slice(10);
      // Mirror the SDK allowlist without accepting arbitrary transport properties.
      if (
        [
          'splats',
          'characters',
          'skeletalMeshes',
          'staticMeshes',
          'particles',
          'fog',
          'shadows',
          'sky',
          'translucency',
          'directionalLights',
          'pointLights',
          'spotLights',
          'directLighting',
          'skyLighting',
          'billboardSprites',
          'lighting',
          'tonemapper',
        ].includes(flag)
      )
        Object.assign(c.showFlags, { [flag]: Boolean(n) });
      return;
    }
    if (name === 'source') {
      c.source = SOURCES[n] ?? c.source;
      return;
    }
    if (name === 'primitiveRenderMode') {
      c.primitiveRenderMode = MODES[n] ?? c.primitiveRenderMode;
      return;
    }
    if (name === 'projection') {
      c.projection = n === 1 ? 'orthographic' : 'perspective';
      return;
    }
    for (let i = 0; i < LISTS.length; i++) {
      const key = LISTS[i];
      if (!name.startsWith(key + '.')) continue;
      const id = Number(name.slice(key.length + 1));
      if (!Number.isInteger(id) || id <= 0) return;
      const list = c[key];
      const index = list.indexOf(id);
      if (n !== 0 && index < 0) list.push(id);
      if (n === 0 && index >= 0) list.splice(index, 1);
      return;
    }
    if (name.startsWith('matrix.')) {
      const index = Number(name.slice(7));
      if (Number.isInteger(index) && index >= 0 && index < 16) c.projectionMatrix[index] = n;
      return;
    }
    if (name.startsWith('position.')) {
      const axis = name.slice(9);
      if (axis === 'x' || axis === 'y' || axis === 'z') this.position[axis] = n;
      return;
    }
    if (name.startsWith('rotation.')) {
      const axis = name.slice(9);
      if (axis === 'x' || axis === 'y' || axis === 'z' || axis === 'w') this.rotation[axis] = n;
      return;
    }
    if (name.startsWith('background.')) {
      const axis = name.slice(11);
      if (axis === 'r' || axis === 'g' || axis === 'b' || axis === 'a') c.backgroundColor[axis] = n;
      return;
    }
    if (name === 'tiling.enabled') {
      c.tiling.enabled = Boolean(n);
      return;
    }
    if (name === 'tiling.columns' || name === 'tiling.rows') {
      c.tiling[name === 'tiling.columns' ? 'columns' : 'rows'] = Math.max(1, Math.floor(n));
      return;
    }
    if (name === 'clip.enabled') {
      c.clipPlane.enabled = Boolean(n);
      return;
    }
    if (name.startsWith('clip.point.') || name.startsWith('clip.normal.')) {
      const parts = name.split('.');
      const axis = parts[2];
      if (axis === 'x' || axis === 'y' || axis === 'z') {
        if (parts[1] === 'point') c.clipPlane.point[axis] = n;
        else c.clipPlane.normal[axis] = n;
      }
      return;
    }
    const current = c[name as keyof SceneCaptureConfig];
    if (typeof current === 'boolean' && value.tag === 'boolean')
      Object.assign(c, { [name]: value.val });
    else if (typeof current === 'number' && value.tag === 'scalar')
      Object.assign(c, { [name]: name === 'lightingLayers' ? n >>> 0 : n });
  }
  private post(settings: SceneCapturePostProcess, name: string, value: number): void {
    if (name.endsWith('.enabled')) {
      const key = name.slice(0, -8);
      if (value === 0) {
        switch (key) {
          case 'exposure':
            delete settings.exposure;
            break;
          case 'contrast':
            delete settings.contrast;
            break;
          case 'saturation':
            delete settings.saturation;
            break;
          case 'vignette':
            delete settings.vignette;
            break;
          case 'tint':
            delete settings.tint;
            break;
        }
      }
      return;
    }
    if (name === 'exposure' || name === 'contrast' || name === 'saturation' || name === 'vignette')
      settings[name] = value;
    else if (name.startsWith('tint.')) {
      const axis = name.slice(5);
      settings.tint ??= { x: 1, y: 1, z: 1 };
      if (axis === 'x' || axis === 'y' || axis === 'z') settings.tint[axis] = value;
    }
  }
}
