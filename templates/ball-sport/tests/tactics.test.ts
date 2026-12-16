import { expect, it } from 'vitest';
import { boot } from './harness';
import { match, roster } from '../src/state';

it('a marked AI passes when outside shooting range', () => {
  const h = boot();
  for (let i = 0; i < 6; i++) h.place(roster[i], -8 + i * 2, 4);
  // The visiting support carries far from its attacking goal, with a home marker nearby.
  h.place(roster[4], 6, 0);
  h.place(roster[0], 7.5, 0);
  h.place(match.ball, 5.4, 0, 4.3);
  match.owner = 4;
  match.lastTeam = 2;
  match.aiClock = 0;
  h.step();
  expect(match.lastPass === 3 || match.lastPass === 5).toBe(true);
  expect(match.owner).toBe(-1);
  expect(h.commands.some((c) => c.tag === 'apply-impulse')).toBe(true);
});

it('AI takes over the original athlete after the human switches', () => {
  const h = boot();
  h.place(match.ball, 4, 0);
  h.place(roster[1], 4.5, 0);
  h.place(roster[0], -5, 0);
  h.place(roster[2], -6, -3);
  match.aiClock = 0;
  h.tap('Tab');
  expect(match.controlled).toBe(1);
  const before = h.bodies.find((b) => b.entity === roster[0])!.x;
  h.step(30);
  expect(h.bodies.find((b) => b.entity === roster[0])!.x).not.toBeCloseTo(before);
});
