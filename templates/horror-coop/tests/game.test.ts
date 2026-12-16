import { describe, expect, it } from 'vitest';
import {
  actors,
  addItem,
  countItem,
  endPhase,
  gameState,
  getAttribute,
  Health,
  isDoorOpen,
  moveStatus,
  pawnOf,
  playerControllerOf,
  reportNoise,
  setAttributeBase,
  Transform,
} from 'gameable';
import { run } from '../src/state';
import { boot } from './harness';

function expedition() {
  const h = boot();
  h.key('Enter');
  return h;
}
describe('Night Ledger real guest loop', () => {
  it('waits for the host start contract', () => {
    const h = boot(false);
    h.step(5);
    h.check(() => expect(gameState()!.props.matchState).toBe('waitingToStart'));
  });
  it('routes the local seat through GameMode possession', () => {
    const h = boot();
    h.check((ctx) => expect(pawnOf(playerControllerOf(0)!)).toBe(ctx.player));
    expect(run.phase).toBe('briefing');
  });
  it('begins a timed expedition from briefing', () => {
    const h = expedition();
    expect(run.phase).toBe('expedition');
    h.check(() => expect(gameState()!.props.phaseTimeRemaining).toBeGreaterThan(119));
  });
  it('advances days and raises the cumulative quota', () => {
    const h = expedition();
    h.parkMonster();
    h.key('X');
    expect(run.phase).toBe('extraction');
    h.key('Enter');
    expect(run.day).toBe(2);
    expect(run.quota).toBe(180);
    expect(run.phase).toBe('briefing');
  });
  it('wins after selling enough salvage by the last day', () => {
    const h = expedition();
    h.parkMonster();
    h.act(() => {
      addItem(actors.named('cargo')!, 'core', 3);
    });
    for (let day = 1; day <= 3; day++) {
      h.key('X');
      if (day < 3) {
        h.key('Enter');
        h.key('Enter');
      }
    }
    expect(run.sold).toBe(300);
    expect(run.result).toBe('CONTRACT MET');
  });
  it('loses if the last day quota is missed', () => {
    const h = expedition();
    h.parkMonster();
    for (let day = 1; day <= 3; day++) {
      h.key('X');
      if (day < 3) {
        h.key('Enter');
        h.key('Enter');
      }
    }
    expect(run.result).toBe('CONTRACT LOST');
  });
  it('expires the expedition clock into extraction', () => {
    const h = boot();
    h.act(() => {
      const mode = actors.named('mode')!;
      (mode.props as { phases: { name: string; duration: number | null }[] }).phases = [
        { name: 'briefing', duration: null },
        { name: 'expedition', duration: 0.1 },
        { name: 'extraction', duration: null },
      ];
    });
    h.key('Enter');
    h.parkMonster();
    h.step(10);
    expect(run.phase).toBe('extraction');
  });
  it('does not sell cargo stranded outside the bay at timeout', () => {
    const h = expedition();
    h.parkMonster();
    h.player(6, -5);
    h.act((ctx) => {
      addItem(actors.named('cargo')!, 'core');
      endPhase(ctx);
    });
    expect(run.result).toBe('CONTRACT LOST');
    expect(run.sold).toBe(0);
  });
  it('keeps the archive closed until its lever signal is on', () => {
    const h = expedition();
    h.parkMonster();
    h.check(() => expect(isDoorOpen(actors.named('archiveDoor')!)).toBe(false));
    h.player(-3, 2);
    h.key('E');
    h.step(45);
    h.check(() => expect(isDoorOpen(actors.named('archiveDoor')!)).toBe(true));
  });
  it('collects a Pickup into the bag with value and weight', () => {
    const h = expedition();
    h.parkMonster();
    h.player(-2, 1);
    h.step(3);
    h.check(() => expect(countItem(actors.named('cargo')!, 'relay')).toBe(1));
    expect(run.value).toBe(40);
    expect(run.weight).toBe(3);
  });
  it('applies and removes the overweight moveSpeed effect', () => {
    const h = expedition();
    h.parkMonster();
    h.act(() => addItem(actors.named('cargo')!, 'core', 2));
    h.check(() => expect(getAttribute(actors.named('cargo')!, 'moveSpeed')).toBe(2.25));
    h.key('X');
    h.check(() => expect(getAttribute(actors.named('cargo')!, 'moveSpeed')).toBe(4.5));
  });
  it('extraction sells once and clears the bag', () => {
    const h = expedition();
    h.parkMonster();
    h.act(() => addItem(actors.named('cargo')!, 'spool', 2));
    h.key('X');
    h.key('X');
    expect(run.sold).toBe(130);
    h.check(() => expect(countItem(actors.named('cargo')!, 'spool')).toBe(0));
  });
  it('drains the battery and turns the flashlight off at zero', () => {
    const h = expedition();
    h.parkMonster();
    h.act(() => setAttributeBase(actors.named('cargo')!, 'battery', 0.04));
    h.step(5);
    expect(run.light).toBe(false);
    h.check(() => expect(getAttribute(actors.named('cargo')!, 'battery')).toBe(0));
    h.key('F');
    expect(run.light).toBe(false);
  });
  it('raises fear in darkness and recovers in the light', () => {
    const h = expedition();
    h.parkMonster();
    h.key('F');
    h.step(60);
    let fear = 0;
    h.check(() => {
      fear = getAttribute(actors.named('cargo')!, 'fear');
    });
    expect(fear).toBeGreaterThan(5);
    h.key('F');
    h.step(60);
    h.check(() => expect(getAttribute(actors.named('cargo')!, 'fear')).toBeLessThan(fear));
  });
  it('hears a noise within its radius', () => {
    const h = expedition();
    h.act((ctx) => reportNoise(ctx, { x: 8, y: 1.15, z: -5 }, 1, ctx.player));
    h.step();
    expect(run.heard).toBeGreaterThan(0);
  });
  it('ignores a noise outside its radius', () => {
    const h = expedition();
    h.act((ctx) => reportNoise(ctx, { x: 80, y: 1.15, z: 80 }, 1, ctx.player));
    h.step();
    expect(run.heard).toBe(0);
  });
  it('chases on sight', () => {
    const h = expedition();
    h.player(8, -4);
    h.step(3);
    h.check((ctx) => expect(run.target).toBe(ctx.player));
  });
  it('locker interaction breaks chase and prevents contact death while hiding', () => {
    const h = expedition();
    h.player(-5, 1);
    h.step(2);
    h.key('E');
    expect(run.hidden).toBe(true);
    expect(run.target).toBe(0);
    h.act((ctx) => actors.named('listener')!.setPosition(ctx, { x: -5, y: 1.15, z: 1 }));
    h.step(3);
    expect(run.result).toBe('');
  });
  it('contact kills the player and ends the contract', () => {
    const h = expedition();
    h.player(8, -9);
    h.step(3);
    expect(run.result).toBe('CONTRACT LOST');
    h.check((ctx) => expect(Health.current[ctx.player]).toBe(0));
  });
  it('companions follow and collect nearby salvage', () => {
    const h = expedition();
    h.parkMonster();
    h.act((ctx) => actors.named('mate1')!.setPosition(ctx, { x: 2, y: 1.15, z: 0 }));
    h.step(3);
    h.check(() => expect(countItem(actors.named('mate1')!, 'spool')).toBe(1));
    h.step(30);
    h.check(() => expect(moveStatus(actors.named('mateAI1')!)).toBe('moving'));
  });
  it('companions can be lost to the monster', () => {
    const h = expedition();
    h.act((ctx) => actors.named('mate1')!.setPosition(ctx, { x: 8, y: 1.15, z: -9 }));
    h.step(3);
    h.check(() => expect(actors.named('mate1')!.state.dead).toBe(true));
    expect(run.result).toBe('');
  });
  it('restarts the entire contract with fresh actors, inventory and battery', () => {
    const h = expedition();
    h.player(8, -9);
    h.step(3);
    h.key('R');
    expect(run.result).toBe('');
    expect(run.day).toBe(1);
    expect(run.sold).toBe(0);
    h.check((ctx) => {
      expect(Health.current[ctx.player]).toBe(100);
      expect(getAttribute(actors.named('cargo')!, 'battery')).toBe(100);
      expect(Transform.z[ctx.player]).toBeCloseTo(9);
    });
  });
});
