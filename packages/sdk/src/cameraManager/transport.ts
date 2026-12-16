import { actorState } from '../actors/state';
import { seatOf } from '../actors/framework/possession';
import { requireRuntime } from '../state';
import type { makeManagerState } from './state';

const sent = new WeakSet();
/**
 * Merge optional seat-tagged fades into existing UI JSON. Old hosts ignore the field;
 * old guests omit it. Runs at serialization, outside camera evaluation.
 *
 * @param json
 * @example output.ui = cameraEffectsUi(output.ui);
 */
export function cameraEffectsUi(json: string | undefined): string | undefined {
  const state = actorState(false),
    rt = requireRuntime();
  let enabled = false;
  if (state)
    for (const controller of state.list) {
      const data = controller.state['camera:manager'] as
        ReturnType<typeof makeManagerState> | undefined;
      if (controller.alive && data?.fade.enabled) {
        enabled = true;
        break;
      }
    }
  if (!enabled && !sent.has(rt)) return json;
  sent.add(rt);
  const fades: { seat: number; r: number; g: number; b: number; alpha: number }[] = [];
  if (state)
    for (const controller of state.list) {
      const data = controller.state['camera:manager'] as
        ReturnType<typeof makeManagerState> | undefined;
      if (!controller.alive || !data?.fade.enabled || seatOf(controller) < 0) continue;
      const fade = data.fade;
      fades.push({
        seat: seatOf(controller),
        r: Math.fround(fade.color.x),
        g: Math.fround(fade.color.y),
        b: Math.fround(fade.color.z),
        alpha: Math.fround(fade.amount),
      });
    }
  const model = json ? (JSON.parse(json) as Record<string, unknown>) : {};
  model.cameraFades = fades;
  return JSON.stringify(model);
}
