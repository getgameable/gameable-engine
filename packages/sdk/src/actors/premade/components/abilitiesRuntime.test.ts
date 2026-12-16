import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { scene } from '../../components';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { requireRuntime } from '../../../state';
import type { ActorHandle } from '../../types';
import { bootFramework, origin } from '../framework/testHelpers';
import {
  resetAbilitiesRegistry,
  abilities,
  defineAbility,
  applyEffect,
  removeEffect,
  hasEffect,
  getAttribute,
  getAttributeBase,
  setAttributeBase,
  addTag,
  removeTag,
  hasTag,
  grantAbility,
  activateAbility,
} from './abilities';
import { boot, effect } from './abilitiesTestHelpers';

let serial = 0;

it.each(['solo', 'authority'] as const)(
  'mutates on %s and rejects client and dead-actor mutations',
  (role) => {
    const run = boot(
      (actor, ctx) => {
        effect('hit', 'instant');
        defineAbility({ id: 'instant', cooldown: 0, cost: { attribute: 'energy', amount: 1 } });
        const previous = ctx.net.role;
        // The runtime role is intentionally changed only inside this authority test.
        requireRuntime().net.role = 'client';
        expect(addTag(actor, 'no')).toBe(false);
        setAttributeBase(actor, 'health', 1);
        expect(applyEffect(actor, 'hit')).toBe(false);
        expect(grantAbility(actor, 'instant')).toBe(false);
        expect(activateAbility(actor, 'instant')).toBe(false);
        requireRuntime().net.role = previous;
        expect(getAttributeBase(actor, 'health')).toBe(50);
        expect(addTag(actor, 'yes')).toBe(true);
        expect(applyEffect(actor, 'hit')).toBe(true);
        grantAbility(actor, 'instant');
        expect(activateAbility(actor, 'instant')).toBe(true);
        destroyActor(ctx, actor);
        expect(applyEffect(actor, 'hit')).toBe(false);
      },
      {},
      role,
    );
    run.step();
  },
);

it('reports cost failure and ends instant abilities immediately with exactly one event', () => {
  const events: unknown[] = [];
  const run = boot(
    (actor) => {
      defineAbility({ id: 'instant', cooldown: 0, cost: { attribute: 'energy', amount: 6 } });
      grantAbility(actor, 'instant');
      expect(activateAbility(actor, 'instant')).toBe(true);
      expect(activateAbility(actor, 'instant')).toBe(false);
      expect(getAttributeBase(actor, 'energy')).toBe(4);
    },
    {
      onAbilityActivated(_a, event) {
        events.push(['activated', { ...event }]);
      },
      onAbilityEnded(_a, event) {
        events.push(['ended', { ...event }]);
      },
      onAbilityFailed(_a, event) {
        events.push(['failed', { ...event }]);
      },
    },
  );
  run.step(60);
  expect(events).toEqual([
    ['activated', { id: 'instant' }],
    ['ended', { id: 'instant' }],
    ['failed', { id: 'instant', reason: 'cost' }],
  ]);
});

it('reuses freed slots, keeps latest override order and honors capacity limits', () => {
  const applied: unknown[] = [],
    expired: unknown[] = [];
  const run = boot(
    (actor) => {
      effect('early', 'infinite', 0, {
        modifiers: [{ attribute: 'health', op: 'override', magnitude: 20 }],
      });
      effect('late', 'infinite', 0, {
        modifiers: [{ attribute: 'health', op: 'override', magnitude: 30 }],
      });
      effect('extra', 'infinite');
      applyEffect(actor, 'early', actor);
      applyEffect(actor, 'late');
      expect(applyEffect(actor, 'extra')).toBe(false);
      removeEffect(actor, 'early');
      applyEffect(actor, 'early');
      expect(getAttribute(actor, 'health')).toBe(20);
      expect(addTag(actor, 'one')).toBe(true);
      expect(addTag(actor, 'one')).toBe(true);
      expect(addTag(actor, 'two')).toBe(false);
      removeTag(actor, 'one');
      expect(addTag(actor, 'two')).toBe(true);
      defineAbility({ id: 'one', cooldown: 0, cost: { attribute: 'energy', amount: 0 } });
      defineAbility({ id: 'two', cooldown: 0, cost: { attribute: 'energy', amount: 0 } });
      expect(grantAbility(actor, 'one')).toBe(true);
      expect(grantAbility(actor, 'one')).toBe(true);
      expect(grantAbility(actor, 'two')).toBe(false);
    },
    {
      maxEffects: 2,
      maxTags: 1,
      maxAbilities: 1,
      onEffectApplied(_a, event) {
        applied.push({ ...event });
      },
      onEffectExpired(_a, event) {
        expired.push({ ...event });
      },
    },
  );
  run.step(120);
  expect(applied).toEqual([
    { id: 'early', source: run.actor.entity },
    { id: 'late', source: 0 },
    { id: 'early', source: 0 },
  ]);
  expect(expired).toEqual([{ id: 'early', source: run.actor.entity }]);
  expect(hasTag(run.actor, '')).toBe(false);
});

