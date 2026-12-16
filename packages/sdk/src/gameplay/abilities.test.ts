import { describe, expect, it } from 'vitest';
import {
  createFrameInput,
  createGameConfig,
  createMockHost,
  simulate,
} from '@gameable/test-harness';
import { defineGame, type GameContext } from '../defineGame';
import { createGuest } from '../runtime';
import { createAbilities } from './abilities';

const definitions = [
  { id: 'dash', cooldown: 0.3, charges: 3 },
  { id: 'jump', cooldown: 0 },
];
const ctx = { dt: 0.1 } as GameContext;
function make() {
  return createAbilities({ owners: 2, abilities: definitions });
}

describe('abilities', () => {
  it('starts full, resolves ids and supports numeric indices', () => {
    const skills = make();
    expect(skills.ability('dash')).toBe(0);
    expect(skills.abilityId(1)).toBe('jump');
    expect(skills.charges(0, 'dash')).toBe(3);
    expect(skills.charges(1, 1)).toBe(1);
    expect(skills.ready(0, 0)).toBe(true);
    expect(skills.remaining(0, 0)).toBe(0);
    expect(skills.progress(0, 0)).toBe(1);
  });

  it('spends charges, gates empty abilities and does not restart a running clock', () => {
    const skills = make();
    expect(skills.use(ctx, 0, 'dash')).toBe(true);
    expect(skills.remaining(0, 0)).toBeCloseTo(0.3);
    expect(skills.progress(0, 0)).toBe(0);
    skills.step(ctx);
    expect(skills.progress(0, 0)).toBeCloseTo(1 / 3);
    skills.use(ctx, 0, 0);
    skills.use(ctx, 0, 0);
    const state = skills.snapshot();
    expect(skills.ready(0, 0)).toBe(false);
    expect(skills.use(ctx, 0, 0)).toBe(false);
    expect(skills.snapshot()).toEqual(state);
    expect(skills.remaining(0, 0)).toBe(0.2);
    expect(skills.charges(1, 0)).toBe(3);
    skills.step(ctx);
    skills.step(ctx);
    expect(skills.charges(0, 0)).toBe(1);
    expect(skills.remaining(0, 0)).toBeCloseTo(0.3);
    expect(skills.progress(0, 0)).toBe(0);
    for (let i = 0; i < 6; i += 1) skills.step(ctx);
    expect(skills.charges(0, 0)).toBe(3);
    expect(skills.remaining(0, 0)).toBe(0);
    expect(skills.progress(0, 0)).toBe(1);
    skills.step(ctx);
    expect(skills.charges(0, 0)).toBe(3);
  });

  it('rounds cooldowns once at use and retains dt for the full recharge sequence', () => {
    const skills = createAbilities({
      owners: 1,
      abilities: [{ id: 'x', cooldown: 0.26, charges: 2 }],
    });
    skills.use(ctx, 0, 0);
    skills.step({ dt: 1 } as GameContext);
    skills.use({ dt: 1 } as GameContext, 0, 0);
    expect(skills.remaining(0, 0)).toBe(0.2);
    skills.step(ctx);
    skills.step(ctx);
    expect(skills.charges(0, 0)).toBe(1);
    expect(skills.remaining(0, 0)).toBeCloseTo(0.3);
    skills.refill(0);
    skills.use({ dt: 0.2 } as GameContext, 0, 0);
    expect(skills.remaining(0, 0)).toBe(0.2);
    skills.step(ctx);
    expect(skills.charges(0, 0)).toBe(2);
  });

  it('uses at least one step for zero or sub-step cooldowns', () => {
    for (const cooldown of [0, 0.01]) {
      const skills = createAbilities({ owners: 1, abilities: [{ id: 'x', cooldown }] });
      skills.use(ctx, 0, 'x');
      expect(skills.ready(0, 0)).toBe(false);
      expect(skills.remaining(0, 0)).toBe(0.1);
      skills.step(ctx);
      expect(skills.ready(0, 0)).toBe(true);
    }
  });

  it('notifies for every charge, synchronously in owner then ability order', () => {
    const events: number[][] = [];
    const contexts: GameContext[] = [];
    const skills = createAbilities({
      owners: 2,
      abilities: [
        { id: 'x', cooldown: 0, charges: 2 },
        { id: 'y', cooldown: 0 },
      ],
      onReady: (context, owner, ability) => {
        contexts.push(context);
        events.push([owner, ability, skills.charges(owner, ability)]);
      },
    });
    for (let owner = 1; owner >= 0; owner -= 1) {
      skills.use(ctx, owner, 1);
      skills.use(ctx, owner, 0);
      skills.use(ctx, owner, 0);
    }
    expect(events).toEqual([]);
    skills.step(ctx);
    expect(events).toEqual([
      [0, 0, 1],
      [0, 1, 1],
      [1, 0, 1],
      [1, 1, 1],
    ]);
    skills.step(ctx);
    expect(events.slice(4)).toEqual([
      [0, 0, 2],
      [1, 0, 2],
    ]);
    expect(contexts.every((value) => value === ctx)).toBe(true);
    skills.step(ctx);
    expect(events).toHaveLength(6);
  });

  it('setCooldown applies from the next clock, survives a snapshot and resets', () => {
    const skills = createAbilities({ owners: 1, abilities: [{ id: 'fire', cooldown: 0.3 }] });
    skills.use(ctx, 0, 'fire'); // 3 steps at dt 0.1
    skills.setCooldown('fire', 0.5);
    expect(skills.remaining(0, 'fire')).toBeCloseTo(0.3, 9);
    for (let i = 0; i < 3; i += 1) skills.step(ctx);
    expect(skills.ready(0, 'fire')).toBe(true);
    skills.use(ctx, 0, 'fire');
    expect(skills.remaining(0, 'fire')).toBeCloseTo(0.5, 9);
    const copy = createAbilities({ owners: 1, abilities: [{ id: 'fire', cooldown: 0.3 }] });
    copy.restore(JSON.parse(JSON.stringify(skills.snapshot())));
    copy.refill(0);
    copy.use(ctx, 0, 'fire');
    expect(copy.remaining(0, 'fire')).toBeCloseTo(0.5, 9);
    copy.reset();
    copy.use(ctx, 0, 'fire');
    expect(copy.remaining(0, 'fire')).toBeCloseTo(0.3, 9);
    expect(() => {
      skills.setCooldown('fire', -1);
    }).toThrow();
  });

  it('refills one ability or all for one owner without events', () => {
    let events = 0;
    const skills = createAbilities({
      owners: 2,
      abilities: definitions,
      onReady: () => {
        events += 1;
      },
    });
    skills.use(ctx, 0, 0);
    skills.use(ctx, 0, 1);
    skills.use(ctx, 1, 0);
    skills.refill(0, 'dash');
    expect(skills.charges(0, 0)).toBe(3);
    expect(skills.remaining(0, 0)).toBe(0);
    expect(skills.progress(0, 0)).toBe(1);
    expect(skills.charges(0, 1)).toBe(0);
    skills.refill(0);
    expect(skills.charges(0, 1)).toBe(1);
    expect(skills.charges(1, 0)).toBe(2);
    skills.reset();
    expect(skills.charges(1, 0)).toBe(3);
    skills.step(ctx);
    expect(events).toBe(0);
  });

  it('snapshots are detached and restore preserves active clocks silently', () => {
    let events = 0;
    const skills = createAbilities({
      owners: 2,
      abilities: definitions,
      onReady: () => {
        events += 1;
      },
    });
    skills.use(ctx, 0, 0);
    skills.step(ctx);
    const state: unknown = JSON.parse(JSON.stringify(skills.snapshot()));
    skills.reset();
    skills.restore(state);
    expect(skills.charges(0, 0)).toBe(2);
    expect(skills.remaining(0, 0)).toBe(0.2);
    expect(events).toBe(0);
    skills.step(ctx);
    skills.step(ctx);
    expect(events).toBe(1);
    expect(skills.charges(0, 0)).toBe(3);
    skills.restore(state);
    expect(skills.charges(0, 0)).toBe(2);
  });

  it('validates malformed snapshots atomically', () => {
    const skills = make();
    skills.use(ctx, 0, 0);
    const state = skills.snapshot() as Record<string, number[]>;
    const before = skills.snapshot();
    const malformed: unknown[] = [null, [], {}, { ...state, charges: [] }];
    for (const field of ['charges', 'remaining', 'durations', 'timesteps']) {
      for (const value of [-1, NaN, Infinity, 'bad']) {
        const array: unknown[] = [...state[field]];
        array[array.length - 1] = value;
        malformed.push({ ...state, [field]: array });
      }
    }
    malformed.push({ ...state, charges: [4, 1, 3, 1] });
    malformed.push({ ...state, remaining: [0, 0, 0, 0] });
    malformed.push({ ...state, durations: [1, 0, 0, 0] });
    // A running clock's duration may differ from the current cooldown (setCooldown), so a
    // longer duration than the cooldown's is valid; only one shorter than `remaining` is not.
    malformed.push({ ...state, timesteps: [0, 0, 0, 0] });
    malformed.push({ ...state, charges: [3, 1, 3, 1] });
    for (const value of malformed) {
      expect(() => {
        skills.restore(value);
      }).toThrow('snapshot');
      expect(skills.snapshot()).toEqual(before);
    }
  });

  it.each([-1, 0.5, NaN, Infinity, 2])('rejects invalid owners and ability indices: %s', (bad) => {
    const skills = make();
    expect(() => skills.ready(bad, 0)).toThrow();
    expect(() => skills.charges(0, bad)).toThrow();
    expect(() => skills.remaining(bad, 0)).toThrow();
    expect(() => skills.progress(0, bad)).toThrow();
    expect(() => skills.use(ctx, bad, 0)).toThrow();
    expect(() => {
      skills.refill(bad);
    }).toThrow();
    expect(() => {
      skills.refill(0, bad);
    }).toThrow();
    expect(() => skills.abilityId(bad)).toThrow();
  });

  it('rejects unknown ids with known names, invalid options and timesteps', () => {
    const skills = make();
    expect(() => skills.ability('missing')).toThrow('dash, jump');
    expect(() => skills.use(ctx, 0, 'missing')).toThrow('dash, jump');
    expect(() => createAbilities({ owners: 0, abilities: [] })).toThrow();
    expect(() =>
      createAbilities({ owners: 1, abilities: [definitions[0], definitions[0]] }),
    ).toThrow();
    for (const cooldown of [-1, Infinity, NaN]) {
      expect(() => createAbilities({ owners: 1, abilities: [{ id: 'x', cooldown }] })).toThrow();
    }
    for (const charges of [-1, 0, 1.5, Infinity, NaN]) {
      expect(() =>
        createAbilities({ owners: 1, abilities: [{ id: 'x', cooldown: 1, charges }] }),
      ).toThrow();
    }
    for (const dt of [0, -1, Infinity, NaN, Number.MIN_VALUE]) {
      expect(() => skills.use({ dt } as GameContext, 0, 0)).toThrow();
      expect(skills.charges(0, 0)).toBe(3);
    }
    const empty = createAbilities({ owners: 1, abilities: [] });
    empty.refill(0);
    empty.step(ctx);
    empty.restore(empty.snapshot());
    expect(() => empty.ability('x')).toThrow('known ids');
  });

  it('copies ids, cooldowns and charge maxima at creation', () => {
    const definitions = [{ id: 'x', cooldown: 0.2, charges: 2 }];
    const skills = createAbilities({ owners: 1, abilities: definitions });
    definitions[0].id = 'changed';
    definitions[0].cooldown = 20;
    definitions[0].charges = 10;
    expect(skills.abilityId(0)).toBe('x');
    skills.use(ctx, 0, 'x');
    expect(skills.remaining(0, 0)).toBe(0.2);
    skills.reset();
    expect(skills.charges(0, 0)).toBe(2);
  });

  it('REPLAY DETERMINISM: 300 guest frames expose charge and clock state in hashes', () => {
    function run(seed: number) {
      const skills = make();
      const hud = { charge: 0, clock: 0 };
      const game = defineGame({
        init: () => {
          skills.reset();
        },
        systems: [
          (context) => {
            if (context.rng.float() < 0.2) skills.use(context, 0, 0);
            skills.step(context);
            hud.charge = skills.charges(0, 0);
            hud.clock = skills.remaining(0, 0);
            context.hud.set(hud);
          },
        ],
      });
      const guest = createGuest(createMockHost({ seed, nowMs: () => 0 }), game);
      guest.init(createGameConfig({ seed: BigInt(seed), fixedHz: 60 }));
      return simulate(guest, { frames: 300 }).hashes;
    }
    expect(run(42)).toEqual(run(42));
    expect(run(42)).not.toEqual(run(43));
  });

  it('SNAPSHOT: JSON part state continues for 150 guest frames after reset', () => {
    let skills = make();
    const hud = { charge: 0, clock: 0, progress: 0 };
    const game = defineGame({
      init: () => {
        skills.reset();
      },
      systems: [
        (context) => {
          if (context.frame % 7 === 0) skills.use(context, 0, 0);
          skills.step(context);
          hud.charge = skills.charges(0, 0);
          hud.clock = skills.remaining(0, 0);
          hud.progress = skills.progress(0, 0);
          context.hud.set(hud);
        },
      ],
    });
    const guest = createGuest(createMockHost({ seed: 42, nowMs: () => 0 }), game);
    guest.init(createGameConfig({ seed: 42n, fixedHz: 60 }));
    for (let frame = 0; frame < 150; frame += 1) guest.tick(createFrameInput({ frame }));
    const state: unknown = JSON.parse(JSON.stringify(skills.snapshot()));
    const checkpoint = guest.snapshot();
    const expected: unknown[] = [];
    for (let frame = 150; frame < 300; frame += 1)
      expected.push(guest.tick(createFrameInput({ frame })).hud);
    skills = make();
    skills.reset();
    skills.restore(state);
    guest.restore(checkpoint);
    const actual: unknown[] = [];
    for (let frame = 150; frame < 300; frame += 1)
      actual.push(guest.tick(createFrameInput({ frame })).hud);
    expect(actual).toEqual(expected);
  });
});
