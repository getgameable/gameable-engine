/**
 * The brief's ten required playthroughs, played on the game's own day with a stand-in world: no browser, no
 * renderer. Each walks Saskia through the office, answers as its route says, and checks what the brief asks for.
 */
import { describe, expect, it } from 'vitest';

import { SCRIPT, callbacks, goodEnding } from '../src/day/rules';
import { afternoon, doCallback, escape, fetchBox, helpNigel, lunchSeat, morning, opening, tellJimmy, toLunch } from './steps';
import { Player } from './world';

const played = (p: Player, id: string): boolean => p.day.state.seen.includes(id);

describe("the brief's ten playthroughs", () => {
  it('1. honest: admit, a friendly boundary, take the call, approve the proof, negotiate, the concert', () => {
    const p = new Player();
    opening(p, 'admit', 'argue');
    p.choose('admit');
    morning(p, 'take');
    doCallback(p);
    tellJimmy(p);
    fetchBox(p);
    toLunch(p);
    lunchSeat(p, 'nigel', 'boundary');
    afternoon(p, 'skip');
    escape(p, 'front', ['meg']);
    expect(p.flags.permission).toBe(true);
    expect(p.flags.lunchBoundary).toBe('clear');
    expect(p.flags.proof).toBe('approved');
    expect(p.flags.callback).toBe('resolved');
    expect(p.day.view().ending?.success).toBe(true);
  });

  it('2. avoidance: the car excuse, a distraction, a lunch, earned cover, the long lunch, repairs, out early', () => {
    const p = new Player();
    opening(p, 'samples', 'argue');
    p.choose('samples');
    morning(p, 'take', 'today');
    fetchBox(p);
    tellJimmy(p);
    toLunch(p);
    lunchSeat(p, 'nigel', 'boundary', 'nigel');
    expect(p.flags.longLunch).toBe(true);
    expect(p.flags.lunchCover).toBe('nigel');
    afternoon(p, 'skip');
    expect(p.flags.falsePromise).toBe('fixed');
    escape(p, 'back', ['nigel']);
    expect(p.flags.raceMethod).toBe('argument');
    expect(p.flags.arrival).toBe('samples');
    expect(p.day.view().ending?.success).toBe(true);
    expect(p.day.state.ending).toBe('legend');
  });

  it('3. consequences: samples neglected, the call passed to Nigel unbriefed, back late from lunch', () => {
    const p = new Player();
    opening(p, 'samples', 'hurry');
    p.choose('samples');
    morning(p, 'nigel');
    toLunch(p);
    expect(played(p, 's3_samples_missing')).toBe(true);
    expect(p.day.state.know.meg).toContain('no_samples');
    expect(played(p, 's3_callback_heard')).toBe(true);
    lunchSeat(p, 'jimmy', 'agree', 'nocover');
    p.card();
    p.go('sas_in');
    p.until(() => played(p, 's3_return_none'), 30, 'Meg on the long lunch');
    p.settle();
    expect(p.day.state.know.meg).toContain('lied_lunch');
    expect(p.day.state.suspicion).toBeGreaterThanOrEqual(45);
    p.settle();
    afternoon(p, 'skip');
    expect(p.flags.falsePromise).toBe('fixed');
    escape(p, 'back');
    expect(p.day.state.ending).not.toBeNull();
  });

  it('4. bathroom: smoking and declining both finish the day; the smoke changes a later encounter', () => {
    for (const bath of ['smoke', 'breathe'] as const) {
      const p = new Player();
      opening(p, 'admit', 'stockroom');
      p.choose('admit');
      morning(p, 'take');
      doCallback(p);
      tellJimmy(p);
      toLunch(p);
      lunchSeat(p, 'jimmy', 'engage');
      afternoon(p, bath, 'favor');
      if (bath === 'smoke') expect(p.flags.smell).toBe('strong');
      else expect(p.flags.smell).toBeUndefined();
      escape(p, 'front');
      // Relaxed, Jimmy's crisis sounds interesting: the proof scene opens differently.
      expect(played(p, 's4_jimmy_relaxed')).toBe(bath === 'smoke');
      expect(p.day.state.ending).not.toBeNull();
    }
  });

  it('5. Nigel: helped he keeps Meg busy; humiliated he calls her out; a polite no keeps him friendly; a new day forgets', () => {
    const helped = new Player();
    opening(helped, 'admit', 'hurry');
    helped.choose('admit');
    morning(helped, 'take');
    helpNigel(helped);
    expect(Number(helped.flags.nigelTrust)).toBeGreaterThanOrEqual(2);
    doCallback(helped);
    toLunch(helped);
    lunchSeat(helped, 'nigel', 'boundary');
    afternoon(helped, 'skip');
    escape(helped, 'front', ['nigel']);
    expect(helped.flags.exitHelp).toBe('nigel');
    expect(played(helped, 's6_nigel_distract')).toBe(true);

    const hurt = new Player();
    opening(hurt, 'admit', 'argue');
    hurt.choose('admit');
    morning(hurt, 'take');
    doCallback(hurt);
    toLunch(hurt);
    lunchSeat(hurt, 'nigel', 'humiliate');
    expect(Number(hurt.flags.nigelTrust)).toBeLessThanOrEqual(0);
    afternoon(hurt, 'skip');
    escape(hurt, 'back');
    expect(played(hurt, 's6_nigel_expose')).toBe(true);

    const fresh = new Player();
    expect(fresh.flags.nigelTrust).toBe(1);
    expect(fresh.day.state.seen).not.toContain('s3_nigel');
  });

  it('6. failure: suspicion to 100, the confrontation with the evidence, the one rescue, then fired', () => {
    const p = new Player();
    opening(p, 'front', 'hurry');
    p.choose('front');
    morning(p, 'nigel');
    p.until(() => p.day.playing() === 's2_log', 160, 'Meg with the log');
    p.choose('blame');
    toLunch(p);
    lunchSeat(p, 'betsy', 'fake', 'nocover');
    p.card();
    p.go('sas_in');
    p.until(() => played(p, 's3_return_none'), 30, 'Meg on the long lunch');
    p.settle();
    afternoon(p, 'smoke', 'mediate');
    // At four she takes her bag and walks out past Meg, owning up every time Meg stops her.
    p.go('sas_in');
    p.go([0.9, -4.95]);
    p.use();
    p.settle();
    p.card();
    for (let i = 0; i < 14 && p.day.state.ending === null; i++) {
      p.go('hall', 40);
      p.goTo('meg');
      p.tick(1);
      for (let k = 0; k < 6; k++) {
        p.settle();
        const ids = p.day.choiceIds();
        if (ids.length === 0) break;
        p.choose(ids.includes('honest') ? 'honest' : ids.includes('proof') ? 'proof' : ids.includes('sorry') ? 'sorry' : ids[0]);
      }
      p.go('cor_mid', 40);
      p.tick(26);
    }
    expect(p.flags.warningGiven).toBe(true);
    expect(played(p, 'confront')).toBe(true);
    expect(p.flags.warningUsed).toBe(true);
    expect(p.day.state.ending).toBe('fired');
    expect(p.day.view().ending?.success).toBe(false);
  });

  it('7. lunch: each seat has its story, its answers, a way out and a later consequence', () => {
    const a = new Player();
    opening(a, 'admit', 'argue');
    a.choose('admit');
    morning(a, 'take');
    toLunch(a);
    lunchSeat(a, 'nigel', 'boundary');
    expect(Number(a.flags.nigelTrust)).toBeGreaterThanOrEqual(2);
    const b = new Player();
    opening(b, 'admit', 'argue');
    b.choose('admit');
    morning(b, 'take');
    doCallback(b);
    toLunch(b);
    lunchSeat(b, 'betsy', 'listen');
    expect(b.flags.megClamped).toBe(true);
    afternoon(b, 'skip');
    escape(b, 'front');
    expect(b.day.view().ending?.success).toBe(true);
    const c = new Player();
    opening(c, 'admit', 'argue');
    c.choose('admit');
    morning(c, 'take');
    doCallback(c);
    toLunch(c);
    lunchSeat(c, 'jimmy', 'engage');
    afternoon(c, 'skip', 'favor');
    expect(c.flags.proofBy).toBe('jimmy');
    const stories = ['s3_nigel', 's3_bg', 's3_jimmy'].map((id) => SCRIPT.nodes[id].say.map((l) => l[2]).join(' '));
    expect(new Set(stories).size).toBe(3);
  });

  it('8. the deadline: the pickup in time is the concert; staying in is missed; choices hold the clock', () => {
    const p = new Player();
    opening(p, 'admit', 'argue');
    p.choose('admit');
    morning(p, 'take');
    doCallback(p);
    toLunch(p);
    lunchSeat(p, 'jimmy', 'engage');
    afternoon(p, 'skip', 'favor');
    const checkpoint = p.day.snapshot();
    escape(p, 'front', ['meg']);
    expect(p.day.view().ending?.success).toBe(true);
    const q = new Player();
    q.day.load(checkpoint);
    q.go([0.9, -4.95]);
    q.use();
    q.settle();
    q.card();
    expect(q.day.state.countdown).toBe(180);
    for (let i = 0; i < 400 && q.day.state.ending === null; i++) {
      q.tick(0.5);
      const ids = q.day.choiceIds();
      if (ids.length > 0) q.choose(ids.includes('count') ? 'count' : ids[0]);
    }
    expect(q.day.state.ending).toBe('missed');
    const r = new Player();
    r.day.load(checkpoint);
    r.go([0.9, -4.95]);
    r.use();
    r.settle();
    r.card();
    r.until(() => r.day.choiceIds().length > 0, 60, 'Boss Man with his envelopes');
    const held = r.day.state.countdown;
    r.tick(10);
    expect(r.day.state.countdown).toBe(held);
  });

  it('9. persistence: a save after lunch and after the proof brings back the same day', () => {
    const p = new Player();
    opening(p, 'samples', 'argue');
    p.choose('samples');
    morning(p, 'take', 'today');
    toLunch(p);
    lunchSeat(p, 'nigel', 'partner');
    p.card();
    p.tick(1);
    const afterLunch = p.day.snapshot();
    const q = new Player();
    expect(q.day.load(afterLunch)).toBe(true);
    expect(q.day.state.suspicion).toBe(p.day.state.suspicion);
    expect(q.day.state.tasks).toEqual(p.day.state.tasks);
    expect(q.flags.falsePromise).toBe('open');
    for (const w of ['meg', 'nigel', 'boss'] as const) {
      expect(q.world.at[w][0]).toBeCloseTo(p.world.at[w][0], 2);
      expect(q.world.at[w][1]).toBeCloseTo(p.world.at[w][1], 2);
    }
    p.until(() => p.day.playing() === 's4_boss', 60, 'Boss Man');
    p.choose('yay');
    p.settle();
    p.goTo('jimmy');
    p.use();
    p.until(() => p.day.choiceIds().includes('mediate'), 60, 'the proof');
    p.choose('mediate');
    p.until(() => p.day.view().proof !== null, 30, 'the proof task');
    p.tick(1 / 60, { choice: 2 });
    p.settle();
    const afterProof = p.day.snapshot();
    const r = new Player();
    r.day.load(afterProof);
    expect(r.flags.proof).toBe('approved');
    expect(goodEnding(r.day.state)).toBe(goodEnding(p.day.state));
    expect(callbacks(r.day.state)).toEqual(callbacks(p.day.state));
  });

  it('10. resilience: no voice, skipped lines, hammered keys, a paused clock and stuck walkers never block the day', () => {
    const p = new Player();
    opening(p, 'admit', 'argue');
    for (let i = 0; i < 40; i++) p.tick(1 / 60, { use: true });
    p.choose('admit');
    p.world.blocked = true;
    morning(p, 'take');
    doCallback(p);
    fetchBox(p);
    const s = p.day.state.suspicion;
    for (let i = 0; i < 30; i++) p.use();
    expect(p.day.state.suspicion).toBe(s);
    expect(p.day.state.applied.filter((k) => k === 's2_box_betsy').length).toBe(1);
    toLunch(p);
    lunchSeat(p, 'jimmy', 'engage');
    afternoon(p, 'skip', 'favor');
    p.world.blocked = false;
    escape(p, 'back');
    expect(p.day.state.ending).not.toBeNull();
  });
});

describe('the script', () => {
  it('every line has a speaker of the seven, an id and words', () => {
    for (const n of Object.values(SCRIPT.nodes))
      for (const l of [...n.say, ...(n.choices ?? []).flatMap((c) => c.say)]) {
        expect(['saskia', 'meg', 'granny', 'betsy', 'jimmy', 'nigel', 'boss']).toContain(l[0]);
        expect(l[1].length).toBeGreaterThan(3);
        expect(l[2].length).toBeGreaterThan(0);
      }
  });
  it('no choice offers more than four answers', () => {
    for (const n of Object.values(SCRIPT.nodes)) expect((n.choices ?? []).length).toBeLessThanOrEqual(4);
  });
});
