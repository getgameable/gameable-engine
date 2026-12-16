/**
 * A fuller copy built behind a character already on screen gives way to any character's first
 * copy under way: a frame at a time while one is, the usual pause otherwise. Every character
 * stands sooner this way than with the usual pause for every copy (Millennial's seven).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { firstCopyPauseOf, upgradePauseOf } from './exported.js';

describe('upgradePauseOf', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('pauses as usual while no first copy is under way, and waits for a frame while one is', async () => {
    const usual = vi.fn(() => Promise.resolve());
    const characterModule = { yieldingPause: () => usual } as unknown as Parameters<
      typeof upgradePauseOf
    >[0];
    const frame = vi.fn((next: () => void) => {
      next();
      return 1;
    });
    vi.stubGlobal('requestAnimationFrame', frame);
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const firstCopies = { count: 0 };
    const pause = upgradePauseOf(characterModule, firstCopies);

    await pause();
    expect(usual).toHaveBeenCalledOnce();
    expect(frame).not.toHaveBeenCalled();

    firstCopies.count = 1;
    now = 3;
    await pause(); // under 6 ms of work: no wait at all
    expect(frame).not.toHaveBeenCalled();
    now = 10;
    await pause(); // past it: a frame, and never the usual pause
    expect(frame).toHaveBeenCalledOnce();
    expect(usual).toHaveBeenCalledOnce();

    firstCopies.count = 0;
    await pause();
    expect(usual).toHaveBeenCalledTimes(2);
  });

  it('pauses as usual for a bridge that does not count first copies', async () => {
    const usual = vi.fn(() => Promise.resolve());
    const pause = upgradePauseOf(
      { yieldingPause: () => usual } as unknown as Parameters<typeof upgradePauseOf>[0],
      undefined,
    );
    await pause();
    expect(usual).toHaveBeenCalledOnce();
  });
});

describe('firstCopyPauseOf', () => {
  it('never pauses while no character stands, and pauses as usual once one does', async () => {
    const usual = vi.fn(() => Promise.resolve());
    let standing = false;
    const pause = firstCopyPauseOf(
      { yieldingPause: () => usual } as unknown as Parameters<typeof firstCopyPauseOf>[0],
      () => standing,
    );
    await pause();
    await pause();
    expect(usual).not.toHaveBeenCalled();
    standing = true;
    await pause();
    expect(usual).toHaveBeenCalledOnce();
  });
});
