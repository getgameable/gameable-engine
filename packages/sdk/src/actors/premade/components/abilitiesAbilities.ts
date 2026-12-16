import type { ActorHandle } from '../../types';
import type { AbilitySlot } from './abilitiesTypes';
import { registry } from './abilitiesRegistry';
import { state, writable, config, requireRuntimeContext } from './abilitiesState';
import { attribute, current, clamp } from './abilitiesAttributes';
import { allowed } from './abilitiesTags';
/**
 * Grant a registered ability once; false means client or capacity rejection.
 *
 * @param actor Owning actor handle.
 * @param id Registered effect or ability id.
 * @returns Whether the ability is granted.
 * @example grantAbility(hero, 'jump');
 */
export function grantAbility(actor: ActorHandle, id: string): boolean {
  if (!writable(actor)) return false;
  const def = registry().abilities.get(id);
  if (!def) throw new Error(`Unknown ability: ${id}`);
  const s = state(actor);
  attribute(s, def.cost.attribute);
  for (let i = 0; i < s.abilities.length; i++) if (s.abilities[i].id === id) return true;
  for (let i = 0; i < s.abilities.length; i++) {
    const slot = s.abilities[i];
    if (slot.definition) continue;
    slot.id = id;
    slot.event.id = id;
    slot.definition = def;
    return true;
  }
  return false;
}

/**
 * Find a granted ability.
 *
 * @param actor Owning actor handle.
 * @param id Registered effect or ability id.
 * @returns The granted slot, or undefined.
 */
function ability(actor: ActorHandle, id: string): AbilitySlot | undefined {
  const slots = state(actor).abilities;
  for (let i = 0; i < slots.length; i++)
    if (slots[i].definition && slots[i].id === id) return slots[i];
  return undefined;
}

/**
 * Stable failure reasons for UI and replay event consumers.
 *
 * @param actor Owning actor handle.
 * @param slot Preallocated active slot.
 * @returns An empty string on success, otherwise a stable failure reason.
 */
function failure(actor: ActorHandle, slot: AbilitySlot | undefined): string {
  if (!actor.alive) return 'dead';
  if (!slot?.definition) return 'notGranted';
  if (slot.active) return 'active';
  if (slot.cooldown > 1e-9) return 'cooldown';
  if (!allowed(actor, slot.definition)) return 'tags';
  const cost = slot.definition.cost,
    s = state(actor),
    a = attribute(s, cost.attribute);
  if (current(s, a) - (a.min ?? 0) < cost.amount || a.base - (a.min ?? 0) < cost.amount)
    return 'cost';
  return '';
}

/**
 * Query cost, cooldown, lifetime and tag gates without mutating state.
 *
 * @param actor Owning actor handle.
 * @param id Registered effect or ability id.
 * @returns Whether activation would succeed.
 * @example if (canActivate(hero, 'jump')) activateAbility(hero, 'jump');
 */
export function canActivate(actor: ActorHandle, id: string): boolean {
  return failure(actor, ability(actor, id)) === '';
}

/**
 * Spend base cost and activate; failure emits a reason, clients cannot mutate.
 *
 * @param actor Owning actor handle.
 * @param id Registered effect or ability id.
 * @returns Whether activation succeeded.
 * @example const jumped = activateAbility(hero, 'jump');
 */
export function activateAbility(actor: ActorHandle, id: string): boolean {
  if (!writable(actor)) return false;
  const slot = ability(actor, id),
    reason = failure(actor, slot),
    s = state(actor),
    opts = config(actor),
    ctx = requireRuntimeContext();
  if (reason || !slot?.definition) {
    s.failed.id = id;
    s.failed.reason = reason;
    opts.onAbilityFailed?.(actor, s.failed, ctx);
    return false;
  }
  const def = slot.definition,
    a = attribute(s, def.cost.attribute);
  a.base = clamp(a, a.base - def.cost.amount);
  slot.cooldown = def.cooldown;
  slot.remaining = def.duration ?? 0;
  slot.active = slot.remaining > 0;
  opts.onAbilityActivated?.(actor, slot.event, ctx);
  if (!slot.active) opts.onAbilityEnded?.(actor, slot.event, ctx);
  return true;
}

/**
 * Read simulated seconds until the ability cooldown completes; ungranted returns zero.
 *
 * @param actor Owning actor handle.
 * @param id Registered effect or ability id.
 * @returns Remaining simulated seconds, or zero if ungranted.
 * @example const seconds = abilityCooldownRemaining(hero, 'jump');
 */
export function abilityCooldownRemaining(actor: ActorHandle, id: string): number {
  return ability(actor, id)?.cooldown ?? 0;
}
