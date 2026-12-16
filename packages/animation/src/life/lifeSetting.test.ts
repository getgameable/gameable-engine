import { describe, expect, it } from 'vitest';

import { readAnimationIntent } from './animationIntent';
import { readHolds } from './holds';
import {
  blinkIntervalsOf,
  FOLLOW,
  LIFE_DEFAULT,
  LIFE_GAIN,
  LOOK_UP,
  lookSharesOf,
  readLifeSetting,
} from './lifeSetting';

/** The `life` every one of Hollow Reign's heroes and Millennial's Meg carry, as exported. */
const PACKAGE_LIFE = {
  v: 3,
  on: true,
  level: 'natural',
  variation: 50,
  follow: {
    eyes: { on: true, amount: 'default' },
    head: { on: true, amount: 'default' },
    body: { on: true, amount: 'default' },
  },
  lookUp: 'sometimes',
  eyes: false,
  blink: false,
  blinkRate: 1.0,
  shares: {
    eyes: 0.0,
    head: 0.55,
    body: 0.1,
    liveliness: 1.0,
    lookUp: { awayCool: 1.0, awayHold: 1.0, atCool: 1.0, atHold: 1.0 },
  },
};

describe('readLifeSetting', () => {
  it("reads the package's life as the studio wrote it", () => {
    const s = readLifeSetting(PACKAGE_LIFE);
    expect(s.on).toBe(true);
    expect(s.level).toBe('natural');
    expect(s.follow.head.amount).toBe('default');
    expect(s.eyes).toBe(false);
    expect(s.blink).toBe(false);
    expect(s.blinkRate).toBe(1);
  });

  it('gives the defaults for a package without one, and for fields it does not understand', () => {
    expect(readLifeSetting(undefined)).toEqual(LIFE_DEFAULT);
    expect(readLifeSetting({ level: 'frantic', lookUp: 7, blinkRate: 'often' })).toEqual(
      LIFE_DEFAULT,
    );
  });

  it('clamps the blink rate to the slider and the variation to 0..100', () => {
    expect(readLifeSetting({ blinkRate: 9 }).blinkRate).toBe(3);
    expect(readLifeSetting({ blinkRate: 0.01 }).blinkRate).toBe(0.25);
    expect(readLifeSetting({ variation: 250 }).variation).toBe(100);
  });

  it.each([
    [15.5, 15.5],
    [0, 0],
    [40, 30],
    [-40, -30],
  ])('reads rest pitch %s as %s degrees', (restPitch, expected) => {
    expect(readLifeSetting({ ...PACKAGE_LIFE, restPitch }).restPitch).toBe(expected);
  });

  it.each([undefined, null, '15', true, NaN, Infinity, -Infinity])(
    'ignores invalid rest pitch %s',
    (restPitch) => {
      expect(readLifeSetting({ ...PACKAGE_LIFE, restPitch })).not.toHaveProperty('restPitch');
    },
  );
});

describe('lookSharesOf', () => {
  it("turns the words into the studio's numbers: head 0.55, body 0.1, eyes 0 while the eyes are off", () => {
    const shares = lookSharesOf(readLifeSetting(PACKAGE_LIFE));
    expect(shares).toEqual({
      eyes: 0,
      head: 0.55,
      body: 0.1,
      liveliness: 1,
      lookUp: LOOK_UP.sometimes,
    });
    // The package's own `shares` say the same, which is the proof both sides agree.
    expect(shares.head).toBe(PACKAGE_LIFE.shares.head);
    expect(shares.body).toBe(PACKAGE_LIFE.shares.body);
  });

  it('scales by the level and goes to nothing when off', () => {
    expect(lookSharesOf(readLifeSetting({ level: 'calm' })).liveliness).toBe(LIFE_GAIN.calm);
    expect(lookSharesOf(readLifeSetting({ level: 'lively' })).liveliness).toBe(1.4);
    expect(lookSharesOf(readLifeSetting({ on: false })).liveliness).toBe(0);
  });

  it('gives a switched-off part no share, and the eyes their share once they are on', () => {
    const off = lookSharesOf(readLifeSetting({ follow: { head: { on: false } } }));
    expect(off.head).toBe(0);
    const eyes = lookSharesOf(
      readLifeSetting({ eyes: true, follow: { eyes: { amount: 'more' } } }),
    );
    expect(eyes.eyes).toBe(FOLLOW.eyes.more);
    const rarely = lookSharesOf(readLifeSetting({ lookUp: 'rarely' }));
    expect(rarely.lookUp.awayCool).toBe(0.35);
  });
});

describe('blinkIntervalsOf', () => {
  it('is null when the setting says the character does not blink, whatever the rate', () => {
    expect(blinkIntervalsOf(readLifeSetting(PACKAGE_LIFE))).toBeNull();
    expect(blinkIntervalsOf(readLifeSetting({ blink: false, blinkRate: 3 }))).toBeNull();
    expect(blinkIntervalsOf(readLifeSetting({ on: false, blink: true }))).toBeNull();
  });

  it("is the studio's 2 to 6 s divided by the rate when it does", () => {
    expect(blinkIntervalsOf(readLifeSetting({ blink: true }))).toEqual({
      minInterval: 2,
      maxInterval: 6,
    });
    expect(blinkIntervalsOf(readLifeSetting({ blink: true, blinkRate: 2 }))).toEqual({
      minInterval: 1,
      maxInterval: 3,
    });
  });
});

describe('readHolds', () => {
  it("reads the package's held joints and nothing for a package without holds", () => {
    const holds = readHolds({ arms: true, at: 'rest', joints: ['LeftShoulder', 'LeftArm', 7, ''] });
    expect(holds).toEqual({ arms: true, at: 'rest', joints: ['LeftShoulder', 'LeftArm'] });
    expect(readHolds(undefined)).toBeNull();
    expect(readHolds({ arms: true, joints: [] })).toBeNull();
  });
});

describe('readAnimationIntent', () => {
  it('reads the intention, its cover and the clips named for the life', () => {
    const a = readAnimationIntent(
      { intent: 'included', style: ' broad and slow ', life: { glance: 'Look about' } },
      ['idle', 'walk', 'Salute'],
    );
    expect(a).toEqual({
      intent: 'included',
      clips: ['idle', 'walk', 'Salute'],
      style: 'broad and slow',
      life: { idle: 'idle', glance: 'Look about', talk: null },
    });
  });

  it('is null for a package that says nothing, or says it in words the reader does not know', () => {
    expect(readAnimationIntent(undefined, ['idle'])).toBeNull();
    expect(readAnimationIntent({ intent: 'maybe' }, ['idle'])).toBeNull();
  });
});
