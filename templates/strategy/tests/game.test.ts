import { describe, expect, it } from 'vitest';
import { Health, Transform, actors, controllerOf, pawnOf, moveState } from 'gameable';
import { press, release } from 'gameable/test';
import { boot } from './harness';
import cast from '../src/cast.json';
import { party, enemies, selected, rules } from '../src/game';

function screenOf(h: ReturnType<typeof boot>, entity: number) {
  const row = h.hud().text.units.find((u) => u.entity === entity)!;
  return { x: row.x, y: row.y };
}
describe('party command', () => {
  it('boots four cast characters and three AI enemies, a human with no pawn, and visible level meshes', () => {
    const h = boot();
    expect(party).toHaveLength(4);
    expect(enemies).toHaveLength(3);
    for (const e of [...party, ...enemies])
      expect(h.read(() => controllerOf(e)?.class.name)).toBe('AIController');
    expect(
      h.read(() => pawnOf(actors.all().find((a) => a.class.name === 'PlayerController')!)),
    ).toBe(0);
    expect(h.commands.filter((c) => c.tag === 'spawn-character')).toHaveLength(7);
    expect(h.hud().text.started).toBe(false);
    expect(h.outputs.at(-1)?.camera).toBeDefined();
  });
  it('gates orders until start, click selects, Shift adds, double click selects the screen', () => {
    const h = boot();
    h.click(party[0]);
    expect(selected.entities).toHaveLength(0);
    h.start();
    h.click(party[0]);
    expect(selected.entities).toEqual([party[0]]);
    press(h.input, 'ShiftLeft');
    h.click(party[1]);
    expect(selected.entities).toEqual([party[0], party[1]]);
    release(h.input, 'ShiftLeft');
    h.step(20);
    h.click(party[1]);
    h.click(party[1]);
    expect(selected.entities).toHaveLength(4);
  });
  it('box selects through Selection.box and worldToScreen', () => {
    const h = boot();
    h.start();
    const a = screenOf(h, party[0]),
      b = screenOf(h, party[3]);
    h.input.mouse.x = Math.min(a.x, b.x) - 25;
    h.input.mouse.y = Math.min(a.y, b.y) - 25;
    h.input.mouse.pressed = h.input.mouse.buttons = 1;
    h.step();
    h.input.mouse.x = Math.max(a.x, b.x) + 25;
    h.input.mouse.y = Math.max(a.y, b.y) + 25;
    h.input.mouse.buttons = 0;
    h.input.mouse.released = 1;
    h.step();
    expect(selected.entities).toHaveLength(4);
  });
  it.each([1, 2])(
    'orders formation movement on ground with button %s and shows preview',
    (button) => {
      const h = boot();
      h.start();
      h.click(party[0]);
      h.click(party[0]);
      h.input.mouse.x = 500;
      h.input.mouse.y = 450;
      h.step();
      expect(h.hud().text.pathCount).toBeGreaterThan(1);
      expect(h.hud().text.destination.visible).toBe(true);
      const before = party.map((e) => Transform.z[e]);
      h.click(0, button, 500, 450);
      h.step(90);
      expect(party.some((e, i) => Math.abs(Transform.z[e] - before[i]) > 0.5)).toBe(true);
      const ends = h.read(() =>
        party.map((e) =>
          JSON.stringify((actors.of(e)!.state.commandMove as { target: unknown }).target),
        ),
      );
      expect(new Set(ends).size).toBe(4);
    },
  );
  it('attacks selected enemy, removes defeated units and wins', () => {
    const h = boot();
    h.start();
    h.click(party[0]);
    for (const e of enemies) {
      Transform.x[e] = Transform.x[party[0]];
      Transform.z[e] = Transform.z[party[0]] - 1;
      Health.current[e] = rules.damage;
      h.click(e);
      h.step(75);
    }
    h.step();
    expect(h.hud().text.phase).toBe('won');
  });
  it('enemy squad pursues and strikes the party in real time', () => {
    const h = boot();
    h.start();
    const e = enemies[0];
    h.step(2);
    expect(h.read(() => moveState(e))).toBe('moving');
    Transform.x[e] = Transform.x[party[0]];
    Transform.z[e] = Transform.z[party[0]] - 1;
    const before = Health.current[party[0]];
    h.step(3);
    expect(Health.current[party[0]]).toBeLessThan(before);
  });
  it('portraits select, touch tap issues a move, and gamepad A selects with the virtual cursor', () => {
    const h = boot();
    h.start();
    h.tell('portrait:2');
    expect(selected.entities).toEqual([party[2]]);
    h.tap('Tap');
    expect(h.read(() => moveState(party[2]))).toBe('moving');
    h.input.gamepads.push({
      index: 0,
      connected: true,
      axes: new Float32Array([0, 0, 0, 0]),
      buttons: 1,
      pressed: 1,
      released: 0,
    });
    h.step();
    expect(h.hud().text.pad).toBe(true);
    const point = screenOf(h, party[0]);
    h.input.gamepads[0].axes = new Float32Array([
      0,
      0,
      (point.x - 500) / 200,
      (point.y - 400) / 200,
    ]);
    h.step(20);
    h.input.gamepads[0].axes = new Float32Array(4);
    h.input.gamepads[0].pressed = 1;
    h.step();
    expect(selected.entities).toEqual([party[0]]);
  });
  it('turn mode limits orders to the active unit and caps travel, then Space advances initiative', () => {
    const h = boot();
    h.start();
    h.tell('toggle-turns');
    // Enemy turns finish themselves; advance until a party turn.
    for (let n = 0; n < 8 && !party.includes(h.hud().text.active); n++) h.step(245);
    const active = h.hud().text.active;
    expect(party).toContain(active);
    const before = { x: Transform.x[active], z: Transform.z[active] };
    h.click(0, 2, 800, 650);
    h.step(180);
    expect(
      Math.hypot(Transform.x[active] - before.x, Transform.z[active] - before.z),
    ).toBeLessThanOrEqual(rules.movement + 0.15);
    expect(h.hud().text.movement).toBeLessThan(rules.movement);
    h.tap('Space');
    expect(h.hud().text.active).not.toBe(active);
  });
  it('resets selection and phase on a fresh boot', () => {
    const h = boot();
    h.start();
    h.tell('portrait:0');
    h.step();
    expect(h.hud().text.pathCount).toBeGreaterThan(0);
    const second = boot();
    expect(second.hud().text.pathCount).toBe(0);
    expect(second.hud().text.drag).toBe(false);
    expect(selected.entities).toHaveLength(0);
    expect(second.hud().text.phase).toBe('ready');
  });
});

