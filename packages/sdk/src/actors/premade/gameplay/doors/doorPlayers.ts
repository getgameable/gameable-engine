import { Transform as T } from '../../../../ecs';
import type { ActorHandle } from '../../../types';
import type { GameContext } from '../../../../defineGame';
import { kitState, type DoorCoreProps } from './doorState';
import { services } from '../services';
import { interactionNotice } from '../interactable';
import { unlockDoor } from './doorApi';

/**
 * Track segment crossings inside the closed doorway rectangle.
 *
 * @param self Kit door instance.
 * @param ctx Current guest context.
 * @param passed Whether to emit doorway crossing hooks (false for floor hatches).
 * @param automatic Check nearby keys and emit locked feedback once per entry.
 * @param passesClosed Also emit crossings while closed (LevelDoor opt-in).
 * @returns Whether an eligible player is within proximity range.
 * @example trackDoorPlayers(self, ctx);
 */
export function trackDoorPlayers(
  self: ActorHandle<DoorCoreProps>,
  ctx: GameContext,
  passed = true,
  automatic = false,
  passesClosed = false,
): boolean {
  const s = kitState(self);
  let nearby = false;
  for (let seat = 0; seat < s.crossings.length; seat++) {
    const e = seat === 0 && ctx.player ? ctx.player : (ctx.players.get(seat)?.entity ?? 0);
    const prev = s.crossings[seat];
    if (!e) {
      prev.seen = false;
      prev.inRange = false;
      continue;
    }
    const dx = T.x[e] - s.home.x,
      dy = T.y[e] - s.home.y,
      dz = T.z[e] - s.home.z;
    const x = dx * s.xAxis.x + dy * s.xAxis.y + dz * s.xAxis.z;
    const y = dx * s.yAxis.x + dy * s.yAxis.y + dz * s.yAxis.z;
    const z = dx * s.normal.x + dy * s.normal.y + dz * s.normal.z;
    const inRange =
      dx * dx + dz * dz <= self.props.range * self.props.range && Math.abs(dy) <= self.props.range;
    if (inRange) {
      if (
        automatic &&
        self.props.enabled &&
        self.props.toggledBy === 'proximity' &&
        self.props.lockedBy
      ) {
        const bag = services(ctx).inventory;
        if (bag?.has(seat, self.props.lockedBy)) {
          if (self.props.consumeKey) bag.remove(seat, self.props.lockedBy);
          unlockDoor(self);
          self.class.spec.onUnlocked?.(self, e, ctx);
          nearby = true;
        } else if (!prev.inRange || prev.entity !== e) {
          if (self.props.lockedSound) ctx.audio.play(self.props.lockedSound, s.audio);
          interactionNotice(ctx, seat, self.props.lockedMessage);
          self.class.spec.onLocked?.(self, e, ctx);
        }
      } else nearby = true;
    }
    if (automatic) prev.inRange = inRange;
    if (
      passed &&
      prev.seen &&
      prev.entity === e &&
      z !== 0 &&
      prev.z * z < 0 &&
      (s.phase !== 'closed' || passesClosed)
    ) {
      const t = prev.z / (prev.z - z);
      if (
        Math.abs(prev.x + (x - prev.x) * t) <= self.props.width / 2 &&
        Math.abs(prev.y + (y - prev.y) * t) <= self.props.height / 2
      )
        self.class.spec.onPassed?.(self, e, ctx);
    }
    // Keep the last nonzero side when a sample lands exactly on the plane.
    if (z !== 0 || !prev.seen || prev.entity !== e) {
      prev.x = x;
      prev.y = y;
      prev.z = z;
    }
    prev.entity = e;
    prev.seen = true;
  }
  return nearby;
}
