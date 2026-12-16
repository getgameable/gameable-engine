import { describe, expect, it } from 'vitest';

import { LIFE, LifeModel, type LifeIn, type LifeOut } from './lifeModel';
import { lookSharesOf, readLifeSetting, type LifeLevel, type LookShares } from './lifeSetting';

const DT = 1 / 60;

/**
 * Run a model for `seconds` and collect what a test wants from every frame.
 *
 * @param seed The model's seed.
 * @param seconds How long.
 * @param input The frame's inputs (the shares and the state); `dt` is set here.
 * @param each Called with every frame's output.
 * @returns The model.
 */
function run(
  seed: number,
  seconds: number,
  input: Omit<LifeIn, 'dt'>,
  each?: (o: LifeOut, t: number) => void,
): LifeModel {
  const model = new LifeModel(seed);
  const frames = Math.round(seconds / DT);
  for (let f = 0; f < frames; f++) {
    const o = model.step({ dt: DT, ...input });
    each?.(o, (f + 1) * DT);
  }
  return model;
}

const shares = (level: LifeLevel, extra: Record<string, unknown> = {}): LookShares =>
  lookSharesOf(readLifeSetting({ level, ...extra }));

const idle = (level: LifeLevel = 'natural'): Omit<LifeIn, 'dt'> => ({
  state: 'idle',
  voice: 0,
  clip: 0,
  look: { yaw: 0, pitch: 0 },
  walking: false,
  shares: shares(level),
});

describe('LifeModel: the breath', () => {
  it("breathes at the studio's rate and amplitude: 16 a minute, the spine's two joints 1.1 degrees together", () => {
    let peaks = 0;
    let last = 0;
    let rising = false;
    let maxChest = 0;
    run(1, 60, idle(), (o) => {
      const v = o.breath;
      if (v > last) rising = true;
      else if (rising && v < last) {
        peaks += 1;
        rising = false;
      }
      last = v;
      maxChest = Math.max(maxChest, Math.abs(o.chestBreath * 2));
    });
    // 0.27 Hz over 60 s is 16.2 breaths; the wave's second harmonic makes no extra peaks.
    expect(peaks).toBeGreaterThanOrEqual(15);
    expect(peaks).toBeLessThanOrEqual(17);
    // The studio's wave, sin(x) + 0.25 sin(2x), peaks at 1.21 times the amplitude.
    expect(maxChest).toBeGreaterThan(LIFE.breath.chestDeg * 1.1);
    expect(maxChest).toBeLessThanOrEqual(LIFE.breath.chestDeg * 1.22);
  });

  it('is still when the setting is off', () => {
    run(1, 10, { ...idle(), shares: lookSharesOf(readLifeSetting({ on: false })) }, (o) => {
      expect(Math.abs(o.breath)).toBe(0);
      expect(Math.abs(o.chestBreath)).toBe(0);
      expect(Math.abs(o.pelvis.side)).toBe(0);
      expect(Math.abs(o.head.yaw)).toBe(0);
    });
  });
});

describe('LifeModel: standing on two legs', () => {
  it('shifts its weight now and then, never past 20 mm plus the sway, and sinks at most 3 mm', () => {
    let maxSide = 0;
    let maxUp = 0;
    let shifts = 0;
    let lastSign = 0;
    run(2, 60, idle(), (o) => {
      maxSide = Math.max(maxSide, Math.abs(o.pelvis.side));
      maxUp = Math.max(maxUp, Math.abs(o.pelvis.up));
      const sign = Math.sign(o.pelvis.side);
      if (Math.abs(o.pelvis.side) > 5 && sign !== lastSign) {
        shifts += 1;
        lastSign = sign;
      }
    });
    expect(maxSide).toBeGreaterThan(7);
    expect(maxSide).toBeLessThan(LIFE.shiftMm[1] + 3);
    expect(maxUp).toBeLessThanOrEqual(LIFE.shiftDropMm + 1e-6);
    // Every 5 to 12 s something changes; in a minute the weight went to the other leg a few times.
    expect(shifts).toBeGreaterThanOrEqual(3);
  });

  it('leaves the pelvis to a clip that has the body, and keeps a little of the head', () => {
    let maxSide = 0;
    let onPerson = 0;
    // Listening: the eyes stay on the person (no glances), so the head settles where the share puts it.
    run(2, 30, { ...idle(), state: 'listening', clip: 1, look: { yaw: 40, pitch: 0 } }, (o) => {
      maxSide = Math.max(maxSide, Math.abs(o.pelvis.side), Math.abs(o.pelvis.roll));
      onPerson = o.head.yaw + o.chestYaw;
    });
    expect(maxSide).toBe(0);
    // The head keeps 35 % of its share under a clip (0.55 * 0.35 * 40 = 7.7 degrees) and,
    // the eyes being off, carries what they cannot reach past 30: 10 degrees.
    expect(onPerson).toBeGreaterThan(7);
    expect(onPerson).toBeLessThan(11);
  });
});

