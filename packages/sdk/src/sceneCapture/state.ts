import { publishViewFilter, removeViewFilter, type SavedViewFilter } from './viewFilter';
import { requireRuntime, type RuntimeState } from '../state';
import type { MaterialValue } from '../types';
import { captureConfig } from './config';
import { captureShowFlagNames } from './showFlags';
import type { SceneCaptureCamera, SceneCaptureConfig, SceneCapturePostProcess } from './types';

export const PREFIX = 'sceneCapture.';
export const sources = ['finalColor', 'sceneColor', 'depth', 'normal', 'baseColor'] as const;
export const modes = ['all', 'showOnlyList', 'hiddenList', 'scene', 'legacy', 'showOnly'] as const;
export const lists = [
  'hiddenActors',
  'hiddenComponents',
  'showOnlyActors',
  'showOnlyComponents',
] as const;
export interface CaptureRecord {
  entity: number;
  config: SceneCaptureConfig;
  serial: number;
  camera?: SceneCaptureCamera;
}
export interface CaptureBinding {
  capture: number;
  entity: number;
  slot: number;
}
export interface CaptureState {
  records: CaptureRecord[];
  bindings: CaptureBinding[];
  viewFilters: SavedViewFilter[];
}
const states = new WeakMap<RuntimeState, CaptureState>();
const scalar: MaterialValue = { tag: 'scalar', val: 0 };
const boolean: MaterialValue = { tag: 'boolean', val: false };

