import { afterEach, describe, expect, it, vi } from 'vitest';
import { readLook, usePlayerLook } from '../src/playerLook';

const link = 'https://app.gameable.com/avataros_main/tove';

describe('locked look persistence', () => {
  afterEach(() => vi.unstubAllGlobals());

  function browser() {
    const storage = { getItem: vi.fn(() => link), setItem: vi.fn(), removeItem: vi.fn() };
    const replaceState = vi.fn();
    const assign = vi.fn();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('location', {
      href: `https://race.example/?room=CODE&look=${encodeURIComponent(link)}&pick=0#lobby`,
      assign,
    });
    vi.stubGlobal('history', { state: { page: 1 }, replaceState });
    return { storage, replaceState, assign };
  }

  it('remembers the canonical source and replaces the URL without navigating', () => {
    const { storage, replaceState, assign } = browser();
    const source = readLook(new URLSearchParams())!;
    usePlayerLook(source);
    expect(storage.setItem).toHaveBeenCalledWith('gameable.look', source);
    const url = new URL(replaceState.mock.calls[0][2] as string);
    expect(url.searchParams.has('look')).toBe(false);
    expect(url.searchParams.has('pick')).toBe(false);
    expect(url.searchParams.get('room')).toBe('CODE');
    expect(url.hash).toBe('#lobby');
    expect(replaceState).toHaveBeenCalledWith({ page: 1 }, '', url.href);
    expect(assign).not.toHaveBeenCalled();
  });

  it('stores an explicit default and clears the source and URL', () => {
    const { storage, replaceState, assign } = browser();
    usePlayerLook(undefined);
    expect(storage.removeItem).toHaveBeenCalledWith('gameable.look');
    expect(storage.setItem).toHaveBeenCalledWith('gameable.look.choice', 'default');
    const url = new URL(replaceState.mock.calls[0][2] as string);
    expect(url.searchParams.has('look')).toBe(false);
    expect(url.searchParams.has('pick')).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });

  it('honours an arriving look as the preselection before clearing the address', () => {
    const { storage } = browser();
    expect(readLook(new URL(location.href).searchParams)).toBe(
      'https://app-origin.gameable.com/companion/public/avataros_main/tove/character.json?quality=auto',
    );
    expect(storage.getItem).not.toHaveBeenCalled();
  });

  it('cleans the URL when storage is unavailable', () => {
    const { storage, replaceState } = browser();
    storage.setItem.mockImplementation(() => {
      throw new Error('storage blocked');
    });
    usePlayerLook(readLook(new URLSearchParams()));
    expect(replaceState).toHaveBeenCalledOnce();
    const url = new URL(replaceState.mock.calls[0][2] as string);
    expect(url.searchParams.has('look')).toBe(false);
    expect(url.searchParams.has('pick')).toBe(false);
  });
});
