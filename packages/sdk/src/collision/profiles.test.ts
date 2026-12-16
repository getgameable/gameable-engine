import { describe, expect, it } from 'vitest';
import { collisionProfile } from './profiles';
import type { CollisionChannel } from './channels';

const builtins: CollisionChannel[] = [
  'worldStatic',
  'worldDynamic',
  'pawn',
  'visibility',
  'camera',
  'physicsBody',
  'vehicle',
  'destructible',
];
// Independent expected rows: WS WD Pawn Vis Cam Phys Veh Dest.
const rows = [
  ['NoCollision', 'none', 'worldStatic', 'BBB IIBBB'.replaceAll(' ', '')],
  ['BlockAll', 'queryAndPhysics', 'worldStatic', 'BBBBBBBB'],
  ['OverlapAll', 'query', 'worldStatic', 'OOOOOOOO'],
  ['Trigger', 'query', 'worldDynamic', 'OOOIOOOO'],
  ['InvisibleWall', 'queryAndPhysics', 'worldStatic', 'BBBIBBBB'],
  ['Pawn', 'queryAndPhysics', 'pawn', 'BBBIBBBB'],
] as const;

describe('default profiles', () => {
  for (const [name, enabled, objectType, responses] of rows)
    it(name, () => {
      const p = collisionProfile(name);
      expect(p.enabled).toBe(enabled);
      expect(p.objectType).toBe(objectType);
      expect(
        builtins
          .map(
            (c) =>
              ({ block: 'B', overlap: 'O', ignore: 'I' })[p.responses[c] ?? p.responses.default],
          )
          .join(''),
      ).toBe(responses);
    });
  it('includes all 18 current ini profiles and keeps new-channel fallback Block except in the all-overlap profiles', () => {
    const names = [
      'NoCollision',
      'BlockAll',
      'OverlapAll',
      'BlockAllDynamic',
      'OverlapAllDynamic',
      'IgnoreOnlyPawn',
      'OverlapOnlyPawn',
      'Pawn',
      'Spectator',
      'CharacterMesh',
      'PhysicsActor',
      'Destructible',
      'InvisibleWall',
      'InvisibleWallDynamic',
      'Trigger',
      'Ragdoll',
      'Vehicle',
      'UI',
    ];
    expect(names).toHaveLength(18);
    const overlapping = ['OverlapAll', 'OverlapAllDynamic', 'Trigger'];
    for (const name of names)
      expect(collisionProfile(name).responses.default).toBe(
        overlapping.includes(name) ? 'overlap' : 'block',
      );
    expect(collisionProfile('Spectator').responses.worldStatic).toBe('block');
    expect(collisionProfile('CharacterMesh').responses.pawn).toBe('ignore');
    expect(collisionProfile('UI').responses.visibility).toBe('block');
  });
  it('returns independent frozen copies and lists valid names', () => {
    const a = collisionProfile('Pawn'),
      b = collisionProfile('Pawn');
    expect(a).not.toBe(b);
    expect(a.responses).not.toBe(b.responses);
    expect(Object.isFrozen(a)).toBe(true);
    expect(Object.isFrozen(a.responses)).toBe(true);
    expect(() => collisionProfile('Unknown')).toThrow(/Choose: NoCollision, BlockAll/);
    expect(() => collisionProfile('toString')).toThrow('Unknown collision profile');
  });
});
