import { expect, it } from 'vitest';
import { defineActor } from '../../registry';
import { scene } from '../../components';
import { spawnActor } from '../../spawn';
import { runScene } from '../scene/testSupport';
import { stamina, staminaOf } from './stamina';

it('drains, exhausts, delays regeneration and locks sprint until fully recovered', () => {
  const Hero = defineActor('StaminaTestHero', {
    components: {
      root: scene(),
      stamina: stamina({ maximum: 1, drain: 2, regen: 1, recoveryDelay: 0.5 }),
    },
  });
  let hero: ReturnType<typeof spawnActor>;
  runScene(
    {
      init(ctx) {
        hero = spawnActor(ctx, Hero, { position: { x: 0, y: 0, z: 0 } });
        staminaOf(hero).requested = true;
      },
      systems: [
        (ctx) => {
          const s = staminaOf(hero);
          if (ctx.frame === 30) {
            expect(s.value).toBe(0);
            expect(s.exhausted).toBe(true);
          }
          if (ctx.frame === 50) expect(s.value).toBe(0);
          if (ctx.frame === 80) {
            expect(s.value).toBeGreaterThan(0);
            expect(s.active).toBe(false);
            expect(s.exhausted).toBe(true);
          }
          if (ctx.frame === 120) expect(s.exhausted).toBe(false);
        },
      ],
    },
    121,
  );
});
it('rejects invalid stamina tuning', () => {
  for (const opts of [{ maximum: 0 }, { regen: -1 }, { drain: NaN }, { recoveryDelay: Infinity }])
    expect(() => stamina(opts)).toThrow('Invalid stamina');
});
