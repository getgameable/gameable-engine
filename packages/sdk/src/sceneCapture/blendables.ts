import { requireRuntime } from '../state';
import { captureConfig } from './config';
import { captureParam, captureRecord, publishCapture } from './state';
import type { SceneCapturePostProcess } from './types';

/** Numeric identities replace host-only blendable interfaces across the component boundary. */
export function addOrUpdateBlendable(
  capture: number,
  id: number,
  settings: SceneCapturePostProcess,
  weight: number,
): void {
  if (requireRuntime().net.role === 'client') return;
  if (
    !Number.isInteger(id) ||
    id <= 0 ||
    id > 0xffffff ||
    !Number.isFinite(weight) ||
    weight < 0 ||
    weight > 1
  )
    throw new Error('sceneCapture: invalid blendable identity or weight');
  const validated = captureConfig({ postProcessSettings: settings });
  const record = captureRecord(capture);
  const previous = record.config.blendables.find((blend) => blend.id === id);
  if (previous) {
    previous.settings = validated.postProcessSettings;
    previous.weight = weight;
  } else record.config.blendables.push({ id, weight, settings: validated.postProcessSettings });
  publishCapture(record);
}
/** Removing a blendable clears its persisted weight as well as its guest state. */
export function removeBlendable(capture: number, id: number): void {
  if (requireRuntime().net.role === 'client') return;
  const record = captureRecord(capture);
  const index = record.config.blendables.findIndex((blend) => blend.id === id);
  if (index >= 0) record.config.blendables.splice(index, 1);
  captureParam(capture, `blend.${String(id)}.weight`, 0);
}
