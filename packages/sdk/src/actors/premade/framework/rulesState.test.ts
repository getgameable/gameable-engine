import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { prefab } from '../../../prefab';
import { spawnActor } from '../../spawn';
import { actorCatalog } from '../../catalog';
import { GameMode } from './GameMode';
import { GameState } from './GameState';
import { gameState } from './data';
import { endMatch, startMatch, transition } from './match';
import { bootFramework, origin } from './testHelpers';

it('describes the normalized lifecycle in GameState catalog metadata', () => {
  const entry = actorCatalog().classes.find((actor) => actor.name === 'GameState');
  expect(entry?.description).toContain('rulesState');
  expect(entry?.props.rulesState).toEqual({
    default: 'waiting',
    ...GameState.spec.propsMeta?.rulesState,
  });
  expect(GameState.spec.description).toContain('rulesState');
  expect(GameState.spec.propsMeta?.rulesState).toEqual({
    description:
      'Normalized lifecycle for all modes: waitingToStart maps to waiting, inProgress stays inProgress, waitingPostMatch maps to ended.',
    type: 'enum',
    values: ['waiting', 'inProgress', 'ended'],
  });
});

for (const phased of [false, true]) {
  for (const role of ['solo', 'authority'] as const) {
    it(`mirrors normalized states for ${phased ? 'phased' : 'legacy'} modes as ${role}`, () => {
      const { guest, host } = bootFramework(
        {
          player: { prefab: prefab({}) },
          init(ctx) {
            spawnActor(ctx, GameMode, {
              position: origin,
              props: {
                minPlayers: 100,
                phases: phased ? [{ name: 'round', duration: null }] : [],
              },
            });
            expect(gameState()?.props).toMatchObject({
              matchState: 'waitingToStart',
              rulesState: 'waiting',
            });
          },
          systems: [
            (ctx) => {
              startMatch(ctx);
              expect(gameState()?.props).toMatchObject({
                matchState: 'inProgress',
                rulesState: 'inProgress',
                phase: phased ? 'round' : '',
              });
              endMatch(ctx, [0]);
              expect(gameState()?.props).toMatchObject({
                matchState: 'waitingPostMatch',
                rulesState: 'ended',
              });
              transition(ctx, 'waitingToStart');
              expect(gameState()?.props).toMatchObject({
                matchState: 'waitingToStart',
                rulesState: 'waiting',
              });
            },
          ],
        },
        role,
      );
      guest.tick(createFrameInput({ frame: 0 }));
      expect(host.log_).toEqual([]);
    });
  }
}