describe('initiative rules', () => {
  function partyTurn(h: ReturnType<typeof boot>) {
    h.start();
    h.tell('toggle-turns');
    for (let i = 0; i < 8 && !party.includes(h.hud().text.active); i++) h.step(245);
    return h.hud().text.active;
  }
  it('rejects inactive party orders and allows only one attack on a turn', () => {
    const h = boot();
    const active = partyTurn(h);
    const inactive = party.find((e) => e !== active)!;
    h.tell(`portrait:${party.indexOf(inactive)}`);
    h.click(0, 2, 500, 500);
    expect(h.read(() => moveState(inactive))).not.toBe('moving');
    h.tell(`portrait:${party.indexOf(active)}`);
    const target = enemies[0];
    Transform.x[target] = Transform.x[active];
    Transform.z[target] = Transform.z[active] - 1;
    const before = Health.current[target];
    h.click(target);
    h.step(2);
    expect(Health.current[target]).toBe(before - rules.damage);
    expect(h.hud().text.action).toBe(false);
    h.click(target);
    h.step(90);
    expect(Health.current[target]).toBe(before - rules.damage);
    h.tell('end-turn');
    expect(h.hud().text.active).not.toBe(active);
  });
  it('clears orders when switching modes and prunes a defeated selected unit', () => {
    const h = boot();
    h.start();
    h.tell('portrait:0');
    h.click(0, 2, 500, 450);
    h.tell('toggle-turns');
    expect(h.read(() => moveState(party[0]))).not.toBe('moving');
    Health.current[party[0]] = 0;
    h.step();
    expect(selected.has(party[0])).toBe(false);
    h.tell('toggle-turns');
    expect(h.hud().text.turnBased).toBe(false);
  });
  it('ends in defeat when the party is eliminated', () => {
    const h = boot();
    h.start();
    for (const e of party) Health.current[e] = 0;
    h.step();
    expect(h.hud().text.phase).toBe('lost');
  });
});

it('supports a three-character cast with three enemy units', () => {
  const fourth = cast.heroes.pop()!;
  try {
    const h = boot();
    h.start();
    expect(party).toHaveLength(3);
    expect(enemies).toHaveLength(3);
    expect(h.hud().text.units.filter((u) => u.hp > 0)).toHaveLength(6);
  } finally {
    cast.heroes.push(fourth);
  }
});
