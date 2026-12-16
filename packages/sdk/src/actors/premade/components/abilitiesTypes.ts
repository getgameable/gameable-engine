import type { GameContext } from '../../../defineGame';
import type { ActorHandle } from '../../types';
/**
 * Internal JSON-safe Gate record.
 *
 * @internal
 * @example const gate: Gate = { requiresTags: ['ready'] };
 */
export interface Gate {
  requiresTags?: readonly string[];
  blockedByTags?: readonly string[];
}
/**
 * Effect definition registered at module scope or during game init. Periodic effects pulse first after one period.
 *
 * @example defineEffect({ id: 'heal', duration: 'instant', modifiers: [{ attribute: 'health', op: 'add', magnitude: 10 }] });
 */
export interface EffectDefinition extends Gate {
  id: string;
  duration: 'instant' | 'infinite' | number;
  period?: number;
  modifiers: readonly {
    attribute: string;
    op: 'add' | 'multiply' | 'override';
    magnitude: number;
  }[];
  grantTags?: readonly string[];
  stacking?: 'none' | 'refresh' | 'stack';
  maxStacks?: number;
}
/**
 * Ability definition registered at module scope or in init; cooldown starts on activation.
 *
 * @example defineAbility({ id: 'dash', cooldown: 1, cost: { attribute: 'stamina', amount: 5 } });
 */
export interface AbilityDefinition extends Gate {
  id: string;
  cooldown: number;
  cost: { attribute: string; amount: number };
  grantsTagsWhileActive?: readonly string[];
  duration?: number;
}
/**
 * Internal JSON-safe AttributeEvent record.
 *
 * @internal
 * @example const event: AttributeEvent = { name: 'health', oldValue: 10, newValue: 20 };
 */
export interface AttributeEvent {
  name: string;
  oldValue: number;
  newValue: number;
}
/**
 * Internal JSON-safe EffectEvent record.
 *
 * @internal
 * @example const event: EffectEvent = { id: 'heal', source: 0 };
 */
export interface EffectEvent {
  id: string;
  source: number;
}
/**
 * Internal JSON-safe AbilityEvent record.
 *
 * @internal
 * @example const event: AbilityEvent = { id: 'jump' };
 */
export interface AbilityEvent {
  id: string;
}
/**
 * Internal JSON-safe FailedEvent record.
 *
 * @internal
 * @example const event: FailedEvent = { id: 'jump', reason: 'cost' };
 */
export interface FailedEvent extends AbilityEvent {
  reason: string;
}
/**
 * Attribute declarations, fixed storage limits and synchronous borrowed event payloads.
 *
 * @example const options: AbilitiesOptions = { attributes: { health: { base: 100, min: 0, max: 100 } } };
 */
export interface AbilitiesOptions {
  attributes: Record<string, { base: number; min?: number; max?: number }>;
  maxEffects?: number;
  maxAbilities?: number;
  maxTags?: number;
  onAttributeChanged?(self: ActorHandle, event: Readonly<AttributeEvent>, ctx: GameContext): void;
  onEffectApplied?(self: ActorHandle, event: Readonly<EffectEvent>, ctx: GameContext): void;
  onEffectExpired?(self: ActorHandle, event: Readonly<EffectEvent>, ctx: GameContext): void;
  onAbilityActivated?(self: ActorHandle, event: Readonly<AbilityEvent>, ctx: GameContext): void;
  onAbilityEnded?(self: ActorHandle, event: Readonly<AbilityEvent>, ctx: GameContext): void;
  onAbilityFailed?(self: ActorHandle, event: Readonly<FailedEvent>, ctx: GameContext): void;
}
/**
 * Internal JSON-safe Attribute record.
 *
 * @internal
 * @example const record = state(hero).attributes[0]; const saved: Attribute = record;
 */
export interface Attribute extends AttributeEvent {
  event: AttributeEvent;
  base: number;
  min: number | null;
  max: number | null;
}
/**
 * Internal JSON-safe EffectSlot record.
 *
 * @internal
 * @example const slot: EffectSlot = state(hero).effects[0];
 */
export interface EffectSlot extends EffectEvent {
  event: EffectEvent;
  definition: EffectDefinition | null;
  active: boolean;
  remaining: number;
  pulse: number;
  sequence: number;
}
/**
 * Internal JSON-safe AbilitySlot record.
 *
 * @internal
 * @example const slot: AbilitySlot = state(hero).abilities[0];
 */
export interface AbilitySlot extends AbilityEvent {
  event: AbilityEvent;
  definition: AbilityDefinition | null;
  remaining: number;
  cooldown: number;
  active: boolean;
}
/**
 * Internal JSON-safe State record.
 *
 * @internal
 * @example const saved = hero.state.stats as State;
 */
export interface State {
  abilitiesComponent: true;
  attributes: Attribute[];
  tags: string[];
  effects: EffectSlot[];
  abilities: AbilitySlot[];
  sequence: number;
  failed: FailedEvent;
}
