import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import type { ActorHandle } from '../../types';
import {
  abilities,
  defineAbility,
  applyEffect,
  getAttributeBase,
  setAttributeBase,
  addTag,
  removeTag,
  hasTag,
  grantAbility,
  canActivate,
  activateAbility,
  abilityCooldownRemaining,
} from './abilities';
import { boot, effect } from './abilitiesTestHelpers';

it('charges ability costs, tracks cooldown, grants active tags and emits exact lifecycle payloads once', () => {
  const events: unknown[] = [];
  const run = boot(
    (actor) => {
      defineAbility({
        id: 'dash',
        cooldown: 0.5,
        duration: 0.1,
        cost: { attribute: 'energy', amount: 6 },
        requiresTags: ['ready'],
        blockedByTags: ['state.stunned'],
        grantsTagsWhileActive: ['state.dashing'],
      });
      expect(canActivate(actor, 'dash')).toBe(false);
      expect(activateAbility(actor, 'dash')).toBe(false);
      grantAbility(actor, 'dash');
      expect(activateAbility(actor, 'dash')).toBe(false);
      addTag(actor, 'ready');
      addTag(actor, 'state.stunned');
      expect(canActivate(actor, 'dash')).toBe(false);
      removeTag(actor, 'state.stunned');
      expect(activateAbility(actor, 'dash')).toBe(true);
      expect(getAttributeBase(actor, 'energy')).toBe(4);
      expect(hasTag(actor, 'state')).toBe(true);
      expect(activateAbility(actor, 'dash')).toBe(false);
    },
    {
      onAbilityActivated(_a, event) {
        events.push(['activated', { ...event }]);
      },
      onAbilityFailed(_a, event) {
        events.push(['failed', { ...event }]);
      },
      onAttributeChanged(actor, event) {
        if (event.name === 'energy')
          expect(abilityCooldownRemaining(actor, 'dash')).toBeCloseTo(0.5 - 1 / 60);
      },
      onAbilityEnded(actor, event) {
        events.push(['ended', { ...event }]);
        expect(hasTag(actor, 'state')).toBe(false);
        expect(activateAbility(actor, 'dash')).toBe(false);
      },
    },
  );
  run.step(6);
  expect(hasTag(run.actor, 'state')).toBe(false);
  run.step(24);
  expect(abilityCooldownRemaining(run.actor, 'dash')).toBe(0);
  expect(canActivate(run.actor, 'dash')).toBe(false);
  expect(events).toEqual([
    ['failed', { id: 'dash', reason: 'notGranted' }],
    ['failed', { id: 'dash', reason: 'tags' }],
    ['activated', { id: 'dash' }],
    ['failed', { id: 'dash', reason: 'active' }],
    ['ended', { id: 'dash' }],
    ['failed', { id: 'dash', reason: 'cooldown' }],
  ]);
});

it('batches attribute events after settling multiple writes and reuses payloads and storage', () => {
  const seen: unknown[] = [],
    payloads: unknown[] = [];
  let refs: unknown[];
  const run = boot(
    (actor) => {
      const s = actor.state.stats as {
        effects: unknown[];
        abilities: unknown[];
        tags: unknown[];
        attributes: unknown[];
      };
      refs = [
        s,
        s.effects,
        ...s.effects,
        s.abilities,
        ...s.abilities,
        s.tags,
        s.attributes,
        ...s.attributes,
      ];
      setAttributeBase(actor, 'health', 20);
      setAttributeBase(actor, 'health', 30);
    },
    {
      onAttributeChanged(actor, event) {
        seen.push({ ...event });
        payloads.push(event);
        if (seen.length === 1) setAttributeBase(actor, 'health', 40);
      },
    },
  );
  run.step(100);
  expect(seen).toEqual([
    { name: 'health', oldValue: 50, newValue: 30 },
    { name: 'health', oldValue: 30, newValue: 40 },
  ]);
  expect(payloads[0]).toBe(payloads[1]);
  const s = run.actor.state.stats as {
    effects: unknown[];
    abilities: unknown[];
    tags: unknown[];
    attributes: unknown[];
  };
  const after = [
    s,
    s.effects,
    ...s.effects,
    s.abilities,
    ...s.abilities,
    s.tags,
    s.attributes,
    ...s.attributes,
  ];
  after.forEach((ref, i) => {
    expect(ref).toBe(refs[i]);
  });
});

it('saves mid-effect and mid-ability and deterministically continues after restore in a fresh guest', () => {
  const samples: unknown[] = [];
  const init = (actor: ActorHandle) => {
    effect('pulse', 0.5, 2, { period: 0.1, grantTags: ['buff'] });
    defineAbility({
      id: 'cast',
      duration: 0.3,
      cooldown: 0.6,
      cost: { attribute: 'energy', amount: 2 },
      grantsTagsWhileActive: ['casting'],
    });
    applyEffect(actor, 'pulse');
    grantAbility(actor, 'cast');
    activateAbility(actor, 'cast');
  };
  let restored: ActorHandle;
  const options = {
    onAttributeChanged(actor: ActorHandle, event: unknown) {
      restored = actor;
      samples.push(structuredClone(event));
    },
  };
  const first = boot(init, options);
  first.step(8);
  const saved = first.guest.snapshot();
  samples.length = 0;
  first.step(40);
  const expected = JSON.stringify(first.actor.state),
    expectedEvents = structuredClone(samples);
  const second = boot(init, options);
  second.guest.restore(saved);
  samples.length = 0;
  for (let frame = 8; frame < 48; frame++) second.guest.tick(createFrameInput({ frame }));
  expect(second.host.log_).toEqual([]);
  expect(JSON.stringify(restored!.state)).toBe(expected);
  expect(samples).toEqual(expectedEvents);
});

it('isolates definitions between guests and rejects unknown attributes and invalid tuning', () => {
  boot((actor) => {
    effect('isolated', 'infinite');
    applyEffect(actor, 'isolated');
  });
  boot((actor) => {
    expect(() => applyEffect(actor, 'isolated')).toThrow(/Unknown effect/);
    expect(() => {
      setAttributeBase(actor, 'missing', 1);
    }).toThrow(/Unknown attribute/);
  });
  for (const maxEffects of [0, -1, Infinity, 1.5])
    expect(() => abilities({ attributes: {}, maxEffects })).toThrow();
  expect(() => abilities({ attributes: { bad: { base: NaN } } })).toThrow();
});
