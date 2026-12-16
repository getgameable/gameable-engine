/**
 * The game's rules, headless: the guest driven through the test harness with a fake host
 * (no browser, no renderer; a stand-in physics that integrates the walkers). The selector
 * frames the hero in focus and chooses; play puts the hero at the start under the play
 * camera; the walk down the court starts the fight; blows go through the hit hook; the
 * fight won opens the doors and the level ends; a fallen hero gets up again on retry.
 */
import { Health, Transform } from 'gameable';
import { press, release } from 'gameable/test';
import { describe, expect, it } from 'vitest';
import cast from '../src/cast.json';
import { HERO_CENTRE } from '../src/game';
import { state } from '../src/state';
import { fallen, stagger } from '../src/systems/hits';
import { boot, chooseAndPlay, heroesStand } from './harness';

describe('the selector', () => {
  it('spawns every hero of the cast in a row, on a walker each', () => {
    const h = boot();
    const spawns = h.commands.filter((c) => c.tag === 'spawn-character');
    expect(spawns).toHaveLength(cast.heroes.length);
    expect(h.bodies.filter((b) => b.character)).toHaveLength(cast.heroes.length);
    const xs = cast.heroes.map((_, i) => h.body(state.heroes[i]).x);
    for (let i = 1; i < xs.length; i += 1)
      expect((xs[i] ?? 0) - (xs[i - 1] ?? 0)).toBeCloseTo(1.25, 5);
  });

  it('turns every hero on its turntable while they wait', () => {
    const h = boot();
    heroesStand(h);
    const before = Transform.qy[state.heroes[0]] ?? 0;
    h.step(60);
    expect(Transform.qy[state.heroes[0]]).not.toBeCloseTo(before, 3);
  });

  it('frames the hero in focus with the page framing and glides to the next on the arrow', () => {
    const h = boot();
    heroesStand(h);
    h.step(40);
    const first = h.cameras.at(-1)!;
    expect(first.fovYDeg).toBeCloseTo(37.85, 2);
    expect(first.position.x).toBeCloseTo(h.body(state.hero || state.heroes[0]).x, 2);
    expect(first.position.z).toBeCloseTo(3.8, 2);
    h.tap('ArrowRight');
    h.step(60);
    const second = h.cameras.at(-1)!;
    expect(h.hud()?.focus).toBe(1);
    expect(second.position.x).toBeCloseTo(h.body(state.heroes[1]).x, 2);
  });

  it('refuses to choose a hero that has not drawn yet, then chooses it and despawns the others', () => {
    const h = boot();
    h.tell(`setup:${String(cast.heroes.length)},0`);
    h.step(2);
    h.start();
    h.step(2);
    expect(h.hud()?.phase).toBe('select');
    heroesStand(h);
    h.step(2);
    expect(h.hud()?.phase).toBe('play');
    expect(h.commands.filter((c) => c.tag === 'despawn')).toHaveLength(cast.heroes.length - 1);
    expect(state.hero).toBe(state.heroes[state.focus]);
    expect(h.guest.state.player).toBe(state.hero);
  });
});

