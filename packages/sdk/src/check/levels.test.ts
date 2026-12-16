import { expect, it } from 'vitest';
import { checkLevel } from './levels';

it.each(['MeshActor', 'StaticMeshActor'])(
  'flags an invisible solid %s with a name and location',
  (className) => {
    const source = JSON.stringify(
      {
        format: 1,
        actors: [
          { class: className, name: 'floor', position: [0, 0, 0], props: { collision: 'block' } },
        ],
      },
      null,
      2,
    );
    expect(checkLevel('level.json', source, [], undefined)).toContainEqual(
      expect.objectContaining({
        code: 'GAMEABLE_INVISIBLE_SOLID',
        severity: 'error',
        message: 'invisible solid: floor',
        file: 'level.json',
        path: '$.actors[0].props.asset',
        line: 12,
      }),
    );
  },
);

it('allows visible solids and non-solid meshes', () => {
  const source = JSON.stringify({
    format: 1,
    actors: [
      { class: 'MeshActor', position: [0, 0, 0], props: { collision: 'block', asset: 'cube' } },
      { class: 'MeshActor', position: [0, 0, 0] },
      { class: 'MeshActor', position: [0, 0, 0], props: { collision: 'none' } },
      ...['SoftPlatform', 'JumpPad', 'MovingPlatform'].map((className) => ({
        class: className,
        position: [0, 0, 0],
        props: { asset: 'cube' },
      })),
    ],
  });
  expect(checkLevel('level.json', source, [], undefined)).toEqual([]);
});

it.each(['SoftPlatform', 'JumpPad', 'MovingPlatform'])(
  'flags invisible %s with omitted, empty and unrelated props',
  (className) => {
    for (const props of [undefined, {}, { asset: '' }, { collision: 'none' }]) {
      const source = JSON.stringify({
        format: 1,
        actors: [{ class: className, position: [0, 0, 0], props }],
      });
      expect(checkLevel('level.json', source, [], undefined)).toContainEqual(
        expect.objectContaining({
          code: 'GAMEABLE_INVISIBLE_SOLID',
          message: `invisible solid: ${className}`,
          path: '$.actors[0].props.asset',
          line: 1,
        }),
      );
    }
  },
);

it.each(['SoftPlatform', 'JumpPad'])('validates %s mesh asset references', (className) => {
  const source = JSON.stringify({
    format: 1,
    actors: [{ class: className, position: [0, 0, 0], props: { asset: 'missing' } }],
  });
  expect(checkLevel('level.json', source, [], { file: 'assets.json', ids: [] })).toContainEqual(
    expect.objectContaining({ code: 'GAMEABLE_UNKNOWN_ASSET', path: '$.actors[0].props.asset' }),
  );
});
