import { Transform } from '../../../../ecs';
import { activeRuntime } from '../../../../runtime';
import type { GameContext } from '../../../../defineGame';
import type { ActorHandle, ActorSpec } from '../../../types';
import { actors } from '../../../query';
import { interactionNotice } from '../interactable';
import { services, seatOf } from '../services';
import { kitState, type DoorCoreProps, type DoorRuntime } from './doorState';
import { openDoor, closeDoor, unlockDoor, prepareDoorStatus } from './doorApi';
import { isSignalOn } from './signals';
import { trackDoorPlayers } from './doorPlayers';

type Pose<P extends DoorCoreProps> = (
  self: ActorHandle<P>,
  ctx: GameContext,
  fraction: number,
) => void;
/**
 * Shared state machine and interaction hooks.
 *
 * @param pose Allocation-free panel pose callback.
 * @param options Opt into automatic proximity handling or disable floor hatch crossings.
 * @returns Shared construction, restore, interaction and tick hooks.
 * @example const hooks = doorCore(pose);
 */
export function doorCore<P extends DoorCoreProps>(
  pose: Pose<P>,
  options: {
    automatic?: boolean;
    floorHatch?: boolean;
    passesClosed?: (self: ActorHandle<P>) => boolean;
  } = {},
): Required<
  Pick<ActorSpec<P>, 'construct' | 'restoreState' | 'interactPrompt' | 'onInteract' | 'tick'>
> {
  return {
    restoreState(self) {
      services(activeRuntime());
      prepareDoorStatus(self);
    },
    construct(self, ctx) {
      services(ctx);
      const q = self.rotation;
      const x = q.x,
        y = q.y,
        z = q.z,
        w = q.w;
      const s: DoorRuntime = {
        home: { ...self.position },
        rotation: { ...q },
        xAxis: { x: 1 - 2 * (y * y + z * z), y: 2 * (x * y + w * z), z: 2 * (x * z - w * y) },
        yAxis: { x: 2 * (x * y - w * z), y: 1 - 2 * (x * x + z * z), z: 2 * (y * z + w * x) },
        normal: { x: 2 * (x * z + w * y), y: 2 * (y * z - w * x), z: 1 - 2 * (x * x + y * y) },
        phase: self.props.startOpen ? 'open' : 'closed',
        fraction: self.props.startOpen ? 1 : 0,
        locked: !!self.props.lockedBy,
        target: self.props.startOpen,
        opened: self.props.startOpen,
        wait: self.props.startOpen ? self.props.autoCloseSeconds : 0,
        lastToggle: -1,
        direction: 1,
        crossings: Array.from({ length: activeRuntime().net.maxPlayers + 1 }, () => ({
          entity: 0,
          x: 0,
          y: 0,
          z: 0,
          seen: false,
          inRange: false,
        })),
        audio: { entity: self.entity },
      };
      self.state.doorKit = s;
      prepareDoorStatus(self);
      pose(self, ctx, s.fraction);
      trackDoorPlayers(self, ctx, !options.floorHatch, false, !!options.passesClosed?.(self));
    },
    interactPrompt(self, seat, ctx) {
      const p = self.props,
        s = kitState(self);
      if (p.toggledBy !== 'interact' || (p.stayOpen && s.opened)) return null;
      if (p.lockedBy && !services(ctx).inventory?.has(seat, p.lockedBy)) return p.lockedPrompt;
      return s.target ? p.closePrompt : p.openPrompt;
    },
    onInteract(self, who, ctx) {
      const p = self.props,
        s = kitState(self),
        seat = seatOf(ctx, who);
      if (seat < 0 || !p.enabled || p.toggledBy !== 'interact' || (p.stayOpen && s.opened)) return;
      // Multiple players may receive locked feedback, but only one may toggle.
      if (s.lastToggle === ctx.frame) return;
      const opening = !s.target || !!p.lockedBy;
      if (p.lockedBy) {
        const bag = services(ctx).inventory;
        if (!bag?.has(seat, p.lockedBy)) {
          if (p.lockedSound) ctx.audio.play(p.lockedSound, s.audio);
          interactionNotice(ctx, seat, p.lockedMessage);
          self.class.spec.onLocked?.(self, who, ctx);
          return;
        }
        if (p.consumeKey) bag.remove(seat, p.lockedBy);
        unlockDoor(self);
        s.lastToggle = ctx.frame;
        self.class.spec.onUnlocked?.(self, who, ctx);
      }
      s.lastToggle = ctx.frame;
      if (!opening) closeDoor(ctx, self);
      else {
        openDoor(ctx, self);
        const hinge = self.props as P & { hinge?: string; swingAway?: boolean };
        if (hinge.swingAway && s.fraction === 0) {
          const z =
            (Transform.x[who] - s.home.x) * s.normal.x +
            (Transform.y[who] - s.home.y) * s.normal.y +
            (Transform.z[who] - s.home.z) * s.normal.z;
          // A left hinge's positive swing moves the centre toward local -Z.
          s.direction = (z >= 0 ? 1 : -1) * (hinge.hinge === 'right' ? -1 : 1);
        }
      }
    },
    tick(self, ctx) {
      const p = self.props,
        s = kitState(self);
      s.locked = !!p.lockedBy;
      const nearby = trackDoorPlayers(
        self,
        ctx,
        !options.floorHatch,
        !!options.automatic,
        !!options.passesClosed?.(self),
      );
      if (!p.enabled) return;
      if (p.toggledBy !== 'interact') {
        let on = nearby;
        if (p.toggledBy === 'signal') {
          on = p.opensWhen.length > 0;
          for (let i = 0; i < p.opensWhen.length; i++)
            if (!isSignalOn(actors.named(p.opensWhen[i]))) {
              on = false;
              break;
            }
        }
        if (options.automatic && p.toggledBy === 'proximity') {
          if (!on && s.wait > 0) {
            s.wait = Math.max(0, s.wait - ctx.dt);
            on = s.wait > 1e-9;
          }
        }
        if (on) {
          openDoor(ctx, self);
          if (options.automatic && nearby && p.toggledBy === 'proximity')
            s.wait = Math.max(0, (p as P & { holdSeconds: number }).holdSeconds);
        } else closeDoor(ctx, self);
      } else if (s.phase === 'open' && s.wait > 0) {
        s.wait = Math.max(0, s.wait - ctx.dt);
        if (s.wait <= 1e-9) closeDoor(ctx, self);
      }
      const before = s.fraction;
      const step = p.seconds > 0 ? ctx.dt / p.seconds : 1;
      s.fraction = Math.max(0, Math.min(1, before + (s.target ? step : -step)));
      if (s.fraction < 1e-9) s.fraction = 0;
      if (s.fraction > 1 - 1e-9) s.fraction = 1;
      if (before !== s.fraction) pose(self, ctx, s.fraction);
      if (s.target && s.fraction === 1 && s.phase !== 'open') {
        s.phase = 'open';
        if (!options.automatic || p.toggledBy !== 'proximity') s.wait = p.autoCloseSeconds;
        self.class.spec.onOpened?.(self, ctx);
      } else if (!s.target && s.fraction === 0 && s.phase !== 'closed') {
        s.phase = 'closed';
        self.class.spec.onClosed?.(self, ctx);
      }
    },
  };
}
