import { actors, validateLevel } from 'gameable';
import { describe, expect, it } from 'vitest';
import document from '../src/level.json';
import { levels } from '../src/levels';
import { state } from '../src/state';
import { boot, chooseAndPlay } from './harness';

describe('the action level', () => {
  it('validates the layout and loads every placed actor with its source', () => {
    expect(validateLevel(document)).toEqual(levels.main);
    const placed: { name: string; kind: string; level: string | undefined }[] = [];
    boot(() => {
      for (const actor of actors.all()) {
        if (!actor.source) continue;
        placed.push({ name: actor.name, kind: actor.class.name, level: actor.source.level });
      }
    });
    expect(placed).toHaveLength(document.actors.length);
    expect(placed.every((actor) => actor.level === 'main')).toBe(true);
    expect(placed).toEqual(
      expect.arrayContaining([
        { name: 'playerStart', kind: 'PlayerStart', level: 'main' },
        { name: 'fight', kind: 'TriggerBox', level: 'main' },
        { name: 'exit', kind: 'TriggerBox', level: 'main' },
        { name: 'soldiersLeft', kind: 'Spawner', level: 'main' },
        { name: 'soldiersRight', kind: 'Spawner', level: 'main' },
      ]),
    );
  });

  it('possesses the selected cast member and uses PlayerStart for selection and retry', () => {
    const h = boot((ctx) => {
      actors.named('playerStart')?.setPosition(ctx, { x: 3, y: 1.4, z: -4 });
    });
    const chosen = state.heroes[2];
    h.tell('focus:2');
    chooseAndPlay(h);
    expect(state.hero).toBe(chosen);
    expect(h.guest.state.player).toBe(chosen);
    expect(h.body(chosen).x).toBeCloseTo(3);
    expect(h.body(chosen).y).toBeCloseTo(1.4);
    expect(h.body(chosen).z).toBeCloseTo(-4);
    state.phase = 'dead';
    h.body(chosen).z = -20;
    h.tell('retry');
    h.step(2);
    expect(h.guest.state.player).toBe(chosen);
    expect(h.body(chosen).x).toBeCloseTo(3);
    expect(h.body(chosen).z).toBeCloseTo(-4);
  });

  it('spawns both soldiers at the authored spots together and repeats the encounter after retry', () => {
    const h = boot();
    chooseAndPlay(h);
    const hero = h.body(state.hero);
    hero.z = -11;
    h.step();
    expect(h.hud()?.enemies).toBe(0);
    hero.z = -11.1;
    h.step();
    const soldiers = () => h.bodies.filter((body) => body.character && body.entity !== state.hero);
    expect(soldiers().map((body) => [body.x, body.y, body.z])).toEqual([
      [-2.5, expect.closeTo(0.9), -16],
      [2.5, expect.closeTo(0.9), -18],
    ]);
    expect(h.hud()?.enemies).toBe(2);
    state.phase = 'dead';
    h.tell('retry');
    h.step(2);
    expect(soldiers()).toHaveLength(0);
    expect(h.hud()?.enemies).toBe(0);
    hero.z = -11.1;
    h.step();
    expect(soldiers()).toHaveLength(2);
    expect(h.hud()?.enemies).toBe(2);
  });
});
