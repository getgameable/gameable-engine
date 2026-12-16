/** Canonical look deltas shared by page prediction and the authority. */
import { TOUCH_PAD_INDEX } from '@gameable/sdk/keycodes';
import type { InputSnapshot } from '@gameable/wasm-host';

/**
 * Convert the page's pointer motion to effective, wire-sized look motion.
 * RoomInputs reads incoming deltas as locked mouse motion. Apply the page's
 * look gate and touch gain before sending, and give prediction the same values.
 * Only the loop's copied snapshot is changed; the host input stays untouched.
 *
 * @param snapshot The loop's owned input snapshot, before send and encode.
 * @example
 * ```ts
 * import { createInputSnapshot } from 'gameable/host';
 * const snapshot = createInputSnapshot();
 * snapshot.mouse.locked = true;
 * snapshot.mouse.dx = 12.5;
 * prepareLookInput(snapshot); // dx is 13 on both prediction and the wire
 * ```
 */
export function prepareLookInput(snapshot: InputSnapshot): void {
  const mouse = snapshot.mouse;
  let gain = mouse.locked ? 1 : 0;
  const pads = snapshot.gamepads;
  if (!mouse.locked && (mouse.buttons & 1) !== 0 && pads !== undefined) {
    for (let i = 0; i < pads.length; i += 1) {
      const pad = pads[i];
      // Same gain as the SDK's lookGain; the canonical snapshot bypasses it.
      if (pad.index === TOUCH_PAD_INDEX && pad.connected) gain = 1.75;
    }
  }
  mouse.dx = wireDelta(mouse.dx * gain);
  mouse.dy = wireDelta(mouse.dy * gain);
  // Active touch look has already received its gain. Do not apply it twice.
  if (gain > 0) mouse.locked = true;
}

/**
 * @param value Effective pointer delta.
 * @returns Exactly the i16 value InputCodec sends, including non-finite handling.
 */
function wireDelta(value: number): number {
  return Number.isFinite(value) ? Math.max(-32768, Math.min(32767, Math.round(value))) : 0;
}
