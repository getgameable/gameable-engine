import type { ActorHandle, ActorSpec } from '../../../types';
import type { GameContext } from '../../../../defineGame';
import { activeRuntime } from '../../../../runtime';
import { services, seatOf } from '../services';
import { interactionNotice } from '../interactable';
import { isSignalOn, setSignal } from '../doors/signals';
import { paintSwitch, poseLever } from './switchLook';
import type { LeverProps } from './Lever';

interface LeverState {
  fraction: number;
  used: boolean;
  wait: number;
  lastToggle: number;
  who: number;
  audio: { entity: number };
}

function state(self: ActorHandle): LeverState {
  return self.state.lever as LeverState;
}

function switchTo(self: ActorHandle<LeverProps>, on: boolean, who: number, ctx: GameContext): void {
  const s = state(self);
  setSignal(self, on);
  s.wait = on ? self.props.resetSeconds : 0;
  if (on) s.used = true;
  if (self.props.switchSound) ctx.audio.play(self.props.switchSound, s.audio);
  self.class.spec.onSwitched?.(self, on, who, ctx);
}

/**
 * Lever interaction, animation and serialized timer state.
 *
 * @example const spec = { ...leverHooks, components: { root: scene() } };
 */
export const leverHooks: Required<
  Pick<
    ActorSpec<LeverProps>,
    'construct' | 'restoreState' | 'interactPrompt' | 'onInteract' | 'tick'
  >
> = {
  construct(self, ctx) {
    services(ctx);
    self.state.lever = {
      fraction: self.props.startOn ? 1 : 0,
      used: self.props.startOn,
      wait: self.props.startOn ? self.props.resetSeconds : 0,
      lastToggle: -1,
      who: 0,
      audio: { entity: self.entity },
    } satisfies LeverState;
    setSignal(self, self.props.startOn);
    paintSwitch(self, 'base');
    paintSwitch(self, 'handle');
    poseLever(self, state(self).fraction);
  },
  restoreState() {
    services(activeRuntime());
  },
  interactPrompt(self, seat, ctx) {
    const p = self.props;
    if (p.once && state(self).used) return null;
    if (p.lockedBy && !services(ctx).inventory?.has(seat, p.lockedBy)) return p.lockedPrompt;
    return isSignalOn(self) ? p.offPrompt : p.onPrompt;
  },
  onInteract(self, who, ctx) {
    const p = self.props,
      s = state(self),
      seat = seatOf(ctx, who);
    if (seat < 0 || !p.enabled || (p.once && s.used) || s.lastToggle === ctx.frame) return;
    if (p.lockedBy) {
      const bag = services(ctx).inventory;
      if (!bag?.has(seat, p.lockedBy)) {
        interactionNotice(ctx, seat, p.lockedMessage);
        return;
      }
      if (p.consumeKey) bag.remove(seat, p.lockedBy);
      self.props.lockedBy = '';
    }
    s.lastToggle = ctx.frame;
    s.who = who;
    switchTo(self, !isSignalOn(self), who, ctx);
  },
  tick(self, ctx) {
    const p = self.props,
      s = state(self);
    // Generic interaction marks every attempt used, even a rejected locked attempt.
    // Only a successful flip consumes this lever's one use.
    (self.state.interactable as { used: boolean }).used = s.used;
    if (!p.enabled) return;
    if (isSignalOn(self) && s.wait > 0 && s.lastToggle !== ctx.frame) {
      s.wait = Math.max(0, s.wait - ctx.dt);
      if (s.wait <= 1e-9) switchTo(self, false, s.who, ctx);
    }
    const before = s.fraction,
      step = p.seconds > 0 ? ctx.dt / p.seconds : 1;
    s.fraction = Math.max(0, Math.min(1, before + (isSignalOn(self) ? step : -step)));
    if (s.fraction < 1e-9) s.fraction = 0;
    if (s.fraction > 1 - 1e-9) s.fraction = 1;
    if (s.fraction !== before) poseLever(self, s.fraction);
  },
};
