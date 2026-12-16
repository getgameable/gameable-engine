import { expect, it } from 'vitest';
import { applyDamage, endPhase, gameState, getAttribute, countItem } from 'gameable';
import { boot } from './harness';
import { buildSave } from '../src/persistence';
import { parseSave } from '../src/save';
import { fire, night, supplies } from './scenario';
function record(e: ReturnType<typeof boot>): string {
  let raw = '';
  e.run((ctx) => {
    raw = JSON.stringify(buildSave(ctx));
  });
  expect(parseSave(raw)).not.toBeNull();
  return raw;
}
it('resumes a later day countdown and keeps full durations for following phases', () => {
  const rules = { nights: 3, daySeconds: 2, duskSeconds: 1, nightSeconds: 2 };
  const e = boot(rules);
  night(e);
  e.run(endPhase);
  e.step(65);
  const raw = record(e),
    saved = parseSave(raw)!;
  expect(saved.night).toBe(2);
  expect(saved.phase).toBe('day');
  e.guest.shutdown();
  const next = boot(rules, true, raw);
  next.step();
  expect(next.read(() => next.camp().state.night)).toBe(2);
  expect(next.read(() => gameState()!.props.phaseTimeRemaining)).toBeCloseTo(
    2 - saved.phaseElapsed,
    1,
  );
  next.step(Math.ceil((2 - saved.phaseElapsed) * 60));
  expect(next.read(() => next.camp().state.phase)).toBe('dusk');
  expect(next.read(() => gameState()!.props.phaseTimeRemaining)).toBeGreaterThan(0.9);
  next.run(endPhase);
  next.run(endPhase);
  expect(next.read(() => next.camp().state.night)).toBe(3);
  expect(next.read(() => gameState()!.props.phaseTimeRemaining)).toBe(2);
});
it('resumes downed state without losing half the bag again and wakes next morning', () => {
  const e = boot();
  supplies(e, 9);
  night(e);
  e.run((ctx) => applyDamage(ctx, e.camp(), 100));
  e.step();
  const raw = record(e);
  e.guest.shutdown();
  const next = boot({}, true, raw);
  next.step(10);
  expect(next.read(() => next.camp().state.downed)).toBe(true);
  expect(next.read(() => next.camp().state.deaths)).toBe(1);
  expect(next.read(() => countItem(next.camp(), 'wood'))).toBe(4);
  next.run(endPhase);
  next.step();
  expect(next.read(() => next.camp().state.downed)).toBe(false);
  expect(next.read(() => getAttribute(next.camp(), 'health'))).toBe(100);
});
it('keeps a won run completed on reload and New run starts fresh', () => {
  const rules = { nights: 1, daySeconds: 0.1, duskSeconds: 0.1, nightSeconds: 0.1 };
  const e = boot(rules);
  e.step(30);
  const raw = record(e);
  e.guest.shutdown();
  const next = boot(rules, true, raw);
  next.step(30);
  expect(next.read(() => next.camp().state.won)).toBe(true);
  expect(next.read(() => gameState()!.props.rulesState)).toBe('ended');
  next.guest.shutdown();
  const fresh = boot(rules);
  expect(fresh.read(() => fresh.camp().state.won)).toBe(false);
});
it('starts fresh when structurally valid data exceeds inventory or current rule limits', () => {
  const e = boot();
  fire(e);
  const saved = parseSave(record(e))!;
  e.guest.shutdown();
  for (const patch of [{ items: [0, 0, 0, 17, 0, 0, 0] }, { night: 6 }, { phaseElapsed: 1000 }]) {
    const next = boot({}, true, JSON.stringify({ ...saved, ...patch }));
    expect(next.read(() => next.camp().state.fire)).toBe(false);
    expect(next.read(() => countItem(next.camp(), 'wood'))).toBe(0);
    expect(next.read(() => next.camp().state.night)).toBe(1);
    next.guest.shutdown();
  }
});
