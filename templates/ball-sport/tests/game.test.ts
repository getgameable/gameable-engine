import { describe, expect, it } from 'vitest';
import { press, release } from 'gameable/test';
import { boot } from './harness';
import { match, roster, targets } from '../src/state';

function clearPitch(h: ReturnType<typeof boot>) {
  for (let i = 0; i < 6; i++) h.place(roster[i], -7 + i * 2, 4.5);
  match.owner = -1;
  match.loose = 0;
  match.aiClock = 100;
}
function own(h: ReturnType<typeof boot>, index = 0) {
  clearPitch(h);
  h.place(roster[index], 0, 0);
  h.place(match.ball, 0.5, 0, 4.3);
  h.step();
  expect(match.owner).toBe(index);
}
function goal(h: ReturnType<typeof boot>, east = true) {
  clearPitch(h);
  h.place(match.ball, east ? 10.5 : -10.5, 0, 4.3);
  h.step();
}

describe('Lantern Court real guest loop', () => {
  it('waits for the start contract and assigns the human through GameMode', () => {
    const h = boot(60, false, false);
    h.step(30);
    expect(h.state().rulesState).toBe('waiting');
    expect(h.team()).toBe(1);
    h.step(1, true);
    expect(h.state().phase).toBe('kickoff');
    h.step(10);
    expect(h.state().phase).toBe('half1');
  });
  it('picks up a nearby low loose ball', () => {
    const h = boot();
    own(h);
  });
  it('dribbles the dynamic ball near moving feet', () => {
    const h = boot();
    own(h);
    press(h.input, 'KeyD');
    h.step(20);
    release(h.input, 'KeyD');
    const player = h.bodies.find((b) => b.entity === roster[0])!;
    const ball = h.bodies.find((b) => b.entity === match.ball)!;
    expect(player.x).toBeGreaterThan(1);
    expect(Math.abs(ball.x - player.x)).toBeLessThan(1.5);
    expect(match.owner).toBe(0);
  });
  it('passes to the teammate nearest the movement aim', () => {
    const h = boot();
    own(h);
    h.place(roster[1], 4, 0);
    h.place(roster[2], 0, -4);
    press(h.input, 'KeyD');
    h.step();
    h.tap('KeyE');
    expect(match.lastPass).toBe(1);
    expect(match.owner).toBe(-1);
    expect(h.commands.some((c) => c.tag === 'apply-impulse')).toBe(true);
  });
  it('charges shots on hold and fires on release with greater power', () => {
    let h = boot();
    own(h);
    press(h.input, 'Space');
    h.step(4);
    release(h.input, 'Space');
    h.step();
    const short = match.lastShot;
    h = boot();
    own(h);
    press(h.input, 'Space');
    h.step(45);
    expect(match.owner).toBe(0);
    expect(match.charge).toBeGreaterThan(0.7);
    release(h.input, 'Space');
    h.step();
    expect(match.lastShot).toBeGreaterThan(short + 3);
    expect(match.owner).toBe(-1);
  });
  it('tackles steal only within range and impose a cooldown', () => {
    const h = boot();
    own(h, 3);
    h.place(roster[0], 0, 0);
    h.tap('KeyQ');
    expect(match.owner).toBe(0);
    expect(match.cooldown[0]).toBeGreaterThan(0.9);
    match.owner = 3;
    h.tap('KeyQ');
    expect(match.owner).toBe(3);
    h.step(65);
    h.place(roster[0], 0, 0);
    h.place(roster[3], 0, 0);
    match.owner = 3;
    h.place(match.ball, 0.3, 0);
    h.tap('KeyQ');
    expect(match.owner).toBe(0);
  });
  it('an out-of-range tackle cannot steal', () => {
    const h = boot();
    own(h, 3);
    h.place(roster[0], -5, 0);
    h.tap('KeyQ');
    expect(match.owner).toBe(3);
  });
  it('goal trigger scores once and gives kickoff to the conceding team', () => {
    const h = boot();
    goal(h);
    expect(h.scores[1]).toBe(1);
    expect(h.scores[2]).toBe(0);
    expect(match.restartTeam).toBe(2);
    expect(match.kickoff).toBeGreaterThan(0);
    expect(h.hud().message).toBe('GOAL');
    h.step(3);
    expect(h.scores[1]).toBe(1);
    expect(h.bodies.find((b) => b.entity === match.ball)?.x).toBe(0);
  });
  it('west goal credits the visitors and restores the home kickoff', () => {
    const h = boot();
    goal(h, false);
    expect(h.scores[2]).toBe(1);
    expect(match.restartTeam).toBe(1);
  });
  it('out of bounds gives a kick-in to the other last-touch team', () => {
    const h = boot();
    clearPitch(h);
    match.lastTeam = 1;
    h.place(match.ball, 2, 6.5, 4.3);
    h.step();
    expect(match.restartTeam).toBe(2);
    expect(h.scores[1]).toBe(0);
    expect(h.hud().message).toBe('KICK-IN');
    expect(h.bodies.find((b) => b.entity === match.ball)?.z).toBe(5.5);
  });
  it('runs both halves to a full-time draw', () => {
    const h = boot(0.5);
    h.step(35);
    expect(h.state().phase).toBe('half2');
    h.step(45);
    expect(h.state().rulesState).toBe('ended');
    expect(h.hud().message).toContain('DRAW');
  });
  it('ends with a home win', () => {
    const h = boot(0.5);
    goal(h);
    h.step(70);
    expect(h.hud().message).toContain('YOU WIN');
  });
  it('ends with a home loss', () => {
    const h = boot(0.5);
    goal(h, false);
    h.step(70);
    expect(h.hud().message).toContain('COMETS WIN');
  });
  it('tied sudden death waits for the next goal', () => {
    const h = boot(0.3, true);
    h.step(45);
    expect(h.state().rulesState).toBe('inProgress');
    goal(h);
    h.step(2);
    expect(h.state().rulesState).toBe('ended');
    expect(h.hud().message).toContain('YOU WIN');
  });
  it('AI seeks the ball while defenders hold formation', () => {
    const h = boot();
    clearPitch(h);
    h.place(match.ball, 2, 0);
    match.aiClock = 0;
    h.step(2);
    expect(targets[5].x).toBeCloseTo(2);
    expect(targets[3].x).toBeGreaterThan(5);
    const before = h.bodies.find((b) => b.entity === roster[5])!.z;
    h.step(12);
    expect(h.bodies.find((b) => b.entity === roster[5])!.z).toBeLessThan(before);
  });
  it('AI shoots when in range', () => {
    const h = boot();
    own(h, 5);
    h.place(roster[5], -5, 0);
    h.place(match.ball, -5.5, 0);
    match.aiClock = 0;
    h.step();
    expect(match.lastShot).toBeGreaterThan(7);
    expect(match.owner).toBe(-1);
  });
  it('switches possession to the teammate nearest the ball', () => {
    const h = boot();
    clearPitch(h);
    h.place(roster[1], 0, 0);
    h.place(roster[2], 5, 4);
    h.place(match.ball, 0.5, 0);
    h.tap('Tab');
    expect(match.controlled).toBe(1);
    expect(h.pawn()).toBe(roster[1]);
  });
  it('toggles broadcast and follow cameras', () => {
    const h = boot();
    h.tap('KeyC');
    expect(match.follow).toBe(true);
    expect(h.hud().text.player).toContain('Follow');
    h.tap('KeyC');
    expect(match.follow).toBe(false);
  });
  it('restarts a finished match with clean scores and kickoff', () => {
    const h = boot(0.4);
    goal(h);
    h.step(60);
    expect(h.state().rulesState).toBe('ended');
    h.tap('KeyR');
    h.step(3);
    expect(h.scores[1]).toBe(0);
    expect(h.scores[2]).toBe(0);
    expect(h.state().rulesState).toBe('inProgress');
    expect(match.restartTeam).toBe(1);
  });
});
