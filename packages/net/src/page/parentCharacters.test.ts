import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchMyCharacters } from './myCharacters.js';
import { askParent, parentOrigin } from './parentCharacters.js';

type Listener = (event: MessageEvent<unknown>) => void;
const PLAY = 'https://play.example';

/**
 * A page framed by `PLAY`, the way the play site frames a published site game.
 *
 * @param hash The page's Play origin fragment.
 * @returns Parent stub and reply listener controls.
 */
function framed(hash = `#gameable-parent=${encodeURIComponent(PLAY)}`) {
  const listeners = new Set<Listener>();
  const parent = { postMessage: vi.fn() };
  const win = {
    parent,
    addEventListener: (_type: string, l: Listener) => listeners.add(l),
    removeEventListener: (_type: string, l: Listener) => listeners.delete(l),
  };
  vi.stubGlobal('window', win);
  vi.stubGlobal('location', {
    hash,
    origin: 'https://cdn.example',
    href: `https://cdn.example/g/site/index.html${hash}`,
  });
  const reply = (data: unknown, origin = PLAY, source: unknown = parent) => {
    for (const l of [...listeners]) l({ data, origin, source } as MessageEvent<unknown>);
  };
  return { parent, reply, listeners };
}

describe('the play page answers a framed site game for its characters', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('names the parent only from the fragment, and never its own origin', () => {
    framed();
    expect(parentOrigin()).toBe(PLAY);
    framed('');
    expect(parentOrigin()).toBeNull();
    framed(`#gameable-parent=${encodeURIComponent('https://cdn.example')}`);
    expect(parentOrigin()).toBeNull();
    framed('#gameable-parent=not a url');
    expect(parentOrigin()).toBeNull();
  });

  it('keeps an explicit guest decision separate from an empty catalog', async () => {
    const f = framed();
    const answer = fetchMyCharacters();
    const [[message]] = f.parent.postMessage.mock.calls as [[{ id: number }, string]];
    const result = { state: 'ok', characters: [], choice: 'guest' };
    f.reply({ type: 'gameable:parent:v1:characters', id: message.id, result });
    expect(await answer).toEqual(result);
  });

  it('asks the exact parent origin and takes only its matching answer', async () => {
    const f = framed();
    const answer = askParent(PLAY, 1000);
    const [[message, target]] = f.parent.postMessage.mock.calls as [[{ id: number }, string]];
    expect(target).toBe(PLAY);
    f.reply(
      { type: 'gameable:parent:v1:characters', id: message.id, result: { state: 'signed-out' } },
      'https://evil.example',
    );
    f.reply(
      { type: 'gameable:parent:v1:characters', id: message.id, result: { state: 'signed-out' } },
      PLAY,
      {},
    );
    f.reply({
      type: 'gameable:parent:v1:characters',
      id: message.id + 1,
      result: { state: 'signed-out' },
    });
    f.reply({
      type: 'gameable:parent:v1:characters',
      id: message.id,
      result: { state: 'ok', characters: [] },
    });
    expect(await answer).toEqual({ state: 'ok', characters: [] });
    expect(f.listeners.size).toBe(0);
  });

  it('waits for a matching human selection while ignoring untrusted progress', async () => {
    vi.useFakeTimers();
    const f = framed();
    const answer = askParent(PLAY, 500);
    const [[message]] = f.parent.postMessage.mock.calls as [[{ id: number }, string]];
    f.reply({ type: 'gameable:parent:v1:choosing', id: message.id });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(f.listeners.size).toBe(1);
    f.reply({
      type: 'gameable:parent:v1:characters',
      id: message.id,
      result: { state: 'ok', characters: [] },
    });
    expect(await answer).toEqual({ state: 'ok', characters: [] });
    expect(f.listeners.size).toBe(0);
    const other = askParent(PLAY, 500);
    f.reply({ type: 'gameable:parent:v1:choosing', id: message.id + 1 }, 'https://evil.example');
    await vi.advanceTimersByTimeAsync(500);
    expect(await other).toEqual({ state: 'unavailable' });
  });

  it('is unavailable when the parent never answers', async () => {
    vi.useFakeTimers();
    framed();
    const answer = askParent(PLAY, 500);
    await vi.advanceTimersByTimeAsync(500);
    expect(await answer).toEqual({ state: 'unavailable' });
  });

  it("fetchMyCharacters asks the parent instead of the studio, and checks the parent's entries", async () => {
    const f = framed();
    const fetchImpl = vi.fn<typeof fetch>();
    const result = fetchMyCharacters(undefined, fetchImpl);
    await Promise.resolve();
    const [[message]] = f.parent.postMessage.mock.calls as [[{ id: number }, string]];
    f.reply({
      type: 'gameable:parent:v1:characters',
      id: message.id,
      result: {
        state: 'ok',
        characters: [
          { name: 'Kai Long', link: 'https://app.gameable.com/avataros_main/kai_long' },
          { name: 'Elsewhere', link: 'https://evil.example/x/y' },
        ],
      },
    });
    expect(await result).toEqual({
      state: 'ok',
      characters: [{ name: 'Kai Long', link: 'https://app.gameable.com/avataros_main/kai_long' }],
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
