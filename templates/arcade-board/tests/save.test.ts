import { expect, it } from 'vitest';
import { readHigh, SAVE_KEY, writeHigh } from '../src/save';
import { boot } from './harness';
import { run } from '../src/game';
it('keeps the record between guest visits through versioned host storage', () => {
  const entries = new Map<string, string>();
  const storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => {
      entries.set(key, value);
    },
  };
  let h = boot();
  h.start();
  h.tell('high:1230');
  writeHigh(storage, run.high);
  h.guest.shutdown();
  h = boot();
  h.tell(`high:${readHigh(storage)}`);
  h.start();
  expect(h.hud().high).toBe(1230);
  expect(run.score).toBe(0);
  entries.set(SAVE_KEY, '{"saveVersion":0,"high":9999}');
  expect(readHigh(storage)).toBe(0);
  entries.set(SAVE_KEY, 'bad json');
  expect(readHigh(storage)).toBe(0);
});