describe('LifeModel: glances', () => {
  /**
   * Glances away over 60 s of idle, at a level.
   *
   * @param level The Life level.
   * @param seed The seed.
   * @returns How many began.
   */
  function glancesIn60s(level: LifeLevel, seed: number): number {
    return run(seed, 60, idle(level)).glances;
  }

  it("glances away and back at the studio's rate: every 4 to 9 s for 0.5 to 1.3 s, Natural", () => {
    // 60 s over a wait of 4 to 9 s plus a hold of 0.5 to 1.3 s plus 0.4 s at rest: 5.6 to 12.2.
    for (const seed of [1, 2, 3, 4, 5]) {
      const n = glancesIn60s('natural', seed);
      expect(n).toBeGreaterThanOrEqual(5);
      expect(n).toBeLessThanOrEqual(12);
    }
  });

  it('glances less often when Calm and more often when Lively', () => {
    const calm = [1, 2, 3].map((s) => glancesIn60s('calm', s)).reduce((a, b) => a + b) / 3;
    const natural = [1, 2, 3].map((s) => glancesIn60s('natural', s)).reduce((a, b) => a + b) / 3;
    const lively = [1, 2, 3].map((s) => glancesIn60s('lively', s)).reduce((a, b) => a + b) / 3;
    expect(calm).toBeLessThan(natural);
    expect(natural).toBeLessThan(lively);
  });

  it('never glances while listening, and looks up and away while thinking', () => {
    expect(run(1, 60, { ...idle(), state: 'listening' }).glances).toBe(0);
    let away = 0;
    run(1, 5, { ...idle(), state: 'thinking' }, (o) => {
      if (o.target === 'away') away += 1;
    });
    expect(away).toBeGreaterThan(0);
  });

  it('keeps how often by the setting: Rarely about three times as often, Often half as often', () => {
    const rarely = run(1, 60, {
      ...idle(),
      shares: shares('natural', { lookUp: 'rarely' }),
    }).glances;
    const often = run(1, 60, { ...idle(), shares: shares('natural', { lookUp: 'often' }) }).glances;
    const sometimes = glancesIn60s('natural', 1);
    expect(rarely).toBeGreaterThan(sometimes);
    expect(often).toBeLessThan(sometimes);
  });

  it('holds a glance for its hold and no longer', () => {
    let longest = 0;
    let since = -1;
    run(3, 60, idle(), (o, t) => {
      if (o.target === 'away') {
        if (since < 0) since = t;
        longest = Math.max(longest, t - since);
      } else since = -1;
    });
    expect(longest).toBeGreaterThan(0.4);
    expect(longest).toBeLessThanOrEqual(LIFE.glanceHoldS[1] + 2 * DT);
  });
});

describe('LifeModel: rest pitch', () => {
  const held = { ...idle(), shares: shares('natural', { eyes: true }) };

  /** Settle the gaze while the target is still held. */
  function settle(input: Omit<LifeIn, 'dt'>): LifeOut {
    return run(1, 3, input).step({ ...input, dt: DT });
  }

  it('levels the face with the head and lets the eyes settle at rest', () => {
    const out = settle({ ...held, restPitch: 15, look: { yaw: 0, pitch: 15 } });
    expect(out.head.pitch).toBeCloseTo(15, 2);
    expect(out.eyes.pitch).toBeCloseTo(0, 2);
    expect(out.head.pitch + out.eyes.pitch).toBeCloseTo(15, 3);
  });

  it.each([
    { pitch: 15, clip: 0, head: 8.25, eyes: 6.75 },
    { pitch: -8, clip: 0, head: -4.4, eyes: -3.6 },
    { pitch: 44, clip: 1, head: 22, eyes: 22 },
  ])(
    'preserves the zero-rest split at $pitch degrees with clip $clip',
    ({ pitch, clip, head, eyes }) => {
      const input = { ...held, look: { yaw: 20, pitch }, clip };
      const explicitZero = new LifeModel(1);
      run(1, 3, input, (out) => {
        expect(explicitZero.step({ ...input, dt: DT, restPitch: 0 })).toStrictEqual(out);
      });
      const out = settle(input);
      expect(out.head.pitch).toBeCloseTo(head, 2);
      expect(out.eyes.pitch).toBeCloseTo(eyes, 2);
    },
  );

  it.each([0, 1])('shares a 10-degree look above level with clip %i', (clip) => {
    const out = settle({ ...held, restPitch: 15, look: { yaw: 0, pitch: 25 }, clip });
    const head = 15 + 0.55 * 10 * (1 - 0.65 * clip);
    expect(out.head.pitch).toBeCloseTo(head, 2);
    expect(out.eyes.pitch).toBeCloseTo(25 - head, 2);
  });

  it.each([15, 25])('lets the eyes reach toward %i degrees with the head switched off', (pitch) => {
    const out = settle({
      ...held,
      shares: { ...held.shares, head: 0 },
      restPitch: 15,
      look: { yaw: 0, pitch },
    });
    expect(out.head.pitch).toBe(0);
    expect(out.eyes.pitch).toBe(Math.min(pitch, LIFE.eyePitchUp));
  });

  it.each([
    { pitch: 80, head: LIFE.headPitchMax, eyes: LIFE.eyePitchUp },
    { pitch: -80, head: -LIFE.headPitchMax, eyes: -LIFE.eyePitchDown },
  ])(
    'clamps the gaze and spills pitch onto the head at $pitch degrees',
    ({ pitch, head, eyes }) => {
      const out = settle({ ...held, restPitch: 15, look: { yaw: 0, pitch }, clip: 1 });
      expect(out.head.pitch).toBeCloseTo(head, 2);
      expect(out.eyes.pitch).toBeCloseTo(eyes, 2);
    },
  );
});

