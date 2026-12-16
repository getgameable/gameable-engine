import { describe, expect, it } from 'vitest';

import { createConcurrency, type ConcurrencyVoice } from './concurrency';

function voice(id: number, overrides: Partial<ConcurrencyVoice> = {}): ConcurrencyVoice {
  return {
    id,
    group: 'hit',
    reserved: false,
    fading: false,
    order: id,
    volume: 1,
    occlusion: 0,
    ...overrides,
  };
}

function input(active: readonly ConcurrencyVoice[] = [], overrides = {}) {
  return {
    id: 100,
    group: 'hit',
    bus: 'sfx',
    now: 0,
    active,
    distance: (v: ConcurrencyVoice) => v.id,
    ...overrides,
  };
}

describe('concurrency policy', () => {
  it.each([-1, 0.5, NaN, Infinity])('rejects invalid maxVoices %s', (maxVoices) => {
    expect(() => createConcurrency({ maxVoices })).toThrow(
      new RangeError('audio: maxVoices must be a non-negative integer'),
    );
  });

  it.each([
    { max: -1 },
    { max: 0.5 },
    { max: NaN },
    { max: Infinity },
    { max: 1, retriggerMs: -1 },
    { max: 1, retriggerMs: NaN },
    { max: 1, retriggerMs: Infinity },
  ])('rejects invalid group options %o', (limit) => {
    expect(() => createConcurrency({ concurrency: { hit: limit } })).toThrow(
      new RangeError(
        'audio: concurrency requires a non-negative integer max and finite retriggerMs',
      ),
    );
  });

  it('defaults to four per group and steals the oldest without mutating voices', () => {
    const policy = createConcurrency();
    const active = [voice(4), voice(2), voice(3), voice(1)];
    const before = structuredClone(active);
    expect(policy.admit(input(active))).toEqual({
      kind: 'start',
      steal: [active[3]],
      reserved: false,
      group: 'hit',
      order: 0,
    });
    expect(active).toEqual(before);
    expect(policy.stats()).toEqual({ dropped: 0, stolen: 1 });
  });

  it('defaults to 32 non-reserved voices and selects the global oldest', () => {
    const policy = createConcurrency();
    const active = Array.from({ length: 32 }, (_, i) => voice(i, { group: i }));
    expect(policy.admit(input(active))).toMatchObject({ kind: 'start', steal: [active[0]] });
  });

  it('preventNew drops a full group without consuming an order', () => {
    const policy = createConcurrency({ concurrency: { hit: { max: 1, rule: 'preventNew' } } });
    expect(policy.admit(input([voice(1)]))).toEqual({ kind: 'drop' });
    expect(policy.admit(input())).toMatchObject({ kind: 'start', order: 0 });
    expect(policy.admit(input())).toMatchObject({ kind: 'start', order: 1 });
    expect(policy.stats()).toEqual({ dropped: 1, stolen: 0 });
  });

  it('records retriggers only after successful starts, expires at the deadline', () => {
    const policy = createConcurrency();
    expect(policy.admit(input())).toMatchObject({ kind: 'start' });
    expect(policy.admit(input())).toMatchObject({ kind: 'start' });
    policy.noteStarted('hit', 0);
    expect(policy.admit(input([], { now: 0.029 }))).toEqual({ kind: 'drop' });
    expect(policy.admit(input([], { now: 0.03 }))).toMatchObject({ kind: 'start' });
    // The expired entry was removed, even if the supplied clock later goes backwards.
    expect(policy.admit(input())).toMatchObject({ kind: 'start' });
  });

  it.each([0, 10])('uses configured retrigger delay %s ms', (retriggerMs) => {
    const policy = createConcurrency({ concurrency: { hit: { max: 4, retriggerMs } } });
    policy.noteStarted('hit', 1);
    expect(policy.admit(input([], { now: 1 })).kind).toBe(retriggerMs ? 'drop' : 'start');
    expect(policy.admit(input([], { now: 1.01 })).kind).toBe('start');
  });

  it.each(['music', 'dialogue', 'voice'])('reserves %s even at zero global cap', (bus) => {
    const policy = createConcurrency({ maxVoices: 0 });
    expect(policy.admit(input([], { bus }))).toMatchObject({ kind: 'start', reserved: true });
    expect(policy.admit(input())).toEqual({ kind: 'drop' });
  });

  it('supports custom reserved buses and disabling reservations', () => {
    const policy = createConcurrency({ maxVoices: 0, reservedBuses: ['sfx'] });
    expect(policy.admit(input())).toMatchObject({ kind: 'start', reserved: true });
    expect(policy.admit(input([], { bus: 'music' }))).toEqual({ kind: 'drop' });
    expect(
      createConcurrency({ maxVoices: 0, reservedBuses: [] }).admit(input([], { bus: 'voice' })),
    ).toEqual({ kind: 'drop' });
  });

  it('counts reserved voices against group limits but never steals them', () => {
    const policy = createConcurrency({ concurrency: { hit: { max: 1 } } });
    expect(policy.admit(input([voice(1, { reserved: true })]))).toEqual({ kind: 'drop' });
  });

  it('ignores fading voices and the handle being replaced for both caps', () => {
    const policy = createConcurrency({ maxVoices: 1, concurrency: { hit: { max: 1 } } });
    expect(policy.admit(input([voice(1, { fading: true }), voice(100)]))).toMatchObject({
      kind: 'start',
      steal: [],
    });
  });

  it('stopQuietest includes occlusion and preserves the first tied candidate', () => {
    const policy = createConcurrency({ concurrency: { hit: { max: 3, rule: 'stopQuietest' } } });
    const active = [
      voice(1, { volume: 0.8 }),
      voice(2, { occlusion: 1 }),
      voice(3, { volume: 0.6 }),
    ];
    expect(policy.admit(input(active))).toMatchObject({ kind: 'start', steal: [active[1]] });
  });

  it('stopFarthest uses supplied distances and preserves the first tie', () => {
    const policy = createConcurrency({ concurrency: { hit: { max: 3, rule: 'stopFarthest' } } });
    const active = [voice(1), voice(3), voice(3)];
    const result = policy.admit(input(active));
    expect(result.kind).toBe('start');
    if (result.kind === 'start') expect(result.steal[0]).toBe(active[1]);
  });

  it('group replacement runs before the global cap, without stealing twice', () => {
    const policy = createConcurrency({ maxVoices: 2, concurrency: { hit: { max: 1 } } });
    const active = [voice(1, { group: 'other' }), voice(2)];
    expect(policy.admit(input(active))).toMatchObject({ kind: 'start', steal: [active[1]] });
    expect(policy.stats()).toEqual({ dropped: 0, stolen: 1 });
  });

  it('a group candidate is eligible for the global cap when the group is below its limit', () => {
    const policy = createConcurrency({ maxVoices: 1 });
    const active = [voice(1)];
    expect(policy.admit(input(active))).toMatchObject({ kind: 'start', steal: [active[0]] });
  });

  it('skips the group victim when a second global victim is needed', () => {
    const policy = createConcurrency({ maxVoices: 1, concurrency: { hit: { max: 1 } } });
    const active = [voice(1), voice(2, { group: 'other' })];
    expect(policy.admit(input(active))).toMatchObject({ kind: 'start', steal: active });
    expect(policy.stats()).toEqual({ dropped: 0, stolen: 2 });
  });

  it('supports numeric groups, zero group caps, and retained stats snapshots', () => {
    const policy = createConcurrency({ concurrency: { '7': { max: 0 } } });
    const snapshot = policy.stats();
    expect(policy.admit(input([], { group: 7 }))).toEqual({ kind: 'drop' });
    expect(snapshot).toEqual({ dropped: 0, stolen: 0 });
    expect(policy.stats()).toEqual({ dropped: 1, stolen: 0 });
  });
});
