import type { ActorComponent } from '../../components';
import type { ActorHandle } from '../../types';

/** Sprint energy tuning, in units and seconds. @example const tuning: StaminaOptions = { maximum: 5, drain: 1, regen: 0.5 }; */
export interface StaminaOptions {
  maximum?: number;
  drain?: number;
  regen?: number;
  recoveryDelay?: number;
}
/** Serializable component state; set requested while moving. @example const energy: StaminaState = { value: 5, maximum: 5, requested: false, active: false, exhausted: false, delay: 0 }; */
export interface StaminaState {
  value: number;
  maximum: number;
  requested: boolean;
  active: boolean;
  exhausted: boolean;
  delay: number;
}
/** Read a stamina component without allocating. @example const energy = staminaOf(hero); */
export function staminaOf(actor: ActorHandle, name = 'stamina'): StaminaState {
  return actor.state[name] as StaminaState;
}
/**
 * Drain while requested; recover slowly after a delay. Exhaustion locks sprint until full.
 * Requests are sampled on the next component step. State survives actor snapshots.
 *
 * @example const components = { root: scene(), stamina: stamina({ maximum: 5 }) };
 */
export function stamina(options: StaminaOptions = {}): ActorComponent {
  const maximum = options.maximum ?? 5;
  const drain = options.drain ?? 1;
  const regen = options.regen ?? 0.5;
  const recoveryDelay = options.recoveryDelay ?? 1;
  if (
    !Number.isFinite(maximum) ||
    maximum <= 0 ||
    !Number.isFinite(drain) ||
    drain < 0 ||
    !Number.isFinite(regen) ||
    regen < 0 ||
    !Number.isFinite(recoveryDelay) ||
    recoveryDelay < 0
  )
    throw new Error('Invalid stamina tuning');
  return {
    kind: 'scene',
    create(self, _ctx, name) {
      self.state[name] = {
        value: maximum,
        maximum,
        requested: false,
        active: false,
        exhausted: false,
        delay: 0,
      } satisfies StaminaState;
    },
    step(self, ctx, name) {
      const s = staminaOf(self, name);
      s.active = s.requested && !s.exhausted && s.value > 0;
      if (s.active) {
        s.value = Math.max(0, s.value - drain * ctx.dt);
        s.delay = recoveryDelay;
        if (s.value <= 1e-9) {
          s.value = 0;
          s.exhausted = true;
          s.active = false;
        }
      } else {
        const recovering = Math.max(0, ctx.dt - s.delay);
        s.delay = Math.max(0, s.delay - ctx.dt);
        s.value = Math.min(maximum, s.value + regen * recovering);
        if (s.value >= maximum - 1e-9) {
          s.value = maximum;
          s.exhausted = false;
        }
      }
    },
  };
}
