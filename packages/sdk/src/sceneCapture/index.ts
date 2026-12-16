import { copyShowFlags, type SceneCaptureShowFlags } from './showFlags';
import { captureCamera } from './cameraFacade';
import { captureLists } from './listFacade';
import { addOrUpdateBlendable, removeBlendable } from './blendables';
import { forgetViewFilterEntity } from './viewFilter';
import { entityExists } from '../ecs';
import { requireRuntime } from '../state';
import { entityRemoving } from '../gameplay/hooks';
import type { ActorHandle } from '../actors/types';
import { applyOptions, captureConfig } from './config';
import { membership } from './lists';
import { captureParam, captureRecord, captureState, publishCapture } from './state';
import type { SceneCaptureOptions, SceneCaptureConfig, SceneCapturePostProcess } from './types';

/**
 * Entity-owned, independent 2D or cube cameras whose textures can be read by mesh materials.
 * Capture configuration, lists, explicit pose and bindings survive snapshots. Writes
 * follow entity authority; client gameplay cannot author shared captures. Unsupported
 * hosts ignore the reserved sceneCapture material uniforms using the existing wire.
 *
 * @example
 * const capture = sceneCapture.create(cameraEntity, { target: { width: 512, height: 256 } });
 * sceneCapture.hideComponent(capture, screenEntity);
 * sceneCapture.bind(capture, screenEntity);
 */