describe('LifeModel: the look by the setting', () => {
  it('points the face 55 % of the way and turns the body 10 %, the eyes resting while they are off', () => {
    let o: LifeOut | null = null;
    run(
      1,
      6,
      { ...idle(), look: { yaw: 40, pitch: 0 }, shares: shares('natural', { lookUp: 'often' }) },
      (out) => {
        if (out.target === 'person') o = out;
      },
    );
    expect(o).not.toBeNull();
    const out = o as unknown as LifeOut;
    // The face points at 0.55 * 40 = 22 degrees: the chest's 4 (0.1 * 40) and the neck's 18.
    expect(out.chestYaw).toBeCloseTo(4, 0);
    expect(out.head.yaw + out.chestYaw).toBeCloseTo(22, 0);
    expect(out.eyes.yaw).toBe(0);
  });

  it('gives the eyes what is left once the eyes are on', () => {
    let o: LifeOut | null = null;
    run(
      1,
      6,
      {
        ...idle(),
        look: { yaw: 40, pitch: 0 },
        shares: shares('natural', { eyes: true, lookUp: 'often' }),
      },
      (out) => {
        if (out.target === 'person') o = out;
      },
    );
    const out = o as unknown as LifeOut;
    expect(out.eyes.yaw).toBeCloseTo(40 - 22, 0);
  });

  it('turns the head all the way to where the head can go when the head is set to more, and not at all when off', () => {
    let more = 0;
    run(
      1,
      6,
      {
        ...idle(),
        look: { yaw: 40, pitch: 0 },
        shares: shares('natural', { follow: { head: { amount: 'more' } }, lookUp: 'often' }),
      },
      (out) => {
        if (out.target === 'person') more = out.head.yaw + out.chestYaw;
      },
    );
    expect(more).toBeCloseTo(0.715 * 40, 0);
    let off = 1;
    run(
      1,
      6,
      {
        ...idle(),
        look: { yaw: 40, pitch: 0 },
        shares: shares('natural', {
          follow: { head: { on: false }, body: { on: false } },
          lookUp: 'often',
        }),
      },
      (out) => {
        if (out.target === 'person') off = out.head.yaw;
      },
    );
    expect(off).toBe(0);
  });

  it('looks ahead while walking, with a glance back at the person every few seconds', () => {
    let ahead = 0;
    let back = 0;
    run(1, 20, { ...idle(), walking: true, look: { yaw: 30, pitch: 0 } }, (o) => {
      if (o.target === 'ahead') ahead += 1;
      if (o.target === 'person') back += 1;
    });
    expect(ahead).toBeGreaterThan(back);
    expect(back).toBeGreaterThan(0);
  });

  it('dips the head on the stressed syllables while speaking, and not otherwise', () => {
    let dip = 0;
    run(1, 6, { ...idle(), state: 'speaking' }, (o) => {
      dip = Math.min(dip, o.headPitch);
    });
    expect(dip).toBe(0); // no voice, no dips
    const model = new LifeModel(1);
    const S = shares('natural');
    let lowest = 0;
    for (let f = 0; f < 600; f++) {
      const time = f * DT;
      // A syllable every 0.5 s: a burst of loudness for 80 ms.
      const voice = time % 0.5 < 0.08 ? 1 : 0.1;
      const o = model.step({
        dt: DT,
        state: 'speaking',
        voice,
        clip: 0,
        look: { yaw: 0, pitch: 0 },
        walking: false,
        shares: S,
      });
      lowest = Math.min(lowest, o.headPitch);
    }
    expect(lowest).toBeLessThan(-0.5);
    expect(lowest).toBeGreaterThan(-LIFE.nod - 0.1);
  });
});
