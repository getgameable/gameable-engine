// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { asAudioContext, createFakeAudioContext } from './testing/fakeAudioContext';
import { createAudioUnlock, isAppleTouchDevice } from './unlock';

/**
 * A navigator as a phone reports it.
 *
 * @param userAgent The user agent string.
 * @param session Whether the phone has the `audioSession` setting.
 * @param maxTouchPoints Touch points.
 *
 * @returns The navigator.
 */
function phone(
  userAgent: string,
  session: boolean,
  maxTouchPoints = 5,
): Navigator & { audioSession?: { type: string } } {
  return {
    userAgent,
    maxTouchPoints,
    ...(session ? { audioSession: { type: 'auto' } } : {}),
  } as unknown as Navigator & { audioSession?: { type: string } };
}

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15';
const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';
const DESK = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

describe('isAppleTouchDevice', () => {
  it('knows an iPhone, an iPad pretending to be a Mac, and a desk', () => {
    expect(isAppleTouchDevice(phone(IPHONE, false))).toBe(true);
    expect(isAppleTouchDevice(phone(IPAD, false, 5))).toBe(true);
    expect(isAppleTouchDevice(phone(IPAD, false, 0))).toBe(false);
    expect(isAppleTouchDevice(phone(DESK, false, 0))).toBe(false);
    expect(isAppleTouchDevice(undefined)).toBe(false);
  });
});

describe('createAudioUnlock', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('runs the gesture hook synchronously even while running, until disposal', () => {
    const fake = createFakeAudioContext();
    fake.setState('running');
    const target = new EventTarget();
    const onGesture = vi.fn();
    const unlock = createAudioUnlock(asAudioContext(fake), { target, onGesture });
    for (const type of ['pointerdown', 'keydown', 'touchend']) {
      target.dispatchEvent(new Event(type));
    }
    expect(onGesture).toHaveBeenCalledTimes(3);
    expect(fake.resumeCount).toBe(0);
    unlock.dispose();
    target.dispatchEvent(new Event('pointerdown'));
    expect(onGesture).toHaveBeenCalledTimes(3);
  });

  it('opens the output on the first touch, with a silent sample in the tap, then stands down', () => {
    const fake = createFakeAudioContext();
    const target = new EventTarget();
    const changes: boolean[] = [];
    const unlock = createAudioUnlock(asAudioContext(fake), {
      target,
      navigator: phone(DESK, false, 0),
      onChange: (on) => changes.push(on),
    });
    expect(unlock.running).toBe(false);
    target.dispatchEvent(new Event('touchend'));
    expect(fake.resumeCount).toBe(1);
    expect(unlock.running).toBe(true);
    // The silent sample played inside the gesture.
    expect(fake.sources.at(-1)?.startCount).toBe(1);
    expect(changes).toEqual([true]);
    // Stood down: the next touches cost nothing.
    target.dispatchEvent(new Event('pointerdown'));
    target.dispatchEvent(new Event('click'));
    expect(fake.resumeCount).toBe(1);
    unlock.dispose();
  });

  it('arms itself again when the phone suspends the context, and opens on the next touch', () => {
    const fake = createFakeAudioContext();
    const target = new EventTarget();
    const changes: boolean[] = [];
    const unlock = createAudioUnlock(asAudioContext(fake), {
      target,
      navigator: phone(DESK, false, 0),
      onChange: (on) => changes.push(on),
    });
    target.dispatchEvent(new Event('pointerdown'));
    expect(fake.resumeCount).toBe(1);
    // A call comes in.
    fake.setState('suspended');
    expect(unlock.running).toBe(false);
    expect(changes).toEqual([true, false]);
    target.dispatchEvent(new Event('keydown'));
    expect(fake.resumeCount).toBe(2);
    expect(changes).toEqual([true, false, true]);
    unlock.dispose();
    fake.setState('suspended');
    target.dispatchEvent(new Event('pointerdown'));
    expect(fake.resumeCount).toBe(2);
  });

  it('plays the page as media on a phone with the session setting', () => {
    const fake = createFakeAudioContext();
    const target = new EventTarget();
    const nav = phone(IPHONE, true);
    const unlock = createAudioUnlock(asAudioContext(fake), { target, navigator: nav });
    target.dispatchEvent(new Event('pointerdown'));
    expect(nav.audioSession?.type).toBe('playback');
    unlock.dispose();
  });

  it('leaves the session alone for a page that records the microphone', () => {
    const fake = createFakeAudioContext();
    const target = new EventTarget();
    const nav = phone(IPHONE, true);
    const unlock = createAudioUnlock(asAudioContext(fake), {
      target,
      navigator: nav,
      playback: false,
    });
    target.dispatchEvent(new Event('pointerdown'));
    expect(nav.audioSession?.type).toBe('auto');
    unlock.dispose();
  });

  it('keeps an older iPhone’s output open with a silent loop, and stops it on dispose', () => {
    const fake = createFakeAudioContext();
    const target = new EventTarget();
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    const unlock = createAudioUnlock(asAudioContext(fake), {
      target,
      navigator: phone(IPHONE, false),
    });
    target.dispatchEvent(new Event('pointerdown'));
    expect(play).toHaveBeenCalledTimes(1);
    const element = play.mock.instances[0] as HTMLAudioElement;
    expect(element.loop).toBe(true);
    expect(element.src.startsWith('data:audio/wav')).toBe(true);
    unlock.dispose();
    expect(pause).toHaveBeenCalledTimes(1);
  });

  it('does nothing of the phone’s on a desk, and can be called from a gesture of one’s own', () => {
    const fake = createFakeAudioContext();
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const nav = phone(DESK, false, 0);
    const unlock = createAudioUnlock(asAudioContext(fake), {
      target: new EventTarget(),
      navigator: nav,
    });
    unlock.unlock();
    expect(fake.resumeCount).toBe(1);
    expect(play).not.toHaveBeenCalled();
    unlock.dispose();
  });
});
