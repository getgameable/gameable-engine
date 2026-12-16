import { expect } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import type { GameContext } from '../../../defineGame';
import { scene } from '../../components';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import type { ActorHandle } from '../../types';
import { bootFramework, origin } from '../framework/testHelpers';
import { abilities, defineEffect, type AbilitiesOptions, type EffectDefinition } from './abilities';

let serial = 0;
/**
 * Boot an isolated ability system test runtime.
 *
 * @param init Initial actor configuration.
 * @param opts Component options.
 * @param role Runtime role.
 * @returns Actor and fixed-step test controls.
 * @example const run = boot(); run.step();
 */
export function boot(
  init: (actor: ActorHandle, ctx: GameContext) => void = () => {},
  opts: Partial<AbilitiesOptions> = {},
  role: 'solo' | 'authority' | 'client' = 'solo',
) {
  let actor!: ActorHandle;
  const component = abilities({
    attributes: { health: { base: 50, min: 0, max: 100 }, energy: { base: 10, min: 0 } },
    ...opts,
  });
  const cls = defineActor(`AbilityTest${String(serial++)}`, {
    components: { root: scene(), stats: component },
  });
  const run = bootFramework(
    {
      init(ctx) {
        actor = spawnActor(ctx, cls, { position: origin, name: 'hero' });
        init(actor, ctx);
      },
    },
    role,
  );
  expect(run.host.log_).toEqual([]);
  let frame = 0;
  return {
    ...run,
    actor,
    component,
    step(count = 1) {
      for (let i = 0; i < count; i++) run.guest.tick(createFrameInput({ frame: frame++ }));
      expect(run.host.log_).toEqual([]);
    },
  };
}
/**
 * Register a health effect for the current test.
 *
 * @param id Unique identifier.
 * @param duration Effect lifetime.
 * @param magnitude Health modifier.
 * @param extra Definition overrides.
 * @example boot(() => { effect('heal', 'instant'); });
 */
export function effect(
  id: string,
  duration: EffectDefinition['duration'],
  magnitude = 10,
  extra: Partial<EffectDefinition> = {},
) {
  defineEffect({
    id,
    duration,
    modifiers: [{ attribute: 'health', op: 'add', magnitude }],
    ...extra,
  });
}
