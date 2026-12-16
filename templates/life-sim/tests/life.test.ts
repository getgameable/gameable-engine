import { describe, expect, it } from 'vitest';
import { actors } from 'gameable';
import { Place } from '../src/actors/Place';
import { requiredRow } from '../src/requiredRow';
import { activity } from '../src/choices';
import { beginTalk, reply } from '../src/conversation';
import { moments, schedules } from '../src/content';
import cast from '../src/cast.json';
import { boot } from './harness';
function talk(h: ReturnType<typeof boot>, choice = 0, who = 0) {
  h.step((ctx) => {
    beginTalk(ctx, who);
  });
  h.step((ctx) => {
    reply(ctx, choice);
  });
}
describe('Little moments guest loop', () => {
  it('waits for the start contract before accepting choices', () => {
    const h = boot();
    h.step((ctx) => {
      expect(activity(ctx, 'work')).toBe(false);
    });
    expect(h.state.day).toBe(0);
    expect(h.state.coins).toBe(0);
    h.start();
    expect(h.state).toMatchObject({ day: 1, moment: 0, actions: 2, phase: 'morning' });
  });
  it('routes E through the placed Interactable activity hook', () => {
    const h = boot();
    h.start();
    h.step(() => {
      const kitchen = actors.ofClass(Place).find((actor) => actor.name === 'kitchen');
      if (!kitchen) throw new Error('Missing kitchen Place');
      kitchen.props.range = 10;
      kitchen.props.facingDegrees = 180;
    });
    h.tap('E');
    expect(h.state).toMatchObject({ hunger: 90, actions: 1, mood: 54 });
  });
  it('spends one action on an activity', () => {
    const h = boot();
    h.start();
    h.step((ctx) => {
      activity(ctx, 'eat');
    });
    expect(h.state.actions).toBe(1);
    expect(h.state.moment).toBe(0);
  });
  it('advances phases after the last action and resets the budget', () => {
    const h = boot();
    h.start();
    h.step((ctx) => {
      activity(ctx, 'eat');
    });
    h.step((ctx) => {
      activity(ctx, 'eat');
    });
    expect(h.state).toMatchObject({ moment: 1, actions: 2, phase: 'afternoon' });
  });
  it('sleep advances exactly one moment with unspent actions', () => {
    const h = boot();
    h.start();
    h.tap('Q');
    expect(h.state).toMatchObject({ day: 1, moment: 1, actions: 2, energy: 100 });
    h.tap('Q');
    h.tap('Q');
    expect(h.state).toMatchObject({ day: 2, moment: 0 });
  });
  it('ends the final evening with all relationship stages, mood trend and traits', () => {
    const h = boot(1);
    h.start();
    talk(h);
    h.tap('Q');
    h.tap('Q');
    h.tap('Q');
    expect(h.state.ended).toBe(true);
    expect(h.state.summary).toContain('Arden: acquaintance');
    for (const who of cast.neighbours) expect(h.state.summary).toContain(who.name);
    expect(h.state.summary).toContain('mood grew brighter');
    expect(h.state.summary).toContain('considerate');
  });
  it('sends every AIController to the schedule TargetPoint each moment', () => {
    const h = boot();
    h.start();
    for (let moment = 0; moment < 3; moment++) {
      h.step(() => {
        for (let i = 0; i < cast.neighbours.length; i++) {
          const target = requiredRow(schedules, cast.neighbours[i].id)[moments[moment]];
          expect(h.state.targets[i]).toBe(actors.named(target)!.entity);
        }
      });
      h.tap('Q');
    }
  });
  it('offers stage and moment dialogue; reply applies effects and costs one action', () => {
    const h = boot();
    h.start();
    h.step((ctx) => {
      expect(beginTalk(ctx, 0)).toBe(true);
    });
    expect(h.state.actions).toBe(2);
    expect(h.state.talking).toBe(0);
    h.tap('1');
    expect(h.state).toMatchObject({ actions: 1, talking: -1, mood: 55, kindness: 1 });
    expect(h.state.closeness[0]).toBe(12);
  });
  it('derives acquaintance and friend stages at the table thresholds', () => {
    const h = boot(7, 10);
    h.start();
    talk(h);
    talk(h);
    talk(h);
    expect(h.state.closeness[0]).toBe(36);
    const out = h.step((ctx) => {
      beginTalk(ctx, 0);
    });
    expect(out.ui).toContain('hoping you would stop by');
  });
  it('negative replies produce rivalry and an outspoken trait', () => {
    const h = boot(1, 10);
    h.start();
    talk(h, 1);
    expect(h.state.closeness[0]).toBe(-12);
    h.tap('Q');
    h.tap('Q');
    h.tap('Q');
    expect(h.state.summary).toContain('Arden: rival');
    expect(h.state.summary).toContain('outspoken');
  });
  it('never immediately repeats a neighbour line, including across moments', () => {
    const h = boot(7, 10);
    h.start();
    h.step((ctx) => {
      beginTalk(ctx, 0);
    });
    const first = h.state.line;
    h.tap('3');
    h.step((ctx) => {
      beginTalk(ctx, 0);
    });
    expect(h.state.line).not.toBe(first);
    const second = h.state.line;
    h.tap('3');
    h.tap('Q');
    h.step((ctx) => {
      beginTalk(ctx, 0);
    });
    expect(h.state.line).not.toBe(second);
  });
  it('selects the same first line from the same seed on a fresh run', () => {
    const a = boot();
    a.start();
    a.step((ctx) => {
      beginTalk(ctx, 2);
    });
    const line = a.state.line;
    a.guest.shutdown();
    const b = boot();
    b.start();
    b.step((ctx) => {
      beginTalk(ctx, 2);
    });
    expect(b.state.line).toBe(line);
  });
  it('eating changes needs and ability clamping prevents overflow', () => {
    const h = boot(7, 10);
    h.start();
    for (let i = 0; i < 3; i++)
      h.step((ctx) => {
        activity(ctx, 'eat');
      });
    expect(h.state).toMatchObject({ hunger: 100, mood: 62, energy: 89, actions: 7 });
  });
  it('working puts coins in the inventory stack and drains energy', () => {
    const h = boot();
    h.start();
    h.step((ctx) => {
      activity(ctx, 'work');
    });
    expect(h.state).toMatchObject({ coins: 4, energy: 55, mood: 47, actions: 1 });
  });
  it('sitting sets the seated tag and movement clears it', () => {
    const h = boot();
    h.start();
    h.step((ctx) => {
      activity(ctx, 'sit', 'bench');
    });
    expect(h.state).toMatchObject({ seated: true, seatedAt: 'bench', actions: 1 });
    h.tap('W');
    expect(h.state).toMatchObject({ seated: false, seatedAt: '' });
  });
  it('marks tired at low energy and forces sleep at zero energy', () => {
    const h = boot(7, 10);
    h.start();
    for (let i = 0; i < 3; i++)
      h.step((ctx) => {
        activity(ctx, 'work');
      });
    expect(h.state).toMatchObject({ energy: 5, tired: true });
    h.step((ctx) => {
      activity(ctx, 'work');
    });
    expect(h.state).toMatchObject({ energy: 100, tired: false, moment: 1, coins: 16, actions: 10 });
    expect(h.state.notice).toContain('Exhausted');
  });
});
