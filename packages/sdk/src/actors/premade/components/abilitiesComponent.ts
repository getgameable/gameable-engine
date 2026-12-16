import type { ActorComponent } from '../../components';
import { describeComponent } from '../../componentCatalog';
import { actorState } from '../../state';
import type { AbilitiesOptions, State } from './abilitiesTypes';
import { registry } from './abilitiesRegistry';
import { contexts, settings, invalid, writable } from './abilitiesState';
import { current, instant } from './abilitiesAttributes';
import { expire } from './abilitiesEffects';
/**
 * Create fixed-capacity RPG stats on one actor. Register definitions at module scope or in init.
 * All mutations are authority-only. Events borrow pooled payloads; copy before retaining.
 * Attribute changes settle once per component step. Periodic modifiers pulse at each
 * period including an exact expiry boundary, rather than modifying current values.
 * Infinite lifetimes are represented by the definition, never non-JSON numbers.
 *
 * @param opts Attributes, storage ceilings (default 64 each) and event callbacks.
 * @returns The component declaration.
 * @example const stats = abilities({ attributes: { health: { base: 100, min: 0, max: 100 } } });
 */
export function abilities(opts: AbilitiesOptions): ActorComponent {
  const names = Object.keys(opts.attributes);
  const maxEffects = opts.maxEffects ?? 64,
    maxAbilities = opts.maxAbilities ?? 64,
    maxTags = opts.maxTags ?? 64;
  for (const capacity of [maxEffects, maxAbilities, maxTags])
    if (!Number.isSafeInteger(capacity) || capacity < 1) throw invalid;
  for (const name of names) {
    const a = opts.attributes[name];
    if (
      !name ||
      !Number.isFinite(a.base) ||
      (a.min !== undefined && !Number.isFinite(a.min)) ||
      (a.max !== undefined && !Number.isFinite(a.max)) ||
      (a.min !== undefined && a.max !== undefined && a.min > a.max)
    )
      throw invalid;
  }
  const component: ActorComponent = {
    kind: 'scene',
    create(self, ctx, name) {
      registry();
      contexts.set(actorState(), ctx);
      self.state[name] = {
        abilitiesComponent: true,
        attributes: names.map((name) => {
          const def = opts.attributes[name],
            base = Math.max(def.min ?? -Infinity, Math.min(def.max ?? Infinity, def.base));
          return {
            name,
            event: { name, oldValue: base, newValue: base },
            base,
            min: def.min ?? null,
            max: def.max ?? null,
            oldValue: base,
            newValue: base,
          };
        }),
        tags: Array<string>(maxTags).fill(''),
        effects: Array.from({ length: maxEffects }, () => ({
          id: '',
          source: 0,
          event: { id: '', source: 0 },
          definition: null,
          active: false,
          remaining: 0,
          pulse: 0,
          sequence: 0,
        })),
        abilities: Array.from({ length: maxAbilities }, () => ({
          id: '',
          event: { id: '' },
          definition: null,
          active: false,
          remaining: 0,
          cooldown: 0,
        })),
        sequence: 0,
        failed: { id: '', reason: '' },
      } satisfies State;
    },
    step(self, ctx, name) {
      if (ctx.net.role === 'client' || !self.alive) return;
      contexts.set(actorState(), ctx);
      const s = self.state[name] as State;
      // A callback-created effect waits until the next step before its timer advances.
      const limit = s.sequence;
      for (let i = 0; i < s.effects.length; i++) {
        if (!writable(self)) break;
        const slot = s.effects[i],
          def = slot.definition;
        if (!slot.active || !def || slot.sequence > limit) continue;
        const elapsed = def.duration === 'infinite' ? ctx.dt : Math.min(ctx.dt, slot.remaining);
        if (def.period !== undefined) {
          slot.pulse -= elapsed;
          while (slot.pulse <= 1e-9) {
            instant(s, def);
            slot.pulse += def.period;
          }
        }
        if (def.duration !== 'infinite') {
          slot.remaining = Math.max(0, slot.remaining - ctx.dt);
          if (slot.remaining <= 1e-9) expire(self, slot, ctx);
        }
      }
      for (let i = 0; i < s.abilities.length; i++) {
        if (!writable(self)) break;
        const slot = s.abilities[i];
        slot.cooldown = Math.max(0, slot.cooldown - ctx.dt);
        if (slot.cooldown <= 1e-9) slot.cooldown = 0;
        if (!slot.active) continue;
        slot.remaining = Math.max(0, slot.remaining - ctx.dt);
        if (slot.remaining <= 1e-9) {
          slot.active = false;
          opts.onAbilityEnded?.(self, slot.event, ctx);
        }
      }
      // Capture every final value before dispatch so callback writes settle next step.
      for (let i = 0; i < s.attributes.length; i++)
        s.attributes[i].newValue = current(s, s.attributes[i]);
      for (let i = 0; i < s.attributes.length; i++) {
        if (!writable(self)) break;
        const a = s.attributes[i];
        if (a.oldValue === a.newValue) continue;
        a.event.oldValue = a.oldValue;
        a.event.newValue = a.newValue;
        opts.onAttributeChanged?.(self, a.event, ctx);
        a.oldValue = a.newValue;
      }
    },
  };
  settings.set(component, opts);
  return component;
}

describeComponent({
  name: 'abilities',
  description:
    'Fixed-step attributes, hierarchical gameplay tags, effects and abilities with JSON-safe save state.',

  options: {
    attributes: {
      description: 'Named base attributes with optional min/max clamps.',
      type: 'object',
    },
    maxEffects: {
      description:
        'Preallocated concurrent effect stacks; default 64. Application fails when full.',
      type: 'number',
      min: 1,
    },
    maxAbilities: {
      description: 'Preallocated granted abilities; default 64.',
      type: 'number',
      min: 1,
    },
    maxTags: {
      description:
        'Preallocated exact manual tags; default 64. Granted tags do not consume these slots.',
      type: 'number',
      min: 1,
    },
  },
  events: [
    {
      name: 'onAttributeChanged',
      description: 'Once per changed attribute after step settlement: name, oldValue, newValue.',
    },
    {
      name: 'onEffectApplied',
      description: 'Successful application or refresh: id and source root entity (zero if absent).',
    },
    {
      name: 'onEffectExpired',
      description: 'One removed or expired stack: id and source root entity.',
    },
    { name: 'onAbilityActivated', description: 'Successful activation: id.' },
    {
      name: 'onAbilityEnded',
      description: 'Once when the active duration ends (immediately for instant abilities): id.',
    },
    {
      name: 'onAbilityFailed',
      description: 'Rejected activation: id and reason (notGranted, active, cooldown, tags, cost).',
    },
  ],
});
