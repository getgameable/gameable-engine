import { expect, it } from 'vitest';
import { checkLevel } from './levels';
it('check flags two GameModes in one level', () => {
  const source = JSON.stringify({
    format: 1,
    actors: [
      { class: 'GameMode', position: [0, 0, 0] },
      { class: 'GameMode', position: [1, 0, 0] },
    ],
  });
  expect(checkLevel('level.json', source, [], undefined)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: 'GAMEABLE_FRAMEWORK_DUPLICATE_MODE' }),
    ]),
  );
});
