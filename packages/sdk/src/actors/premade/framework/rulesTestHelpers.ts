import { afterEach, expect } from 'vitest';
import { createGameConfig, createMockHost } from '@gameable/test-harness';
import { defineGame, type GameSpec } from '../../../defineGame';
import { createGuest } from '../../../runtime';
import type { GameStateProps } from './GameState';
import type { ModeData } from './data';
import { gameMode, gameState, modeData } from './data';
import { bootFramework } from './testHelpers';

const testHosts: ReturnType<typeof bootFramework>['host'][] = [];
afterEach(() => {
  const hosts = testHosts.splice(0);
  for (const host of hosts) {
    expect(host.log_.filter((line) => !line.msg.startsWith('GAMEABLE_NO_PLAYER_START:'))).toEqual(
      [],
    );
    expect(
      host.log_.filter((line) => line.msg.startsWith('GAMEABLE_NO_PLAYER_START:')).length,
    ).toBeLessThanOrEqual(1);
  }
});
/**
 * Last captured public match mirrors.
 *
 * @example expect(observedState.round).toBe(1);
 */
export let observedState: GameStateProps;
/**
 * Last captured saved mode state.
 *
 * @example expect(observedData.round).toBe(1);
 */
export let observedData: ModeData;
/**
 * Boot a guest that captures rules mirrors after each step.
 *
 * @param spec Game under test.
 * @param role Network role.
 * @returns Guest and mock host.
 * @example const { guest } = bootRules({});
 */
export function bootRules(spec: GameSpec, role: 'solo' | 'authority' | 'client' = 'solo') {
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 128, ...spec.world },
      ...spec,
      systems: [
        ...(spec.systems ?? []),
        () => {
          const state = gameState(),
            mode = gameMode();
          if (!state || !mode) throw new Error('Rules test requires a live GameMode and GameState');
          observedState = JSON.parse(JSON.stringify(state.props)) as GameStateProps;
          observedData = JSON.parse(JSON.stringify(modeData(mode))) as ModeData;
        },
      ],
    }),
  );
  guest.init(createGameConfig({ options: JSON.stringify({ net: { role, maxPlayers: 8 } }) }));
  testHosts.push(host);
  return { guest, host };
}
