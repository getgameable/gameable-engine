/**
 * What the bridge reads off `motion.getUps` about a get-up's three cures: each on by default,
 * each switched off by its own `false`.
 * And the one that is OFF by default, on only by its own `true`: `contactFirst`.
 */
import { describe, expect, it } from 'vitest';

import { getUpCuresOf, getUpPaceOf } from './util.js';

describe('getUpCuresOf', () => {
  const allOn = { handsOverFloor: true, feetStay: true, standOverFeet: true, contactFirst: false };

  it('has every cure on when the host only turns get-ups on', () => {
    expect(getUpCuresOf(true)).toEqual(allOn);
    expect(getUpCuresOf('/sets/getups.motion.bin')).toEqual(allOn);
    expect(getUpCuresOf({})).toEqual(allOn);
    expect(getUpCuresOf(undefined)).toEqual(allOn);
    // (an object that names a cure on, or leaves it unsaid, is the same)
    expect(getUpCuresOf({ handsOverFloor: true, feetStay: true, standOverFeet: true })).toEqual(
      allOn,
    );
  });

  it('switches off only the cure a host names with `false`, one line each', () => {
    expect(getUpCuresOf({ handsOverFloor: false })).toEqual({ ...allOn, handsOverFloor: false });
    expect(getUpCuresOf({ feetStay: false })).toEqual({ ...allOn, feetStay: false });
    expect(getUpCuresOf({ standOverFeet: false })).toEqual({ ...allOn, standOverFeet: false });
    expect(getUpCuresOf({ handsOverFloor: false, feetStay: false, standOverFeet: false })).toEqual({
      handsOverFloor: false,
      feetStay: false,
      standOverFeet: false,
      contactFirst: false,
    });
  });

  it('has `contactFirst` off unless the host says `true`: unsaid and `false` are off, and it changes no other cure', () => {
    expect(getUpCuresOf(true).contactFirst).toBe(false);
    expect(getUpCuresOf({}).contactFirst).toBe(false);
    expect(getUpCuresOf({ contactFirst: false })).toEqual(allOn);
    expect(getUpCuresOf({ contactFirst: true })).toEqual({ ...allOn, contactFirst: true });
    expect(getUpCuresOf({ contactFirst: true, feetStay: false })).toEqual({
      ...allOn,
      feetStay: false,
      contactFirst: true,
    });
  });

  it('keeps the narrower form of the hand`s cure when that is asked', () => {
    expect(getUpCuresOf({ handsOverFloor: 'not-just-held' })).toEqual({
      ...allOn,
      handsOverFloor: 'not-just-held',
    });
  });
});

describe('getUpPaceOf', () => {
  it('is on, with a shake-off of a second and the rise as performed, unless the option says otherwise', () => {
    const byDefault = { upAndRunning: true, shakeOff: 1, riseRate: 1 };
    expect(getUpPaceOf(true)).toEqual(byDefault);
    expect(getUpPaceOf('/sets/getups.motion.bin')).toEqual(byDefault);
    expect(getUpPaceOf({})).toEqual(byDefault);
    expect(getUpPaceOf(undefined)).toEqual(byDefault);
    expect(getUpPaceOf({ upAndRunning: true })).toEqual(byDefault);
  });

  it('is switched off by one `false` line; a shake-off and a rate are numbers a game sets', () => {
    expect(getUpPaceOf({ upAndRunning: false })).toEqual({
      upAndRunning: false,
      shakeOff: 1,
      riseRate: 1,
    });
    expect(getUpPaceOf({ shakeOff: 0 }).shakeOff).toBe(0);
    expect(getUpPaceOf({ shakeOff: 0.5 }).shakeOff).toBe(0.5);
    expect(getUpPaceOf({ shakeOff: -2 }).shakeOff).toBe(0);
    expect(getUpPaceOf({ shakeOff: Number.NaN }).shakeOff).toBe(1);
    expect(getUpPaceOf({ riseRate: 1.25 }).riseRate).toBe(1.25);
    expect(getUpPaceOf({ riseRate: 9 }).riseRate).toBe(2);
    expect(getUpPaceOf({ riseRate: 0.1 }).riseRate).toBe(0.5);
  });
});
