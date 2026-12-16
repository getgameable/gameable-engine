/**
 * The fight pack: the strikes read against the rules, the takes checked, the power versions and the styles.
 */
import { describe, expect, it } from 'vitest';

import { decodeMotionSet, encodeMotionSet, readMotionBinaryHeader } from '../motionBinary';
import { fightMoves, parseFightPack, powerOf, strikeOf } from './fightPack';

const take = (name: string, frames: number) => ({
  name,
  module: 'strikes',
  fps: 30,
  frames,
  bones: {},
  root: [],
});
const jab = {
  id: 'jab',
  name: 'Jab',
  take: { name: 'ual_punch_jab', step: 0.7 },
  startup: 5,
  active: 2,
  recovery: 9,
  damage: 4,
  hitstun: 15,
  blockstun: 9,
  level: 'high',
  limb: 'lh',
  radius: 0.1,
  push: 0.12,
  pushBlock: 0.15,
  hitstop: 6,
  strength: 0.25,
  styles: [],
  power: 'powerjab',
  lean: 3,
};
const powerjab = {
  ...jab,
  id: 'powerjab',
  name: 'Power jab',
  take: { name: 'boxing_jab_lead', step: 0.4 },
  power: true,
  startup: 11,
  damage: 8,
  styles: ['boxing'],
  aim: 'body',
  aimWeight: 0.8,
  travel: [{ from: 2, to: 11, dx: 0.05 }],
};
const kick = {
  ...jab,
  id: 'kick',
  name: 'Body kick',
  take: { name: 'kick_mid', from: 5, to: 40 },
  limb: 'rf',
  level: 'mid',
  styles: ['kickboxing', 'mma'],
  launch: { x: 1, y: 2 },
  power: undefined,
};
const plainJab = { ...jab, power: undefined };
const set = (strikes: unknown[]) => ({
  format: 'soma-motion' as const,
  version: 1 as const,
  name: 'fight-test',
  takes: [take('ual_punch_jab', 20), take('boxing_jab_lead', 40), take('kick_mid', 60)],
  fight: { strikes },
});

describe('parseFightPack', () => {
  it('reads the strikes with their frames, takes, numbers, power versions and styles', () => {
    const pack = parseFightPack(set([jab, powerjab, kick]));
    expect(pack.name).toBe('fight-test');
    expect(pack.refused).toEqual([]);
    expect([...pack.strikes.keys()]).toEqual(['jab', 'powerjab', 'kick']);
    const j = strikeOf(pack, 'jab');
    expect(j?.total).toBe(16);
    expect(j?.take).toEqual({ name: 'ual_punch_jab', step: 0.7 });
    expect(j?.lean).toBe(3);
    expect(j?.powerOf).toBe('powerjab');
    expect(powerOf(pack, 'jab')).toBe('powerjab');
    expect(powerOf(pack, 'kick')).toBe('kick');
    expect(strikeOf(pack, 'powerjab')?.power).toBe(true);
    expect(strikeOf(pack, 'powerjab')?.travel).toEqual([{ from: 2, to: 11, dx: 0.05 }]);
    expect(strikeOf(pack, 'kick')?.launch).toEqual({ x: 1, y: 2 });
    expect(strikeOf(pack, 'kick')?.take).toEqual({ name: 'kick_mid', from: 5, to: 40 });
    expect(pack.takes.has('kick_mid')).toBe(true);
  });

  it('leaves out a strike that breaks a rule and says why, never the whole file', () => {
    const pack = parseFightPack(
      set([
        plainJab,
        { ...kick, id: 'nolevel', level: 'knee' },
        { ...kick, id: 'nolimb', limb: 'tail' },
        { ...kick, id: 'notake', take: { name: 'kick_spin' } },
        { ...kick, id: 'pastend', take: { name: 'kick_mid', from: 5, to: 99 } },
        { ...kick, id: 'noframes', startup: 2.5 },
        { ...kick, id: 'orphanpower', power: 'nothing' },
        { ...kick, id: 'jab' },
      ]),
    );
    expect([...pack.strikes.keys()]).toEqual(['jab', 'orphanpower']);
    expect(pack.refused.map((r) => r.id)).toEqual([
      'nolevel',
      'nolimb',
      'notake',
      'pastend',
      'noframes',
      'jab',
      'orphanpower',
    ]);
    expect(pack.refused.find((r) => r.id === 'notake')?.reason).toContain('kick_spin');
    expect(pack.refused.find((r) => r.id === 'pastend')?.reason).toContain('frame');
    expect(strikeOf(pack, 'orphanpower')?.powerOf).toBeUndefined();
  });

  it('refuses a strike whose take has not arrived in a header-only binary', () => {
    const source = {
      ...set([plainJab]),
      takes: [{ ...take('ual_punch_jab', 2), root: [0, 0, 0, 0, 0, 0] }],
    };
    const bytes = encodeMotionSet(source);
    const index = readMotionBinaryHeader(bytes)!;
    for (const end of [index.bodyStart, index.ends[0] - 1]) {
      const decoded = decodeMotionSet(bytes.subarray(0, end));
      expect(decoded.takes).toEqual([]);
      const pack = parseFightPack(decoded);
      expect(pack.strikes.size).toBe(0);
      expect(pack.refused).toEqual([
        { id: 'jab', reason: 'plays a take "ual_punch_jab" the set has not' },
      ]);
    }
    expect(parseFightPack(decodeMotionSet(bytes)).strikes.has('jab')).toBe(true);
  });

  it.each([0, -1, NaN, Infinity])('refuses a take with %s frames', (frames) => {
    const source = set([plainJab]);
    source.takes = [take('ual_punch_jab', frames)];
    const pack = parseFightPack(source);
    expect(pack.strikes.size).toBe(0);
    expect(pack.takes.size).toBe(0);
    expect(pack.refused).toEqual([
      { id: 'jab', reason: 'plays a take "ual_punch_jab" the set has not' },
    ]);
  });

  it('reads the fight block alone, with no takes to check against', () => {
    const pack = parseFightPack({ strikes: [plainJab, kick] });
    expect(pack.strikes.size).toBe(2);
    expect(pack.takes.size).toBe(0);
    expect(pack.refused).toEqual([]);
  });

  it("reads a throw's grab and refuses one whose take the set has not", () => {
    const grab = {
      attacker: 'kick_mid',
      victim: '',
      held: true,
      at: 0,
      slam: 66,
      lies: 66,
      end: 100,
      gap: 0.55,
      reach: 1,
      speed: 1,
      damage: 20,
    };
    const pack = parseFightPack(
      set([
        { ...plainJab, id: 'slam', take: null, grab },
        { ...plainJab, id: 'bad', take: null, grab: { ...grab, attacker: 'gnp' } },
      ]),
    );
    expect(strikeOf(pack, 'slam')?.grab).toEqual(grab);
    expect(strikeOf(pack, 'slam')?.take).toBeNull();
    expect(pack.refused.map((r) => r.id)).toEqual(['bad']);
  });

  it('gives a fighter the strikes of no style and of its own styles', () => {
    const pack = parseFightPack(set([jab, powerjab, kick]));
    expect(fightMoves(pack, ['boxing']).map((s) => s.id)).toEqual(['jab', 'powerjab']);
    expect(fightMoves(pack, ['mma']).map((s) => s.id)).toEqual(['jab', 'kick']);
    expect(fightMoves(pack, []).map((s) => s.id)).toEqual(['jab']);
    expect(fightMoves(pack).map((s) => s.id)).toEqual(['jab', 'powerjab', 'kick']);
  });
});
