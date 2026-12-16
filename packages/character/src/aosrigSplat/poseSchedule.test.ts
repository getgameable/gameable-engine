/**
 * Time-sliced posing: a character's own rate, the scene budget shared in turn, nobody starved, the nearer sooner.
 */
import { describe, expect, it } from 'vitest';

import { createPoseScheduler } from './poseSchedule.js';

describe('a character of its own rate', () => {
  it('poses at 30 a second on a 90 frame clock: one frame in three', () => {
    const s = createPoseScheduler();
    const grants: boolean[] = [];
    for (let f = 0; f < 9; f++)
      grants.push(s.grant({ id: 'a', points: 60_000, distanceM: 2, hz: 30, nowS: f / 90 }));
    expect(grants).toEqual([true, false, false, true, false, false, true, false, false]);
  });

  it('poses every frame at rate 0 and no budget', () => {
    const s = createPoseScheduler();
    for (let f = 0; f < 5; f++)
      expect(s.grant({ id: 'a', points: 1, distanceM: 1, hz: 0, nowS: f / 90 })).toBe(true);
  });
});

describe('the scene budget', () => {
  const ask = (id: string, f: number, distanceM = 2, points = 60_000) => ({
    id,
    points,
    distanceM,
    hz: 0,
    nowS: f / 90,
  });

  it('shares 120k a frame among four 60k heroes two at a time, in turn', () => {
    const s = createPoseScheduler();
    s.setBudgetPoints(120_000);
    const rows: string[] = [];
    for (let f = 0; f < 4; f++) {
      const granted = ['a', 'b', 'c', 'd'].filter((id) => s.grant(ask(id, f)));
      rows.push(granted.join(''));
    }
    // frame 0: a b; frame 1: c d (they waited); frame 2: a b; frame 3: c d
    expect(rows).toEqual(['ab', 'cd', 'ab', 'cd']);
  });

  it('poses one character a frame when the budget is under one character, and still goes round', () => {
    const s = createPoseScheduler();
    s.setBudgetPoints(10_000);
    const rows: string[] = [];
    for (let f = 0; f < 4; f++)
      rows.push(['a', 'b', 'c'].filter((id) => s.grant(ask(id, f))).join(''));
    expect(rows).toEqual(['a', 'b', 'c', 'a']);
  });

  it('lets the nearer character go first among equals, and the one that waited before either', () => {
    const s = createPoseScheduler();
    // frame 0, no budget: both are met
    expect(s.grant(ask('far', 0, 4))).toBe(true);
    expect(s.grant(ask('near', 0, 1))).toBe(true);
    s.setBudgetPoints(60_000);
    // frame 1: neither waited, the far one asks first; the nearer is ranked first and the far one waits
    expect(s.grant(ask('far', 1, 4))).toBe(false);
    expect(s.grant(ask('near', 1, 1))).toBe(true);
    // frame 2: the far one waited a frame: its turn, however near the other is
    expect(s.grant(ask('far', 2, 4))).toBe(true);
    expect(s.grant(ask('near', 2, 1))).toBe(false);
  });

  it('forgets a character that left', () => {
    const s = createPoseScheduler();
    s.setBudgetPoints(60_000);
    s.grant(ask('a', 0));
    s.grant(ask('b', 0));
    s.forget('b');
    expect(s.state().characters.map((c) => c.id)).toEqual(['a']);
  });
});
