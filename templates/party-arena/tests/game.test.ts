import { describe, expect, it } from 'vitest';
import { gameState, playerStateOf, Transform, actors, endPhase } from 'gameable';
import { boot } from './harness';
import { roundState } from '../src/content';
import { roster, aliveCount } from '../src/roster';
import { tiles, lanterns } from '../src/arena';
import { attack, goalDone, lightGoal, knockX } from '../src/rules';
import { roleFor } from '../src/hud';
function active() {
  const h = boot();
  h.until('round', 1);
  return h;
}
function hidden() {
  const h = active();
  h.run(() => endPhase(h.ctx));
  h.until('round', 2);
  return h;
}
function isolate(h: ReturnType<typeof boot>) {
  for (let i = 0; i < 6; i++) h.place(i, i * 5, 9.15, 0);
}
describe('Lantern Shuffle real guest loop', () => {
  it('waits for Start before the lobby countdown', () => {
    const h = boot(false);
    h.step(240);
    expect(roundState.round).toBe(0);
  });
  it('advances lobby, timed round, results, next round through GameMode', () => {
    const h = active();
    expect(h.run(() => gameState()?.props.phase)).toBe('round');
    h.run(() => endPhase(h.ctx));
    expect(roundState.phase).toBe('results');
    h.until('lobby', 2);
    expect(roundState.starts).toBe(2);
    expect(roundState.ends).toBe(1);
  });
  it('removes outer and inner tiles at the scheduled times', () => {
    const h = active();
    h.step(7 * 60);
    expect(tiles.filter((t) => t.position.y < 0)).toHaveLength(0);
    h.step(61);
    expect(tiles.filter((t) => t.position.y < 0)).toHaveLength(16);
    h.step(8 * 60);
    expect(tiles.filter((t) => t.position.y < 0)).toHaveLength(24);
  });
  it('shoves the nearest rival and emits knockback movement', () => {
    const h = active();
    isolate(h);
    h.place(1, 1, 9.15, 0);
    h.tap('F');
    expect(knockX[1]).toBeGreaterThan(0);
    expect(h.commands.some((c) => c.tag === 'move-character')).toBe(true);
  });
  it('rejects a shove on cooldown and restores it after two seconds', () => {
    const h = active();
    isolate(h);
    h.place(1, 1, 9.15, 0);
    expect(h.run(() => attack(h.ctx, 0))).toBe(true);
    expect(h.run(() => attack(h.ctx, 0))).toBe(false);
    h.step(121);
    isolate(h);
    h.place(1, 1, 9.15, 0);
    expect(h.run(() => attack(h.ctx, 0))).toBe(true);
  });
  it('KillVolume eliminates the local player without rejoining the round', () => {
    const h = active();
    h.place(0, 0, 4, 0);
    h.step();
    expect(roster[0].alive).toBe(false);
    h.step(20);
    expect(roster[0].alive).toBe(false);
  });
  it('KillVolume destroys and eliminates bot bodies', () => {
    const h = active();
    const entity = roster[2].entity;
    h.place(2, 0, 4, 0);
    h.step();
    expect(roster[2].alive).toBe(false);
    expect(h.run(() => actors.of(entity))).toBeNull();
  });
  it('last survivor ends the round and placement awards mirror seat zero', () => {
    const h = active();
    for (let i = 5; i > 0; i--) {
      h.place(i, 0, 4, 0);
      h.step();
    }
    expect(roundState.phase).toBe('results');
    expect(roster.map((e) => e.points)).toEqual([5, 3, 2, 1, 0, 0]);
    expect(h.run(() => playerStateOf(0)?.props.score)).toBe(5);
  });
  it('survivors tied at timeout share first placement', () => {
    const h = active();
    h.step(24 * 60);
    expect(roundState.phase).toBe('results');
    expect(roster.every((e) => e.points === 5)).toBe(true);
  });
  it('assigns exactly one private seeker and routes local team through GameMode', () => {
    const h = hidden();
    expect(roster.filter((e) => e.role === 'seeker')).toHaveLength(1);
    expect(h.run(() => playerStateOf(0)?.props.team)).toBe(roster[0].team);
    expect(roleFor(0)).toBe(roster[0].role);
    h.step();
    const model = h.hud();
    expect(model.text.role).toBe(`Your role: ${roster[0].role}`);
    expect(JSON.stringify(model)).not.toContain('"team"');
    expect(JSON.stringify(model)).not.toContain('"roles"');
  });
  it('three distinct goals complete the round for runners', () => {
    const h = hidden();
    const runner = roster.find((e) => e.role === 'runner')!;
    for (let g = 0; g < 3; g++) expect(h.run(() => lightGoal(h.ctx, runner.entity, g))).toBe(true);
    expect(roundState.phase).toBe('results');
    expect(roundState.winnerTeam).toBe(1);
  });
  it('rejects duplicate goals and seeker goal interactions', () => {
    const h = hidden();
    const runner = roster.find((e) => e.role === 'runner')!;
    expect(h.run(() => lightGoal(h.ctx, roster[roundState.seeker].entity, 0))).toBe(false);
    expect(h.run(() => lightGoal(h.ctx, runner.entity, 0))).toBe(true);
    expect(h.run(() => lightGoal(h.ctx, runner.entity, 0))).toBe(false);
    expect(roundState.goals).toBe(1);
  });
  it('player E reaches the same goal rule through Interactable', () => {
    const h = hidden();
    // Explicit role setup exercises player input independently of the seeded draw.
    h.run(() => {
      roster[roundState.seeker].role = 'runner';
      roster[1].role = 'seeker';
      roster[0].role = 'runner';
      roundState.seeker = 1;
    });
    const p = lanterns[0].position;
    h.place(0, p.x, 9.15, p.z + 0.5);
    h.tap('E');
    expect(goalDone[0]).toBe(1);
  });
  it('seeker tag eliminates a nearby runner', () => {
    const h = hidden();
    isolate(h);
    const seeker = roundState.seeker;
    const runner = roster.find((e) => e.id !== seeker)!;
    h.place(seeker, 0, 9.15, 0);
    h.place(runner.id, 1, 9.15, 0);
    expect(h.run(() => attack(h.ctx, seeker))).toBe(true);
    expect(runner.alive).toBe(false);
  });
  it('hidden timeout favors the seeker', () => {
    const h = hidden();
    isolate(h);
    // Advance the engine phase clock while bots are held far from goals.
    for (let i = 0; i < 1441 && roundState.phase === 'round'; i++) {
      isolate(h);
      h.step();
    }
    expect(roundState.winnerTeam).toBe(2);
    expect(roundState.phase).toBe('results');
  }, 15000);
  it('AIController moves bots toward the safe center in knock-off', () => {
    const h = active();
    const entity = roster[1].entity,
      x = Transform.x[entity],
      z = Transform.z[entity];
    h.step(45);
    expect(Math.hypot(Transform.x[entity] - x, Transform.z[entity] - z)).toBeGreaterThan(0);
  });
  it('AIController moves runners toward goals in hidden role', () => {
    const h = hidden();
    const bot = roster.find((e) => e.isBot && e.role === 'runner')!;
    const x = Transform.x[bot.entity],
      z = Transform.z[bot.entity];
    h.step(30);
    expect(Math.hypot(Transform.x[bot.entity] - x, Transform.z[bot.entity] - z)).toBeGreaterThan(0);
  });
  it('finishes all five rounds, shows final standings and restarts', () => {
    const h = active();
    for (let r = 1; r <= 5; r++) {
      h.until('round', r);
      h.run(() => endPhase(h.ctx));
      if (r < 5) h.until('lobby', r + 1);
    }
    h.until('podium', 5);
    expect(roundState.ends).toBe(5);
    expect(h.hud().text.podium).not.toBe('');
    expect(aliveCount()).toBeGreaterThan(0);
    h.tap('R');
    h.until('round', 1);
    expect(roster.every((e) => e.points === 0 && e.alive)).toBe(true);
  }, 15000);
});