/** State is per guest, never module-global game state. */
export function captureState(): CaptureState {
  const rt = requireRuntime();
  let state = states.get(rt);
  if (!state) {
    state = { records: [], bindings: [], viewFilters: [] };
    states.set(rt, state);
  }
  return state;
}
/** Reinitialization discards the previous run. */
export function resetCaptures(): void {
  states.set(requireRuntime(), { records: [], bindings: [], viewFilters: [] });
}
/** Look up a living capture. */
export function captureRecord(entity: number): CaptureRecord {
  const records = captureState().records;
  for (let i = 0; i < records.length; i++) if (records[i].entity === entity) return records[i];
  throw new Error('sceneCapture: unknown capture');
}
/** Reserved material uniforms extend the existing transport, preserving its WIT shape and room replay. */
export function captureParam(entity: number, name: string, value: number | boolean): void {
  const rt = requireRuntime();
  if (rt.net.role === 'client') return;
  const holder = typeof value === 'boolean' ? boolean : scalar;
  if (holder.tag === 'boolean') holder.val = Boolean(value);
  else if (holder.tag === 'scalar') holder.val = Number(value);
  rt.commands.setMaterialParam(entity, PREFIX + name, holder);
}
/** Publish structural changes only; continuous pose is read from ordinary entity transforms. */
export function publishCapture(record: CaptureRecord): void {
  const c = record.config;
  captureParam(record.entity, 'destroy', false);
  captureParam(record.entity, 'enabled', c.enabled);
  captureParam(record.entity, 'kind', c.kind === 'cube' ? 1 : 0);
  for (const flag of captureShowFlagNames)
    captureParam(record.entity, `showFlags.${flag}`, c.showFlags[flag] ?? flag !== 'sky');
  for (const key of Object.keys(c) as (keyof SceneCaptureConfig)[]) {
    const value = c[key];
    if (key === 'lightingLayers' || key === 'priority') {
      captureParam(record.entity, key + '.low', Number(value) & 0xffff);
      captureParam(record.entity, key + '.high', Number(value) >>> 16);
    } else if (typeof value === 'number' || typeof value === 'boolean')
      captureParam(record.entity, key, value);
  }
  captureParam(
    record.entity,
    'compositeMode',
    ['overwrite', 'additive', 'composite'].indexOf(c.compositeMode),
  );
  for (const channel of ['r', 'g', 'b', 'a'] as const)
    captureParam(record.entity, `overlay.${channel}`, c.overlayColor[channel]);
  publishPost(record.entity, 'post.', c.postProcessSettings);
  for (const blend of c.blendables) {
    captureParam(record.entity, `blend.${String(blend.id)}.weight`, blend.weight);
    publishPost(record.entity, `blend.${String(blend.id)}.`, blend.settings);
  }
  captureParam(record.entity, 'source', sources.indexOf(c.source));
  captureParam(record.entity, 'primitiveRenderMode', modes.indexOf(c.primitiveRenderMode));
  captureParam(record.entity, 'projection', c.projection === 'orthographic' ? 1 : 0);
  for (let i = 0; i < 16; i++)
    captureParam(record.entity, `matrix.${String(i)}`, c.projectionMatrix[i]);
  for (const channel of ['r', 'g', 'b', 'a'] as const)
    captureParam(record.entity, `background.${channel}`, c.backgroundColor[channel]);
  captureParam(record.entity, 'tiling.enabled', c.tiling.enabled);
  captureParam(record.entity, 'tiling.columns', c.tiling.columns);
  captureParam(record.entity, 'tiling.rows', c.tiling.rows);
  captureParam(record.entity, 'clip.enabled', c.clipPlane.enabled);
  for (const axis of ['x', 'y', 'z'] as const) {
    captureParam(record.entity, `clip.point.${axis}`, c.clipPlane.point[axis]);
    captureParam(record.entity, `clip.normal.${axis}`, c.clipPlane.normal[axis]);
  }
  captureParam(record.entity, 'pose', record.camera !== undefined);
  if (record.camera) {
    for (const axis of ['x', 'y', 'z'] as const)
      captureParam(record.entity, `position.${axis}`, record.camera.position[axis]);
    for (const axis of ['x', 'y', 'z', 'w'] as const)
      captureParam(record.entity, `rotation.${axis}`, record.camera.rotation[axis]);
  }
}
/** Publish the supported grading subset with explicit neutral defaults. */
export function publishPost(
  entity: number,
  prefix: string,
  settings: SceneCapturePostProcess,
): void {
  captureParam(entity, prefix + 'exposure', settings.exposure ?? 1);
  captureParam(entity, prefix + 'contrast', settings.contrast ?? 1);
  captureParam(entity, prefix + 'saturation', settings.saturation ?? 1);
  captureParam(entity, prefix + 'vignette', settings.vignette ?? 0);
  captureParam(entity, prefix + 'tint.x', settings.tint?.x ?? 1);
  captureParam(entity, prefix + 'tint.y', settings.tint?.y ?? 1);
  captureParam(entity, prefix + 'tint.z', settings.tint?.z ?? 1);
  for (const key of ['exposure', 'contrast', 'saturation', 'vignette', 'tint'] as const)
    captureParam(entity, prefix + key + '.enabled', settings[key] !== undefined);
}
/** Snapshot payload, JSON-copied by the enclosing save writer. */
export function saveCaptures(): CaptureState {
  return captureState();
}
/** Replay restored state, removing captures and texture bindings created after the snapshot. */
export function restoreCaptures(saved?: CaptureState): void {
  const old = captureState();
  for (const binding of old.bindings)
    captureParam(binding.entity, `bind.${String(binding.slot)}`, 0);
  for (const record of old.records) {
    for (const blend of record.config.blendables)
      captureParam(record.entity, `blend.${String(blend.id)}.weight`, 0);
    for (const list of lists)
      for (const entity of record.config[list])
        captureParam(record.entity, `${list}.${String(entity)}`, false);
    captureParam(record.entity, 'destroy', true);
  }
  for (const filter of old.viewFilters) removeViewFilter(filter);
  const state = saved ?? { records: [], bindings: [], viewFilters: [] };
  const legacy = state as unknown as { viewFilters?: SavedViewFilter[] };
  legacy.viewFilters ??= [];
  states.set(requireRuntime(), state);
  for (const filter of state.viewFilters) publishViewFilter(filter);
  for (const record of state.records) {
    // Older saves omit the additive cube/show-flag fields.
    record.config = { ...captureConfig(), ...record.config };
    publishCapture(record);
    for (const list of lists)
      for (const entity of record.config[list])
        captureParam(record.entity, `${list}.${String(entity)}`, true);
    captureParam(record.entity, 'request', record.serial);
  }
  for (const binding of state.bindings)
    captureParam(binding.entity, `bind.${String(binding.slot)}`, binding.capture);
}
/** Host and guest share the same default interpretation, without creating a guest runtime. */
export { captureConfig };
