import { activeRuntime } from '../../../runtime';
import { defineActor, markPremadeActor } from '../../registry';
import { box } from '../../components';
import { interactable, type InteractableProps } from './interactable';
import { seatOf, services } from './services';
import { actorAsset } from './visual';
import { setYaw } from '../../../facing';
import type { ActorHandle } from '../../types';
import type { GameContext } from '../../../defineGame';

/**
 * Sliding or yaw-rotating door data. Offset is world-relative to the closed spawn transform; a nonzero openYaw selects rotation instead.
 *
 * @example const props: Partial<DoorProps> = {openOffset: [2,0,0], lockedBy: 'key', consumeKey: true};
 */
export interface DoorProps extends InteractableProps {
  openOffset: [number, number, number];
  openYaw: number;
  seconds: number;
  lockedBy: string;
  consumeKey: boolean;
  autoCloseSeconds: number;
  startOpen: boolean;
}
interface DoorState {
  home: { x: number; y: number; z: number };
  yaw: number;
  fraction: number;
  open: boolean;
  close: number;
}
const position = { x: 0, y: 0, z: 0 };
/**
 * Interactable kinematic door. A successful unlock remains unlocked, including after auto-close.
 *
 * @example spawnActor(ctx, Door, {position: {x: 0,y: 1,z: 4}, props: {openYaw: 90, seconds: 1}});
 */
export const Door = defineActor<DoorProps>('Door', {
  description: 'Interactable kinematic door.',
  category: 'Gameplay',
  tags: ['gameable:door'],
  propsMeta: {
    prompt: {
      description: 'HUD prompt for the nearest eligible interaction.',
    },
    range: {
      description: 'Planar reach and maximum vertical separation in metres.',
      unit: 'metres',
      min: 0,
    },
    facingDegrees: {
      description: 'Maximum angle from camera forward, degrees.',
      unit: 'degrees',
      min: 0,
      max: 180,
    },
    action: {
      description: 'Input action/key; E also accepts Tap.',
    },
    once: {
      description: 'Allow interaction once per player; normally leave false so it can toggle.',
    },
    enabled: {
      description: 'Whether the actor can apply its behaviour.',
    },
    asset: {
      description: 'Manifest mesh id; empty means no mesh.',
    },
    openOffset: {
      type: 'vec3',
      description: 'World-relative slide offset from the closed spawn position.',
      unit: 'metres',
    },
    openYaw: {
      description: 'Degrees to rotate instead of sliding when nonzero.',
      unit: 'degrees',
    },
    seconds: {
      description: 'Duration in seconds.',
      unit: 'seconds',
      min: 0,
    },
    lockedBy: {
      description: 'Inventory item required; empty means unlocked. Cleared on successful unlock.',
    },
    consumeKey: {
      description: 'Remove one required item when unlocking.',
    },
    autoCloseSeconds: {
      description: 'Wait after opening before closing; zero disables automatic close.',
      unit: 'seconds',
      min: 0,
    },
    startOpen: {
      description: 'Start at the open pose.',
    },
  },
  events: [
    {
      name: 'onInteract',
      description: 'Called when an eligible player activates the interaction.',
    },
  ],
  components: { root: box([0.5, 1, 0.15], { body: 'kinematic' }), interaction: interactable() },
  props: {
    prompt: 'E: open door',
    range: 2,
    facingDegrees: 75,
    action: 'E',
    once: false,
    enabled: true,
    asset: '',
    openOffset: [0, 2, 0],
    openYaw: 0,
    seconds: 1,
    lockedBy: '',
    consumeKey: false,
    autoCloseSeconds: 0,
    startOpen: false,
  },
  restoreState() {
    services(activeRuntime());
  },
  construct(self, ctx) {
    services(ctx);
    actorAsset(self, ctx, self.props.asset ?? '');
    const q = self.rotation;
    self.state.door = {
      home: { ...self.position },
      yaw: Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.z * q.z)),
      fraction: self.props.startOpen ? 1 : 0,
      open: self.props.startOpen,
      close: self.props.startOpen ? Math.round(self.props.autoCloseSeconds / ctx.dt) : 0,
    } satisfies DoorState;
    pose(self, ctx);
  },
  onInteract(self, who, ctx) {
    const seat = seatOf(ctx, who),
      p = self.props,
      s = self.state.door as DoorState,
      bag = services(ctx).inventory;
    if (seat < 0) return;
    if (p.lockedBy) {
      if (!bag?.has(seat, p.lockedBy)) return;
      if (p.consumeKey) bag.remove(seat, p.lockedBy);
      p.lockedBy = '';
    }
    s.open = !s.open;
    s.close = 0;
  },
  tick(self, ctx) {
    const p = self.props,
      s = self.state.door as DoorState,
      before = s.fraction;
    if (s.open && s.fraction === 1 && s.close > 0 && --s.close === 0) s.open = false;
    const step = p.seconds > 0 ? ctx.dt / p.seconds : 1;
    s.fraction = Math.max(0, Math.min(1, s.fraction + (s.open ? step : -step)));
    if (s.fraction !== before) pose(self, ctx);
    if (s.open && s.fraction === 1 && before !== 1 && p.autoCloseSeconds > 0)
      s.close = Math.max(1, Math.round(p.autoCloseSeconds / ctx.dt));
  },
});
/**
 * Synchronize render and kinematic root using the public handle API.
 *
 * @param self Actor instance.
 * @param ctx Current guest context.
 */
function pose(self: ActorHandle<DoorProps>, ctx: GameContext): void {
  const s = self.state.door as DoorState,
    p = self.props;
  position.x = s.home.x + p.openOffset[0] * (p.openYaw ? 0 : s.fraction);
  position.y = s.home.y + p.openOffset[1] * (p.openYaw ? 0 : s.fraction);
  position.z = s.home.z + p.openOffset[2] * (p.openYaw ? 0 : s.fraction);
  setYaw(self.entity, s.yaw + ((p.openYaw * Math.PI) / 180) * s.fraction);
  self.setPosition(ctx, position);
}

markPremadeActor(Door);
