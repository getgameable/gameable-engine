import { describe, expect, it } from 'vitest';
import { boot, earn, timedCatch } from './harness';
import { session } from '../src/state';
import { createRng } from 'gameable';
import { fish } from '../src/content';
import { carryAddress } from '../src/actions';
import { readVisit } from '../src/visit';

it('keeps the carry address for a custom relay under a site prefix', () => {
  const { talk } = readVisit('https://example.test/visit/?talk=/studio/services/visit/');
  expect(carryAddress(talk).href).toBe('https://example.test/studio/motion/carry');
});

describe('Tideglass Commons real guest loop', () => {
  it('gates activities until the shared start event', () => {
    const h = boot(123, 'null', false);
    h.place(0, 0);
    h.command('role:cook');
    expect(h.model.role).toBe('');
    h.startGame();
    h.command('role:cook');
    expect(h.model.role).toBe('cook');
  });
  it('uses third-person keyboard movement', () => {
    const h = boot();
    h.tap('W');
    expect(
      h.commands.some((c) => c.tag === 'move-character' && Math.abs(c.val.desiredVelocity.z) > 0),
    ).toBe(true);
  });
  it.each([
    ['house', -6, 0],
    ['shop', 6, 0],
    ['pier', 0, -8],
  ] as const)('names the %s TriggerBox and its exit', (zone, x, z) => {
    const h = boot();
    h.place(x, z);
    expect(h.model.zone).toBe(zone);
    h.place(0, 3);
    expect(h.model.zone).toBe('commons');
  });
  it('board interaction chooses a role and applies its material', () => {
    const h = boot();
    h.place(0, 0);
    h.tap('E');
    expect(h.model.role).toBe('cook');
    expect(h.model.outfit).toBe('pink');
    expect(
      h.commands.some(
        (c) => c.tag === 'set-material-param' && c.val.entity === h.guest.state.player,
      ),
    ).toBe(true);
  });
  it('rejects job changes away from the board zone and unknown roles', () => {
    const h = boot();
    h.place(6, 0);
    h.command('role:cook');
    expect(h.model.role).toBe('');
    h.place(0, 0);
    h.command('role:missing');
    expect(h.model.role).toBe('');
  });
  it('earns inventory coins only at the correct activity, with a cooldown', () => {
    const h = boot();
    h.place(0, 0);
    h.command('role:cook');
    h.command('work');
    expect(h.model.coins).toBe(0);
    h.place(6, 0);
    h.command('work');
    expect(h.model.coins).toBe(3);
    h.command('work');
    expect(h.model.coins).toBe(3);
    h.step(121);
    h.command('work');
    expect(h.model.coins).toBe(6);
  });
  it('waits a seeded random bite time between one and three seconds', () => {
    const h = boot();
    h.place(0, -8);
    const castAt = h.frame / 60;
    h.command('cast');
    expect(session.bite - castAt).toBeGreaterThanOrEqual(1);
    expect(session.bite - castAt).toBeLessThan(3);
    h.step(30);
    expect(h.model.fishing).toBe('waiting');
    h.step(160);
    expect(h.model.fishing).toBe('reeling');
  });
  it('early reels lose the attempt and permit another cast', () => {
    const h = boot();
    h.place(0, -8);
    h.command('cast');
    h.command('reel');
    expect(h.model.result).toBe('The fish escaped');
    expect(h.model.fishing).toBe('idle');
    h.command('cast');
    expect(h.model.fishing).toBe('waiting');
  });
  it('times out missed bites and cancels casts when leaving the pier', () => {
    const h = boot();
    h.place(0, -8);
    h.command('cast');
    h.step(310);
    expect(h.model.fishing).toBe('idle');
    expect(h.model.result).toBe('The fish escaped');
    h.command('cast');
    h.place(6, 0);
    expect(h.model.fishing).toBe('idle');
  });
  it('selects both species with the authored common-heavy rarity weights', () => {
    const h = boot();
    h.place(0, -8);
    let common = 0,
      rare = 0;
    for (let i = 0; i < 100; i++) {
      h.command('cast');
      if (session.species === 'silverfin') common++;
      else rare++;
      h.command('reel');
    }
    expect(common).toBeGreaterThan(65);
    expect(rare).toBeGreaterThan(5);
  });
  it('a timed successful catch enters inventory and the angler earns coins', () => {
    const h = boot(42);
    h.place(0, 0);
    h.command('role:angler');
    timedCatch(h);
    expect(h.model.result).toMatch(/^Caught /);
    expect(h.model.coins).toBe(2);
    expect(h.model.save.inventory.silverfin + h.model.save.inventory.moonray).toBe(1);
  });
  it('resolves seeded timed reels using each species catch chance', () => {
    const h = boot(),
      rng = createRng(123);
    let common = false,
      rare = false,
      failure = false;
    for (let i = 0; i < 20; i++) {
      const row = fish.pickWeighted(rng, 'weight');
      rng.range(1, 3);
      const caught = rng.float() < row.chance;
      timedCatch(h);
      expect(h.model.result.startsWith('Caught ')).toBe(caught);
      if (row.id === 'silverfin') common = true;
      else rare = true;
      if (!caught) failure = true;
    }
    expect(common && rare && failure).toBe(true);
  }, 30_000);
  it('sells catches at their table price and cannot sell twice', () => {
    const h = boot(42);
    timedCatch(h);
    const save = h.model.save;
    const price = save.inventory.silverfin * 4 + save.inventory.moonray * 12;
    expect(price).toBeGreaterThan(0);
    h.place(6, 0);
    h.command('sell');
    expect(h.model.coins).toBe(price);
    h.command('sell');
    expect(h.model.coins).toBe(price);
    expect(h.model.save.inventory.silverfin).toBe(0);
  });
  it('adopts once at the shop using five inventory coins', () => {
    const h = boot();
    h.place(6, 0);
    h.command('adopt');
    expect(h.model.save.pet).toBe(false);
    earn(h);
    h.command('adopt');
    expect(h.model.coins).toBe(1);
    expect(h.model.save.pet).toBe(true);
    h.command('adopt');
    expect(h.model.coins).toBe(1);
  });
  it('drives the adopted pet toward an offset player target', () => {
    const h = boot();
    earn(h);
    h.command('adopt');
    h.place(-4, 2);
    h.step(60);
    expect(session.petAi).not.toBeNull();
    const ai = session.petAi!.state.aiMovement as { target: { x: number; z: number } };
    expect(ai.target.x).toBeCloseTo(-3);
    expect(ai.target.z).toBeCloseTo(3);
    expect(h.commands.some((c) => c.tag === 'move-character' && c.val.desiredVelocity.x < 0)).toBe(
      true,
    );
  });
  it('decays happiness, purchases food, consumes it to feed and clamps happiness', () => {
    const h = boot();
    earn(h);
    h.command('adopt');
    const initial = h.model.happiness;
    h.step(180);
    expect(h.model.happiness).toBeLessThan(initial);
    h.command('food');
    expect(h.model.coins).toBe(0);
    expect(h.model.save.inventory.food).toBe(1);
    h.command('feed');
    expect(h.model.happiness).toBeGreaterThan(initial);
    expect(h.model.happiness).toBeLessThanOrEqual(100);
    const happiness = h.model.happiness;
    h.command('feed');
    expect(h.model.happiness).toBe(happiness);
  });
  it('changes and saves outfits only in the house', () => {
    const h = boot();
    h.command('outfit:mint');
    expect(h.model.outfit).toBe('pearl');
    h.place(-6, 0);
    h.command('outfit:mint');
    expect(h.model.outfit).toBe('mint');
    expect(h.model.save.outfit).toBe('mint');
  });
  it('visitors navigate between zones and greet nearby players', () => {
    const h = boot();
    h.step(600);
    const visitorBodies = h.bodies.filter((b) => b.entity !== h.guest.state.player);
    expect(visitorBodies.some((b) => Math.abs(b.x - 3) > 1)).toBe(true);
    expect(session.visit).toBe(2);
    expect(h.commands.some((c) => c.tag === 'say')).toBe(true);
  });
  it('round-trips inventory, role, outfit and spawned pet through game data', () => {
    const h = boot();
    earn(h, 3);
    h.command('adopt');
    h.command('food');
    h.place(-6, 0);
    h.command('outfit:mint');
    const saved = structuredClone(h.model.save);
    const restored = boot(123, JSON.stringify(saved));
    expect(restored.model.save).toEqual(saved);
    expect(
      restored.commands.some(
        (c) => c.tag === 'spawn-character' && c.val.entity !== restored.guest.state.player,
      ),
    ).toBe(true);
  });
  it.each(['', '{"saveVersion":2}', '{bad', 'null', '{"saveVersion":1,"coins":-1}'])(
    'starts fresh for incompatible or corrupt data %s',
    (saved) => {
      const h = boot(123, saved);
      expect(h.model.coins).toBe(0);
      expect(h.model.outfit).toBe('pearl');
      expect(h.model.saveReady).toBe(true);
    },
  );
  it('ends the visit, freezes actions, and restarts with belongings retained', () => {
    const h = boot();
    earn(h);
    h.command('leave');
    expect(h.model.ended).toBe(true);
    h.command('work');
    expect(h.model.coins).toBe(6);
    h.tell('restart');
    expect(h.model.ended).toBe(false);
    h.command('work');
    expect(h.model.coins).toBe(9);
    expect(h.model.fishing).toBe('idle');
  });
});