export const sceneCapture = {
  /** Read detached capture-local show settings; omitted flags use capture defaults.
   *
   * @example const flags = sceneCapture.getShowFlags(capture);
   */
  getShowFlags(capture: number): SceneCaptureShowFlags {
    return copyShowFlags(captureRecord(capture).config.showFlags);
  },
  /** Read the capture's show settings.
   *
   * @example const flags = sceneCapture.showFlags(capture);
   */
  showFlags(capture: number): SceneCaptureShowFlags {
    return sceneCapture.getShowFlags(capture);
  },
  /** Replace show settings atomically; omitted switches return to capture defaults.
   *
   * @example sceneCapture.setShowFlags(capture, { fog: false });
   */
  setShowFlags(capture: number, flags: SceneCaptureShowFlags): void {
    sceneCapture.configure(capture, { showFlags: flags });
  },
  /** Restart progressive orthographic accumulation; one tile is rendered per frame.
   *
   * @example sceneCapture.tiling.reset(capture);
   */
  tiling: {
    reset(capture: number): void {
      sceneCapture.captureScene(capture);
    },
  },
  /** Add or replace weighted capture-local grading by numeric blendable identity.
   *
   * @example sceneCapture.addOrUpdateBlendable(capture, 1, { vignette: 0.2 }, 0.5);
   */
  addOrUpdateBlendable(c: number, id: number, settings: SceneCapturePostProcess, weight = 1): void {
    addOrUpdateBlendable(c, id, settings, weight);
  },
  /** Remove a weighted capture-local look.
   *
   * @example sceneCapture.removeBlendable(capture, 1);
   */
  removeBlendable(c: number, id: number): void {
    removeBlendable(c, id);
  },
  /** Source aliases matching the researched capture cards.
   *
   * @example sceneCapture.configure(capture, { source: sceneCapture.source.sceneDepth });
   */
  source: {
    finalColorLDR: 'finalColor',
    sceneColor: 'sceneColor',
    sceneDepth: 'depth',
    normal: 'normal',
    baseColor: 'baseColor',
  } as const,
  /** Primitive mode aliases; legacy renders the scene minus hidden primitives.
   *
   * @example sceneCapture.configure(capture, { primitiveRenderMode: sceneCapture.primitiveRenderMode.showOnly });
   */
  primitiveRenderMode: { legacy: 'legacy', scene: 'scene', showOnly: 'showOnlyList' } as const,
  /** Default configuration with independently owned nested values.
   *
   * @example const defaults = sceneCapture.defaults();
   */
  defaults(options: SceneCaptureOptions = {}): SceneCaptureConfig {
    return captureConfig(options);
  },
  /** Declare a capture on a living entity; its world transform supplies the camera pose.
   *
   * @example const capture = sceneCapture.create(entity, { source: 'normal' });
   */
  create(entity: number, options: SceneCaptureOptions = {}): number {
    const rt = requireRuntime();
    if (rt.net.role === 'client') return entity;
    if (!entityExists(rt.world, entity)) throw new Error('sceneCapture: missing owner entity');
    if (captureState().records.some((record) => record.entity === entity))
      throw new Error('sceneCapture: entity already owns a capture');
    const record = { entity, config: captureConfig(options), serial: 1 };
    captureState().records.push(record);
    publishCapture(record);
    captureParam(entity, 'request', record.serial);
    return entity;
  },
  /** Read settings; mutate through configure and the list helpers.
   *
   * @example const width = sceneCapture.get(capture).width;
   */
  get(capture: number): Readonly<SceneCaptureConfig> {
    return captureRecord(capture).config;
  },
  /** Atomically validate and apply independent lens or scheduling settings.
   *
   * @example sceneCapture.configure(capture, { everyFrame: false });
   */
  configure(capture: number, options: SceneCaptureOptions): void {
    if (requireRuntime().net.role === 'client') return;
    const record = captureRecord(capture);
    applyOptions(record.config, options);
    publishCapture(record);
  },
  /** Request one render, coalesced with every-frame and movement renders, retained until read.
   *
   * @example sceneCapture.captureScene(capture);
   */
  captureScene(capture: number): void {
    if (requireRuntime().net.role === 'client') return;
    const record = captureRecord(capture);
    record.serial = (record.serial % 0xffffff) + 1;
    captureParam(capture, 'request', record.serial);
  },
  /** Request a capture and return its texture handle (the owning entity id).
   *
   * @example const texture = sceneCapture.capture(capture); sceneCapture.bind(texture, screen);
   */
  capture(capture: number): number {
    sceneCapture.captureScene(capture);
    return capture;
  },
  /** Signal a pose discontinuity; captures have no temporal interpolation or history.
   *
   * @example sceneCapture.cameraCut(capture);
   */
  cameraCut(capture: number): void {
    sceneCapture.captureScene(capture);
  },
  /** Deferred requests share the once-per-frame scheduler.
   *
   * @example sceneCapture.captureDeferred(capture);
   */
  captureDeferred(capture: number): void {
    sceneCapture.captureScene(capture);
  },
  /** Bind a 2D texture to map, or a cube texture to envMap, on the selected material slot of meshes under an entity.
   * Binding zero with unbind restores the exact original material; source meshes may load later.
   *
   * @example sceneCapture.bind(capture, monitor.entity, 0);
   */
  bind(capture: number, target: number | ActorHandle, slot = 0): void {
    if (requireRuntime().net.role === 'client') return;
    captureRecord(capture);
    const entity = typeof target === 'number' ? target : target.entity;
    if (!Number.isInteger(slot) || slot < 0) throw new Error('sceneCapture: invalid material slot');
    if (!entityExists(requireRuntime().world, entity))
      throw new Error('sceneCapture: missing texture reader');
    const bindings = captureState().bindings;
    const previous = bindings.find((item) => item.entity === entity && item.slot === slot);
    if (previous) previous.capture = capture;
    else bindings.push({ capture, entity, slot });
    captureParam(entity, `bind.${String(slot)}`, capture);
  },
  /** Release a material texture reader, restoring its original material.
   *
   * @example sceneCapture.unbind(monitor.entity);
   */
  unbind(entity: number, slot = 0): void {
    if (requireRuntime().net.role === 'client') return;
    const bindings = captureState().bindings;
    const index = bindings.findIndex((item) => item.entity === entity && item.slot === slot);
    if (index >= 0) bindings.splice(index, 1);
    captureParam(entity, `bind.${String(slot)}`, 0);
  },
  /** Release a target and all its readers without destroying its owner entity.
   *
   * @example sceneCapture.destroy(capture);
   */
  destroy(capture: number): void {
    if (requireRuntime().net.role === 'client') return;
    const state = captureState();
    for (let i = state.bindings.length - 1; i >= 0; i--)
      if (state.bindings[i].capture === capture)
        sceneCapture.unbind(state.bindings[i].entity, state.bindings[i].slot);
    const index = state.records.findIndex((item) => item.entity === capture);
    if (index >= 0) state.records.splice(index, 1);
    captureParam(capture, 'destroy', true);
  },
  /** Set dependency sort order; higher priorities render first.
   *
   * @example sceneCapture.setPriority(capture, 10);
   */
  setPriority(capture: number, priority: number): void {
    sceneCapture.configure(capture, { priority });
  },
  /** Report the capture target kind.
   *
   * @example const kind = sceneCapture.kind(capture);
   */
  kind(capture: number): '2d' | 'cube' {
    return captureRecord(capture).config.kind;
  },
  /** Diagnostic and unlit captures do not require lighting.
   *
   * @example const unlit = sceneCapture.isUnlit(capture);
   */
  isUnlit(capture: number): boolean {
    const c = captureRecord(capture).config;
    return (
      c.unlit ||
      c.showFlags.lighting === false ||
      c.source === 'baseColor' ||
      c.source === 'normal' ||
      c.source === 'depth'
    );
  },
  ...captureCamera,
  ...captureLists,
};

entityRemoving.push((_world, entity) => {
  const state = captureState();
  forgetViewFilterEntity(entity);
  if (state.records.some((record) => record.entity === entity)) sceneCapture.destroy(entity);
  for (let i = state.bindings.length - 1; i >= 0; i--)
    if (state.bindings[i].entity === entity) sceneCapture.unbind(entity, state.bindings[i].slot);
  for (const record of state.records)
    for (const list of [
      'hiddenActors',
      'hiddenComponents',
      'showOnlyActors',
      'showOnlyComponents',
    ] as const)
      membership(record.entity, list, entity, false);
});
