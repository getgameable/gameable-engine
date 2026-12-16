import { expect, it } from 'vitest';
import { createQuality } from './quality.js';
import { installDiagnostics } from './diagnostics/store.js';

it('auto starts at medium on mobile and drops after 3 slow seconds with 10 s hysteresis', () => {
  const mobile = createQuality('auto', 'phone');
  expect(mobile.tier).toBe('medium');
  const q = createQuality('auto', 'computer');
  for (let i = 0; i < 89; i++) q.frame(1 / 30);
  expect(q.tier).toBe('high');
  q.frame(1 / 30);
  expect(q.tier).toBe('medium');
  for (let i = 0; i < 299; i++) q.frame(1 / 30);
  expect(q.tier).toBe('medium');
  q.frame(1 / 30);
  expect(q.tier).toBe('low');
  for (let i = 0; i < 900; i++) q.frame(1 / 120);
  expect(q.tier).toBe('low');
  expect(
    installDiagnostics()
      .list()
      .some((d) => d.code === 'GAMEABLE_QUALITY_LOWERED' && d.severity === 'info'),
  ).toBe(true);
});

it('a manual set stops automatic changes, including setting the current tier', () => {
  const q = createQuality();
  q.set(q.tier);
  for (let i = 0; i < 1000; i++) q.frame(0.1);
  expect(q.tier).toBe('high');
  q.set('low');
  expect([q.pixelRatioCap, q.vfxCapacityScale, q.characterBudgetScale]).toEqual([1, 0.35, 0.4]);
});
