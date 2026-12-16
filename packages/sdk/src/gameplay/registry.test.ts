import { expect, it } from 'vitest';
import { defineGame } from '../defineGame';
import { createGuest } from '../runtime';
import { createStubHost, stubConfig } from '../testing';
import { playerSpawnResolvers } from '../net/PlayerSpawner';
import { physicsModifiers, characterSpeedModifiers } from '../physicsModifiers';
import { afterGameplayStep, entityRemoving } from './hooks';
import { gameplayParts, registerGameplayPart } from './registry';

it('core runs without importing any premade registrations', () => {
  // All three are the actor core's own parts (actors/save.ts, actors/damageAttribution.ts, actors/levels.ts).
  expect([...gameplayParts.keys()]).toEqual(['actors', 'damageAttribution', 'levels']);
  expect(playerSpawnResolvers.size).toBe(0);
  expect(physicsModifiers).toEqual([]);
  expect(characterSpeedModifiers).toEqual([]);
  expect(afterGameplayStep).toEqual([]);
  expect(entityRemoving).toEqual([]);
});

it('resets and composes a library part without a core import of that library', () => {
  let value = 0;
  registerGameplayPart('test-library', {
    reset() {
      value = 1;
    },
    snapshot() {
      return value;
    },
    restore(saved) {
      value = Number(saved);
    },
  });
  try {
    const definition = defineGame({
      init() {
        value += 2;
      },
    });
    const guest = createGuest(createStubHost(), definition);
    guest.init(stubConfig());
    expect(value).toBe(3);
    const saved = guest.snapshot();
    value = 7;
    guest.restore(saved);
    expect(value).toBe(3);
    guest.init(stubConfig());
    expect(value).toBe(3);
  } finally {
    gameplayParts.delete('test-library');
  }
});