describe('play', () => {
  it('puts the chosen hero at the start under the play camera from the page', () => {
    const h = boot();
    chooseAndPlay(h);
    expect(h.body(state.hero || state.heroes[0]).z).toBeCloseTo(-2, 2);
    expect(h.body(state.hero || state.heroes[0]).y).toBeCloseTo(HERO_CENTRE, 2);
    const cam = h.cameras.at(-1)!;
    expect(cam.position.y).toBeCloseTo(4.0, 2);
    expect(cam.position.z).toBeCloseTo(h.body(state.hero || state.heroes[0]).z + 9.1, 2);
    expect(cam.fovYDeg).toBeCloseTo(52, 2);
    expect(h.hud()?.objective).toBe('Cross the drowned court');
  });

  it('walks down the route on W and starts the fight past its line', () => {
    const h = boot();
    chooseAndPlay(h);
    press(h.input, 'W');
    h.step(60 * 7);
    release(h.input, 'W');
    h.step(2);
    expect(h.body(state.hero || state.heroes[0]).z).toBeLessThan(-11);
    expect(h.hud()?.enemies).toBe(2);
    expect(h.hud()?.objective).toBe('Cut down the risen soldiers');
    // Every walker other than the chosen hero is a soldier; triggers have sensor bodies.
    const soldiers = h.bodies.filter((b) => b.character && b.entity !== state.hero);
    expect(soldiers).toHaveLength(2);
  });

  it('strikes an enemy in reach through the hit hook, fells it on the second blow, wins the fight, ends the level', () => {
    const h = boot();
    chooseAndPlay(h);
    press(h.input, 'W');
    h.step(60 * 7);
    release(h.input, 'W');
    h.step(2);
    const hero = h.body(state.hero || state.heroes[0]);
    const soldiers = h.bodies.filter((b) => b.character && b.entity !== state.hero);
    for (const s of soldiers) {
      // Stand each soldier just in front of the hero (she faces -Z).
      s.x = hero.x;
      s.z = hero.z - 1.2;
      s.vx = s.vz = 0;
    }
    h.step(2);
    // They strike at once (she reels 0.9 s); she swings in the two seconds before their next blow.
    h.step(60);
    const first = soldiers[0]?.entity ?? 0;
    const healthBefore = Health.current[first] ?? 0;
    h.tap('KeyJ');
    h.step(30);
    expect(Health.current[first]).toBeLessThan(healthBefore);
    expect(stagger[first]).toBeGreaterThan(0);
    // The blow went to the core as its one command, and threw sparks where it landed.
    expect(h.commands.some((c) => c.tag === 'hit-character')).toBe(true);
    const effectOf = (preset: string): boolean =>
      h.commands.some(
        (c) =>
          c.tag === 'effect' &&
          (c.val as { action: string; preset: string }).action === 'play' &&
          (c.val as { preset: string }).preset === preset,
      );
    expect(effectOf('hit-sparks')).toBe(true);
    // Keep them in front and strike until both have fallen.
    for (let swing = 0; swing < 12 && (h.hud()?.enemies ?? 0) > 0; swing += 1) {
      for (const s of soldiers) {
        s.x = hero.x;
        s.z = hero.z - 1.2;
        s.vx = s.vz = 0;
      }
      h.step(60);
      h.tap('KeyJ');
      h.step(50);
    }
    expect(h.hud()?.enemies).toBe(0);
    expect(h.hud()?.fallen).toBe(2);
    expect(fallen[first]).toBeGreaterThan(0);
    // A felled soldier raises dust where it lands.
    expect(effectOf('dust')).toBe(true);
    expect(
      h.hud()?.moment === 'gate-cleared' || h.hud()?.objective.startsWith('The way is open'),
    ).toBe(true);
    // Through the doors: the level ends.
    hero.z = -29.6;
    h.step(40);
    expect(h.hud()?.phase).toBe('won');
    expect(h.hud()?.message).toBe('THE GATE IS YOURS');
  });

  it('fells the hero under enough blows and gets her up again at the start on retry', () => {
    const h = boot();
    chooseAndPlay(h);
    press(h.input, 'W');
    h.step(60 * 7);
    release(h.input, 'W');
    h.step(60 * 2);
    // The soldiers reach her and strike every two seconds; a hundred hit points fall in time.
    h.step(60 * 40);
    expect(h.hud()?.phase).toBe('dead');
    expect(h.hud()?.message).toBe('YOU FELL');
    h.step(60 * 2);
    h.tell('retry');
    h.step(3);
    expect(h.hud()?.phase).toBe('play');
    expect(h.body(state.hero || state.heroes[0]).z).toBeCloseTo(-2, 2);
    expect(h.hud()?.health).toBe(100);
    expect(h.hud()?.enemies).toBe(0);
  });
});
