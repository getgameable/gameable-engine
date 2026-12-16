import type { CharacterBridge } from 'gameable/host/characters';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { trackCharacterLoad } from '../src/characterLoad';
import type { RaceModel } from '../src/hudModel';

function model(entity = 42): RaceModel {
  return {
    phase: 'lobby',
    round: 0,
    revision: 1,
    seconds: 0,
    me: 2,
    grounded: true,
    roster: [
      {
        seat: 2,
        entity,
        name: 'You',
        ready: false,
        loaded: false,
        place: 0,
        spectator: false,
      },
    ],
    sfx: { sequence: 0, events: [] },
  };
}

describe('own character load', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is ready without a character feature', () => {
    expect(trackCharacterLoad(() => undefined).read(model())).toBe('ready');
  });

  it('uses the own roster entity, ignoring other failures', () => {
    const entryOf = vi.fn((entity: number) => ({ ready: entity === 42 }));
    const bridge = { entryOf } as unknown as CharacterBridge;
    const load = trackCharacterLoad(() => bridge);
    load.onLoadFailed({ entity: 7 });
    expect(load.read(model())).toBe('ready');
    expect(entryOf).toHaveBeenCalledWith(42);
    expect(load.read(model(43))).toBe('loading');
    load.onLoadFailed({ entity: 43 });
    expect(load.read(model(43))).toBe('failed');
  });

  it('waits 90 seconds per entity, then permits a stand-in', () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    const bridge = { entryOf: () => null } as unknown as CharacterBridge;
    const load = trackCharacterLoad(() => bridge);
    expect(load.read(model())).toBe('loading');
    clock.mockReturnValue(90_099);
    expect(load.read(model())).toBe('loading');
    clock.mockReturnValue(90_100);
    expect(load.read(model())).toBe('failed');
    expect(load.read(model(43))).toBe('loading');
  });

  it('waits for an own entity and accepts a later successful load', () => {
    let ready = false;
    const bridge = { entryOf: () => ({ ready }) } as unknown as CharacterBridge;
    const load = trackCharacterLoad(() => bridge);
    expect(load.read({ ...model(), roster: [] })).toBe('loading');
    load.onLoadFailed({ entity: 42 });
    expect(load.read(model())).toBe('failed');
    ready = true;
    expect(load.read(model())).toBe('ready');
  });

  it('forgets a previous failure when a seated player changes look on the same entity', () => {
    const bridge = { entryOf: () => ({ ready: false }) } as unknown as CharacterBridge;
    const load = trackCharacterLoad(() => bridge);
    load.read(model());
    load.onLoadFailed({ entity: 42 });
    expect(load.failed(42)).toBe(true);
    expect(load.read(model())).toBe('failed');
    load.reset(42);
    expect(load.failed(42)).toBe(false);
    expect(load.read(model())).toBe('loading');
  });

  it('gives a replacement a full 90 seconds after the original character was ready', () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
    let ready = true;
    const bridge = { entryOf: () => ({ ready }) } as unknown as CharacterBridge;
    const load = trackCharacterLoad(() => bridge);
    expect(load.read(model())).toBe('ready');
    clock.mockReturnValue(82_000);
    load.reset(42);
    ready = false;
    clock.mockReturnValue(90_000);
    expect(load.read(model())).toBe('loading');
    clock.mockReturnValue(171_999);
    expect(load.read(model())).toBe('loading');
    clock.mockReturnValue(172_000);
    expect(load.read(model())).toBe('failed');
  });
});
