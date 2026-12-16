import type { ActorHandle } from '../../types';
import type { Attribute, State, EffectDefinition } from './abilitiesTypes';
import { state, writable, invalid } from './abilitiesState';
/**
 * Find a declared attribute.
 *
 * @param s JSON-safe component state.
 * @param name Declared attribute name.
 * @returns The declared attribute record.
 * @internal
 * @example const health = attribute(state(hero), 'health');
 */
export function attribute(s: State, name: string): Attribute {
  for (let i = 0; i < s.attributes.length; i++)
    if (s.attributes[i].name === name) return s.attributes[i];
  throw new Error(`Unknown attribute: ${name}`);
}

/**
 * Clamp a value to authored bounds.
 *
 * @param a Attribute record and clamp bounds.
 * @param value Proposed numeric value.
 * @returns The value within the attribute bounds.
 * @internal
 * @example const bounded = clamp(attribute(state(hero), 'health'), 50);
 */
export function clamp(a: Attribute, value: number): number {
  return Math.max(a.min ?? -Infinity, Math.min(a.max ?? Infinity, value));
}

/**
 * Evaluate add then multiply then latest-applied override, and finally clamp.
 *
 * @param s JSON-safe component state.
 * @param a Attribute record and clamp bounds.
 * @returns The modified and clamped value.
 * @internal
 * @example const health = current(state(hero), attribute(state(hero), 'health'));
 */
export function current(s: State, a: Attribute): number {
  let value = a.base,
    sequence = -1,
    override = 0;
  for (let op = 0; op < 3; op++)
    for (let i = 0; i < s.effects.length; i++) {
      const slot = s.effects[i],
        def = slot.definition;
      if (!slot.active || !def || def.period !== undefined) continue;
      for (let j = 0; j < def.modifiers.length; j++) {
        const m = def.modifiers[j];
        if (m.attribute !== a.name) continue;
        if (op === 0 && m.op === 'add') value += m.magnitude;
        if (op === 1 && m.op === 'multiply') value *= m.magnitude;
        if (op === 2 && m.op === 'override' && slot.sequence >= sequence) {
          sequence = slot.sequence;
          override = m.magnitude;
        }
      }
    }
  return clamp(a, sequence < 0 ? value : override);
}

/**
 * Apply an instant or periodic batch to base attributes in operation order.
 *
 * @param s JSON-safe component state.
 * @param def Registered effect definition.
 * @internal
 * @example instant(state(hero), { id: 'heal', duration: 'instant', modifiers: [] });
 */
export function instant(s: State, def: EffectDefinition): void {
  for (let i = 0; i < s.attributes.length; i++) {
    const a = s.attributes[i];
    let value = a.base;
    for (let op = 0; op < 3; op++)
      for (let j = 0; j < def.modifiers.length; j++) {
        const m = def.modifiers[j];
        if (m.attribute !== a.name) continue;
        if (op === 0 && m.op === 'add') value += m.magnitude;
        if (op === 1 && m.op === 'multiply') value *= m.magnitude;
        if (op === 2 && m.op === 'override') value = m.magnitude;
      }
    a.base = clamp(a, value);
  }
}

/**
 * Read the clamped modified value.
 *
 * @param actor Owning actor handle.
 * @param name Declared attribute name.
 * @returns The current modified value.
 * @example const hp = getAttribute(hero, 'health');
 */
export function getAttribute(actor: ActorHandle, name: string): number {
  const s = state(actor);
  return current(s, attribute(s, name));
}

/**
 * Read the permanent base value.
 *
 * @param actor Owning actor handle.
 * @param name Declared attribute name.
 * @returns The permanent base value.
 * @example const hp = getAttributeBase(hero, 'health');
 */
export function getAttributeBase(actor: ActorHandle, name: string): number {
  return attribute(state(actor), name).base;
}

/**
 * Set the clamped permanent base; notifications settle at the next component step.
 *
 * @param actor Owning actor handle.
 * @param name Declared attribute name.
 * @param value Proposed numeric value.
 * @example setAttributeBase(hero, 'health', 50);
 */
export function setAttributeBase(actor: ActorHandle, name: string, value: number): void {
  if (!writable(actor)) return;
  if (!Number.isFinite(value)) throw invalid;
  const a = attribute(state(actor), name);
  a.base = clamp(a, value);
}
