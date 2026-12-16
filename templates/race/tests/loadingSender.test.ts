// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { CharacterBridge } from 'gameable/host/characters';
import { createLoadingSender } from '../src/loadingSender';
import { pageModel } from './pageModel';

function tracker() {
  const entries = new Map([[1, { ready: true }], [2, { ready: false }]]);
  const failed = new Set<number>();
  const bridge = { entryOf: (entity: number) => entries.get(entity) ?? null } as unknown as CharacterBridge;
  const send = vi.fn();
  const read = createLoadingSender(() => bridge, (entity) => failed.has(entity), send);
  const model = pageModel();
  model.phase = 'loading';
  return { entries, failed, send, read, model };
}

describe('loading sender', () => {
  it('waits for every racer, including remote characters, and sends only once per round', () => {
    const { entries, send, read, model } = tracker();
    read(model);
    expect(send).not.toHaveBeenCalled();
    entries.get(2)!.ready = true;
    read(model);
    read(model);
    expect(send.mock.calls).toEqual([[1]]);
    model.phase = 'lobby';
    read(model);
    model.phase = 'loading';
    read(model);
    expect(send).toHaveBeenCalledTimes(1);
    model.round = 2;
    read(model);
    expect(send.mock.calls).toEqual([[1], [2]]);
  });

  it.each(['failed', 'missing'])('counts a %s character as done', (state) => {
    const { entries, failed, send, read, model } = tracker();
    if (state === 'failed') failed.add(2);
    else entries.delete(2);
    read(model);
    expect(send).toHaveBeenCalledWith(1);
  });

  it('ignores spectators while loading racers, and never sends for a spectating client', () => {
    const { send, read, model } = tracker();
    model.roster[1].spectator = true;
    read(model);
    expect(send).toHaveBeenCalledWith(1);
    model.round = 2;
    model.roster[0].spectator = true;
    read(model);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each(['lobby', 'countdown', 'racing', 'results'])('never sends in %s', (phase) => {
    const { entries, send, read, model } = tracker();
    entries.get(2)!.ready = true;
    model.phase = phase;
    read(model);
    read(null);
    expect(send).not.toHaveBeenCalled();
  });

  it('handles an absent bridge, and waits for its own seat', () => {
    const send = vi.fn();
    const read = createLoadingSender(() => undefined, () => false, send);
    const model = pageModel();
    model.phase = 'loading';
    model.me = 9;
    read(model);
    expect(send).not.toHaveBeenCalled();
    model.me = 0;
    read(model);
    expect(send).toHaveBeenCalledWith(1);
  });

  it('retries an unsent report after reconnecting, then stops after it is accepted', () => {
    const send = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    const read = createLoadingSender(() => undefined, () => false, send);
    const model = pageModel();
    model.phase = 'loading';
    read(model);
    read(model);
    read(model);
    expect(send.mock.calls).toEqual([[1], [1]]);
  });
});
