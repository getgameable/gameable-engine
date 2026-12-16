import { expect, it } from 'vitest';
import { createTime, pauseFor } from './time';
import { createFixedLoop } from './loop';

it('two pause reasons restore the speed only after both end', () => {
  const time = createTime(1 / 60);
  time.timeScale = 0.25;
  const pause = pauseFor(time);
  pause.push('menu');
  pause.push('cutscene');
  pause.push('menu');
  expect(pause.reasons()).toEqual(['menu', 'cutscene']);
  pause.pop('menu');
  expect(time.timeScale).toBe(0);
  pause.pop('missing');
  expect(time.timeScale).toBe(0);
  pause.pop('cutscene');
  expect(time.timeScale).toBe(0.25);
});

it('the host resumes without any guest tick and scale writes cannot defeat owners', () => {
  const time = createTime(1 / 60);
  let ticks = 0;
  const loop = createFixedLoop({
    fixedUpdate: () => {
      ticks++;
    },
  });
  const pause = pauseFor(time);
  loop.step(0);
  pause.push('menu');
  time.timeScale = 0.5;
  loop.timeScale = time.timeScale;
  loop.step(1000 / 60);
  expect(ticks).toBe(0);
  pause.pop('menu');
  expect(time.timeScale).toBe(0.5);
  loop.timeScale = time.timeScale;
  loop.step(50);
  expect(ticks).toBe(1);
});