it('pulses infinite effects at every elapsed period and rounds fractional expiry to the next step', () => {
  const events: unknown[] = [];
  const run = boot(
    (actor) => {
      effect('foreverPulse', 'infinite', 1, { period: 0.01 });
      effect('fraction', 0.025, 1);
      applyEffect(actor, 'foreverPulse');
      applyEffect(actor, 'fraction');
    },
    {
      onEffectExpired(_a, event, ctx) {
        events.push([ctx.frame, { ...event }]);
      },
    },
  );
  run.step();
  expect(getAttributeBase(run.actor, 'health')).toBe(51);
  expect(hasEffect(run.actor, 'fraction')).toBe(true);
  run.step();
  expect(hasEffect(run.actor, 'fraction')).toBe(false);
  expect(getAttributeBase(run.actor, 'health')).toBe(53);
  run.step(28);
  expect(getAttributeBase(run.actor, 'health')).toBe(100);
  expect(events).toEqual([[1, { id: 'fraction', source: 0 }]]);
});

it('produces identical complete state and frame hashes from the same inputs', () => {
  const cls = defineActor(`AbilityReplay${String(serial++)}`, {
    components: {
      root: scene(),
      stats: abilities({ attributes: { health: { base: 0 } }, maxEffects: 2 }),
    },
  });
  function replay() {
    let actor: ActorHandle;
    const run = bootFramework({
      init(ctx) {
        effect('regen', 1, 2, { period: 0.1 });
        actor = spawnActor(ctx, cls, { position: origin });
        applyEffect(actor, 'regen');
      },
    });
    const outputs = [];
    for (let frame = 0; frame < 100; frame++)
      outputs.push(structuredClone(run.guest.tick(createFrameInput({ frame }))));
    expect(run.host.log_).toEqual([]);
    return { state: JSON.stringify(actor!.state), outputs };
  }
  expect(replay()).toEqual(replay());
});

it('does not execute the component on clients', () => {
  const events: unknown[] = [];
  const run = boot(
    (actor) => {
      expect(addTag(actor, 'blocked')).toBe(false);
      expect(activateAbility(actor, 'missing')).toBe(false);
    },
    {
      onAttributeChanged(_a, event) {
        events.push(event);
      },
      onAbilityFailed(_a, event) {
        events.push(event);
      },
    },
    'client',
  );
  run.step(10);
  expect(events).toEqual([]);
});

it('seeds runtime registries from module declarations and resets those declarations explicitly', () => {
  resetAbilitiesRegistry();
  effect('moduleHeal', 'instant', 3);
  const first = boot((actor) => {
    expect(applyEffect(actor, 'moduleHeal')).toBe(true);
  });
  expect(getAttributeBase(first.actor, 'health')).toBe(53);
  const second = boot((actor) => {
    expect(applyEffect(actor, 'moduleHeal')).toBe(true);
  });
  expect(getAttributeBase(second.actor, 'health')).toBe(53);
  resetAbilitiesRegistry();
  boot((actor) => {
    expect(() => applyEffect(actor, 'moduleHeal')).toThrow(/Unknown effect/);
  });
});
