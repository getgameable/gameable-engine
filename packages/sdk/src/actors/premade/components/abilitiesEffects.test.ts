import { expect, it } from 'vitest';
import {
  applyEffect,
  removeEffect,
  hasEffect,
  getAttribute,
  getAttributeBase,
  setAttributeBase,
  addTag,
  removeTag,
  hasTag,
  hasAnyTag,
  hasAllTags,
} from './abilities';
import { boot, effect } from './abilitiesTestHelpers';

it('clamps bases and applies add, multiply, then latest override independently of definition order', () => {
  const run = boot((actor) => {
    effect('multiply', 'infinite', 2, {
      modifiers: [{ attribute: 'health', op: 'multiply', magnitude: 2 }],
    });
    effect('add', 'infinite');
    effect('override', 'infinite', 30, {
      modifiers: [{ attribute: 'health', op: 'override', magnitude: 30 }],
    });
    applyEffect(actor, 'multiply');
    applyEffect(actor, 'add');
    expect(getAttribute(actor, 'health')).toBe(100);
    expect(getAttributeBase(actor, 'health')).toBe(50);
    applyEffect(actor, 'override');
    expect(getAttribute(actor, 'health')).toBe(30);
    removeEffect(actor, 'override');
    setAttributeBase(actor, 'health', -10);
    expect(getAttributeBase(actor, 'health')).toBe(0);
    expect(getAttribute(actor, 'health')).toBe(20);
    setAttributeBase(actor, 'health', 200);
    expect(getAttributeBase(actor, 'health')).toBe(100);
  });
  run.step();
});

it('distinguishes instant, duration, infinite and periodic modifiers through 120 fixed steps', () => {
  const expired: unknown[] = [];
  const run = boot(
    (actor) => {
      setAttributeBase(actor, 'health', 0);
      effect('instant', 'instant', 5);
      effect('duration', 0.5, 10);
      effect('forever', 'infinite', 2);
      effect('pulse', 1, 3, { period: 0.25 });
      for (const id of ['instant', 'duration', 'forever', 'pulse']) applyEffect(actor, id);
      expect(hasEffect(actor, 'instant')).toBe(false);
      expect(getAttributeBase(actor, 'health')).toBe(5);
    },
    {
      onEffectExpired(_actor, event) {
        expired.push({ ...event });
      },
    },
  );
  run.step(15);
  expect(getAttributeBase(run.actor, 'health')).toBe(8);
  expect(getAttribute(run.actor, 'health')).toBe(20);
  run.step(15);
  expect(hasEffect(run.actor, 'duration')).toBe(false);
  expect(getAttribute(run.actor, 'health')).toBe(13);
  run.step(90);
  expect(getAttributeBase(run.actor, 'health')).toBe(17);
  expect(getAttribute(run.actor, 'health')).toBe(19);
  expect(expired).toEqual([
    { id: 'duration', source: 0 },
    { id: 'pulse', source: 0 },
  ]);
});

it.each(['none', 'refresh', 'stack'] as const)(
  'implements %s stacking with bounded independent lifetimes',
  (stacking) => {
    let reapply = false;
    const run = boot(
      (actor) => {
        effect('buff', 0.5, 10, { stacking, maxStacks: 2 });
        applyEffect(actor, 'buff');
      },
      {
        onAttributeChanged(actor) {
          if (!reapply) {
            reapply = true;
            expect(applyEffect(actor, 'buff')).toBe(stacking !== 'none');
            if (stacking === 'stack') expect(applyEffect(actor, 'buff')).toBe(false);
          }
        },
      },
    );
    run.step();
    expect(getAttribute(run.actor, 'health')).toBe(stacking === 'stack' ? 70 : 60);
    run.step(29);
    expect(hasEffect(run.actor, 'buff')).toBe(stacking !== 'none');
    run.step();
    expect(hasEffect(run.actor, 'buff')).toBe(false);
  },
);

it('matches only dot ancestors, gates effects and preserves tags from overlapping owners', () => {
  const run = boot(
    (actor) => {
      effect('a', 0.1, 0, {
        grantTags: ['state.stunned'],
        requiresTags: ['weapon'],
        blockedByTags: ['dead'],
      });
      effect('b', 'infinite', 0, { grantTags: ['state.stunned'] });
      expect(applyEffect(actor, 'a')).toBe(false);
      addTag(actor, 'weapon.rifle');
      addTag(actor, 'dead');
      expect(applyEffect(actor, 'a')).toBe(false);
      removeTag(actor, 'dead');
      expect(applyEffect(actor, 'a')).toBe(true);
      applyEffect(actor, 'b');
      addTag(actor, 'state.stunned');
      removeTag(actor, 'state.stunned');
      expect(hasAllTags(actor, ['weapon', 'state'])).toBe(true);
      expect(hasAnyTag(actor, ['missing', 'state.stunned'])).toBe(true);
      expect(hasTag(actor, 'sta')).toBe(false);
      expect(hasTag(actor, 'state.stunned.deep')).toBe(false);
      expect(hasAllTags(actor, [])).toBe(true);
      expect(hasAnyTag(actor, [])).toBe(false);
    },
    {
      onEffectExpired(actor, event) {
        if (event.id === 'a') {
          expect(hasTag(actor, 'state')).toBe(true);
          removeEffect(actor, 'b');
          expect(hasTag(actor, 'state')).toBe(false);
        }
      },
    },
  );
  run.step(6);
});
