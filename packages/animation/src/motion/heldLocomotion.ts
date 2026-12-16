import { LOCOMOTION_CLIP_NAMES as NAMES } from '../locomotionNames';
import type { MotionTable } from './motionData';
import type { MotionFrame } from './motionLayer';

/**
 * Cursor owned by one motion layer, allocated with the layer.
 *
 * @example const held: HeldLocomotion = { at: -1, stretch: -1, rate: 1 };
 */
export interface HeldLocomotion {
  at: number;
  stretch: number;
  rate: number;
}

/**
 * A controller owns the facing: loop a steady take without letting its root turn the body.
 * Prefer the set's backward/sideways take; reverse a forward stride for a backward fallback.
 * The ordinary motion search remains unchanged when no facing is supplied.
 *
 * @param table Motion set read on this rig.
 * @param frame Controller velocity and held facing.
 * @param held Reusable playback cursor.
 * @example stepHeldLocomotion(table, frame, held);
 */
export function stepHeldLocomotion(
  table: MotionTable,
  frame: MotionFrame,
  held: HeldLocomotion,
): void {
  const yaw = frame.facing ?? frame.yaw;
  const forward = frame.vx * Math.sin(yaw) + frame.vz * Math.cos(yaw);
  const side = frame.vx * Math.cos(yaw) - frame.vz * Math.sin(yaw);
  const speed = Math.hypot(frame.vx, frame.vz);
  if (speed < 0.01) {
    held.stretch = -1;
    held.rate = 0;
    if (table.gaits.stands.length === 0) {
      held.at = -1;
      return;
    }
    const stand = table.gaits.stands[0];
    const span = Math.max(1, stand.last - stand.first);
    held.at =
      stand.first +
      ((Math.max(stand.first, held.at) - stand.first + frame.dt * table.data.fps) % span);
    return;
  }
  const backward = forward < -speed * 0.5;
  const sideways = Math.abs(side) > Math.abs(forward);
  const preferred = backward
    ? NAMES.jogBack
    : sideways
      ? side > 0
        ? NAMES.strafeLeft
        : NAMES.strafeRight
      : '';
  let best = -1,
    cost = Infinity,
    dedicated = false;
  const stretches = table.gaits.stretches;
  for (let i = 0; i < stretches.length; i++) {
    const stretch = stretches[i];
    const name = table.data.takes[stretch.take].name;
    const matches = preferred !== '' && name === preferred;
    const directional =
      name === NAMES.jogBack || name === NAMES.strafeLeft || name === NAMES.strafeRight;
    if (directional && !matches) continue;
    const next =
      Math.abs(Math.log(Math.max(0.01, speed) / Math.max(0.01, stretch.pace))) +
      (preferred && !matches ? 100 : 0);
    if (next < cost) {
      best = i;
      cost = next;
      dedicated = matches;
    }
  }
  if (best < 0) {
    held.at = -1;
    held.stretch = -1;
    return;
  }
  const stretch = stretches[best];
  const from = stretch.from >= 0 ? stretch.from : stretch.first;
  const to = stretch.to > from ? stretch.to : stretch.last;
  const span = Math.max(1, to - from);
  held.rate = (speed / Math.max(0.01, stretch.pace)) * (backward && !dedicated ? -1 : 1);
  if (held.stretch !== best || held.at < from || held.at >= to) held.at = from;
  held.stretch = best;
  const phase = held.at - from + Math.max(0, frame.dt) * table.data.fps * held.rate;
  held.at = from + (((phase % span) + span) % span);
}
