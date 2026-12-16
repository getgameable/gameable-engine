import type { GameContext } from '../../../defineGame';
import type { ActorHandle } from '../../types';
import type { EffectSlot } from './abilitiesTypes';
import { registry } from './abilitiesRegistry';
import { state, writable, config, requireRuntimeContext } from './abilitiesState';
import { attribute, instant } from './abilitiesAttributes';
import { allowed } from './abilitiesTags';
/**
 * Apply an effect; false means gating, duplicate or capacity rejection. Source is saved as its root entity.
 *
 * @param actor Owning actor handle.
 * @param id Registered effect or ability id.
 * @param source Optional actor responsible for application.
 * @returns Whether the effect was applied or refreshed.
 * @example applyEffect(hero, 'heal', healer);
 */
export function applyEffect(actor: ActorHandle, id: string, source?: ActorHandle): boolean {
  if (!writable(actor)) return false;
  const def = registry().effects.get(id);
  if (!def) throw new Error(`Unknown effect: ${id}`);
  if (!allowed(actor, def)) return false;
  const s = state(actor);
  for (let i = 0; i < def.modifiers.length; i++) attribute(s, def.modifiers[i].attribute);
  let free: EffectSlot | undefined,
    existing: EffectSlot | undefined,
    count = 0;
  for (let i = 0; i < s.effects.length; i++) {
    const slot = s.effects[i];
    if (!slot.active && !free) free = slot;
    if (slot.active && slot.id === id) {
      existing = slot;
      count++;
    }
  }
  if (existing && (def.stacking ?? 'none') === 'none') return false;
  if (def.stacking === 'stack' && count >= (def.maxStacks ?? 1)) return false;
  const slot = def.stacking === 'refresh' && existing ? existing : free;
  if (!slot) return false;
  slot.id = id;
  slot.source = source?.entity ?? 0;
  slot.definition = def;
  slot.event.id = id;
  slot.event.source = slot.source;
  slot.remaining = typeof def.duration === 'number' ? def.duration : 0;
  slot.pulse = def.period ?? 0;
  slot.sequence = ++s.sequence;
  slot.active = def.duration !== 'instant';
  if (!slot.active) instant(s, def);
  config(actor).onEffectApplied?.(actor, slot.event, requireRuntimeContext());
  return true;
}

/**
 * Remove every stack with this id and emit one expiry per stack.
 *
 * @param actor Owning actor handle.
 * @param id Registered effect or ability id.
 * @example removeEffect(hero, 'armor');
 */
export function removeEffect(actor: ActorHandle, id: string): void {
  if (!writable(actor)) return;
  const s = state(actor),
    ctx = requireRuntimeContext();
  for (let i = 0; i < s.effects.length; i++) {
    const slot = s.effects[i];
    if (slot.active && slot.id === id) expire(actor, slot, ctx);
  }
}

/**
 * Test for at least one active effect stack.
 *
 * @param actor Owning actor handle.
 * @param id Registered effect or ability id.
 * @returns Whether any stack is active.
 * @example const armored = hasEffect(hero, 'armor');
 */
export function hasEffect(actor: ActorHandle, id: string): boolean {
  const slots = state(actor).effects;
  for (let i = 0; i < slots.length; i++) if (slots[i].active && slots[i].id === id) return true;
  return false;
}

/**
 * End a single effect after releasing its modifiers and tags.
 *
 * @param actor Owning actor handle.
 * @param slot Preallocated active slot.
 * @param ctx Current fixed-step context.
 * @internal
 * @example expire(hero, slot, ctx);
 */
export function expire(actor: ActorHandle, slot: EffectSlot, ctx: GameContext): void {
  slot.active = false;
  config(actor).onEffectExpired?.(actor, slot.event, ctx);
}
