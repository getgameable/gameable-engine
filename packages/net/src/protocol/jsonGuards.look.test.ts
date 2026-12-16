import { expect, it } from 'vitest';

import { isPlayers } from './jsonGuards.js';

it('accepts an optional string look and rejects other values', () => {
  const player = { id: 2, name: 'A', connected: true };
  expect(isPlayers([player])).toBe(true);
  expect(isPlayers([{ ...player, look: 'https://example.com/character.json' }])).toBe(true);
  expect(isPlayers([{ ...player, look: 5 }])).toBe(false);
});
