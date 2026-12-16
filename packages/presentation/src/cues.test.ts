import { expect, it, vi } from 'vitest';
import { createCues } from './cues.js';
import type { MatchCue } from './models.js';
import { model } from './testing.js';

it('delivers unseen history in order, even on replacement or a stale snapshot; disposes once', () => {
  const emit = vi.fn<(cue: MatchCue) => void>(),
    dispose = vi.fn();
  const cues = createCues({ emit, dispose });
  const race = model();
  race.sfx = {
    sequence: 4,
    events: [
      { sequence: 4, sound: 'finish' },
      { sequence: 2, sound: 'go' },
      { sequence: 3, sound: 'checkpoint' },
    ],
  };
  cues.set(race);
  cues.set(JSON.parse(JSON.stringify(race)) as typeof race);
  expect(emit.mock.calls.map(([cue]) => cue.sound)).toEqual(['go', 'checkpoint', 'finish']);
  // A later snapshot retains old events plus the cue missed between HUD updates.
  race.sfx.events = [...race.sfx.events, { sequence: 5, sound: 'fall' }];
  cues.set(race);
  expect(emit).toHaveBeenCalledTimes(4);
  race.sfx.events = [{ sequence: 1, sound: 'tick' }];
  cues.set(race);
  expect(emit).toHaveBeenCalledTimes(4);
  void cues.dispose();
  void cues.dispose();
  race.sfx.events = [{ sequence: 6, sound: 'go' }];
  cues.set(race);
  expect(emit).toHaveBeenCalledTimes(4);
  expect(dispose).toHaveBeenCalledTimes(1);
});

it('returns the same pending cleanup on repeated disposal', async () => {
  let finish!: () => void;
  const closing = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const dispose = vi.fn(() => closing);
  const cues = createCues({ emit() {}, dispose });
  expect(cues.dispose()).toBe(closing);
  expect(cues.dispose()).toBe(closing);
  expect(dispose).toHaveBeenCalledOnce();
  finish();
  await closing;
});
