import { night } from './scenario';
import { endPhase, getAttribute, setAttributeBase } from 'gameable';
import { describe, expect, it } from 'vitest';
import { boot } from './harness';

import { named } from '../src/state';
describe('Ember Clearing real guest loop', () => {
  it('waits for Play before phases and survival drain', () => {
    const e = boot({}, false);
    e.step(180);
    expect(e.read(() => e.camp().state.phase)).toBe('waiting');
    expect(e.read(() => getAttribute(e.camp(), 'hunger'))).toBe(100);
    e.start();
    expect(e.read(() => e.camp().state.phase)).toBe('day');
  });
  it('runs day, dusk, night and repeats as rounds', () => {
    const e = boot();
    expect(e.read(() => e.camp().state.night)).toBe(1);
    e.run(endPhase);
    expect(e.read(() => e.camp().state.phase)).toBe('dusk');
    e.run(endPhase);
    expect(e.read(() => e.camp().state.phase)).toBe('night');
    e.run(endPhase);
    expect(e.read(() => e.camp().state.phase)).toBe('day');
    expect(e.read(() => e.camp().state.night)).toBe(2);
  });
  it('wins exactly after target night and starts a clean new guest run', () => {
    const e = boot({ nights: 2, daySeconds: 0.1, duskSeconds: 0.1, nightSeconds: 0.1 });
    e.step(17);
    expect(e.read(() => e.camp().state.won)).toBe(false);
    e.step(20);
    expect(e.read(() => e.camp().state.won)).toBe(true);
    e.guest.shutdown();
    const next = boot();
    expect(next.read(() => next.camp().state.won)).toBe(false);
    expect(next.read(() => next.camp().state.night)).toBe(1);
  });
  it('changes light and fog props with the phase', () => {
    const e = boot();
    const light = e.read(() => named('sun')!.props.intensity);
    night(e);
    expect(e.read(() => Number(named('sun')!.props.intensity))).toBeLessThan(Number(light));
    expect(e.read(() => named('fog')!.props.fogDensity)).toBe(0.035);
  });
  it('drains hunger periodically', () => {
    const e = boot();
    e.step(125);
    expect(e.read(() => getAttribute(e.camp(), 'hunger'))).toBeLessThan(100);
  });
  it('zero hunger deals periodic starvation damage', () => {
    const e = boot();
    e.run(() => setAttributeBase(e.camp(), 'hunger', 0));
    e.step(125);
    expect(e.read(() => getAttribute(e.camp(), 'health'))).toBeLessThan(100);
  });
  it('loses warmth at night away from fire', () => {
    const e = boot();
    night(e);
    e.place(7, 0);
    e.step(125);
    expect(e.read(() => getAttribute(e.camp(), 'warmth'))).toBeLessThan(100);
  });
});
