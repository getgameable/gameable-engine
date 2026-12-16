import { describe, expect, it } from 'vitest';
import { lowerCollision, traceMask } from './lower';
import { collisionProfile } from './profiles';
import type { CollisionSetup } from './channels';

const setup: CollisionSetup = {
  objectType: 'pawn',
  enabled: 'queryAndPhysics',
  responses: { default: 'ignore', worldStatic: 'block', worldDynamic: 'overlap' },
};
describe('collision lowering', () => {
  it('retains legacy Pawn bits and blocks all mapped object channels', () => {
    const p = lowerCollision('Pawn');
    expect(p.layer).toEqual({ character: true, player: true, enemy: true });
    expect(p.mask).toEqual({
      staticGeometry: true,
      defaultLayer: true,
      character: true,
      player: true,
      enemy: true,
      debris: true,
      user4: true,
      user5: true,
      user0: true,
      user1: true,
      user2: true,
      user3: true,
    });
    expect(p.flags.sensor).toBe(false);
    expect(p.queryOnly).toBe(false);
  });
  it('returns separate mixed overlap mask without broadening blocking', () => {
    expect(lowerCollision(setup)).toMatchObject({
      mask: { staticGeometry: true },
      overlapMask: { defaultLayer: true },
      flags: { sensor: false },
    });
  });
  it('enforces query-only as sensors and keeps physics-only query flags', () => {
    expect(lowerCollision({ ...setup, responses: { default: 'overlap' } })).toMatchObject({
      flags: { sensor: true },
      queryOnly: false,
    });
    expect(
      lowerCollision({ ...setup, enabled: 'query', responses: { default: 'overlap' } }),
    ).toMatchObject({
      flags: { sensor: true },
      queryOnly: true,
      mask: { staticGeometry: true, character: true },
    });
    expect(lowerCollision({ ...setup, enabled: 'query' }).flags.sensor).toBe(true);
    expect(
      lowerCollision({ ...setup, enabled: 'physics', responses: { default: 'overlap' } }).flags
        .sensor,
    ).toBe(true);
    expect(
      lowerCollision({ ...setup, enabled: 'query', responses: { default: 'block' } }),
    ).toMatchObject({ flags: { sensor: true, queryOnly: true }, queryOnly: true });
  });
  it('keeps trace responses out of simulation channel classification', () => {
    expect(
      lowerCollision({
        ...setup,
        enabled: 'query',
        responses: { default: 'overlap', visibility: 'block' },
      }),
    ).toMatchObject({
      flags: { sensor: true },
      mask: { staticGeometry: true, defaultLayer: true },
      queryOnly: true,
    });
  });
  it('disables all pair responses and does not turn ignored bodies into sensors', () => {
    expect(lowerCollision('NoCollision')).toMatchObject({
      mask: {},
      overlapMask: {},
      flags: { sensor: false },
    });
    expect(lowerCollision({ ...setup, responses: { default: 'ignore' } }).mask).toEqual({});
  });
  it('maps every assigned game bit', () => {
    for (let i = 0; i < 4; i++) {
      const type = `game${String(i)}` as 'game0';
      expect(lowerCollision({ ...setup, objectType: type }).layer).toEqual({
        [`user${String(i)}`]: true,
      });
    }
  });
  it('uses target response to the trace channel, not a trace body bit', () => {
    expect(traceMask([collisionProfile('Pawn')], 'visibility')).toEqual({});
    expect(traceMask([collisionProfile('Pawn')], 'camera')).toEqual({
      character: true,
      player: true,
      enemy: true,
    });
    expect(traceMask([{ ...setup, enabled: 'physics' }], 'camera')).toEqual({});
    expect(
      lowerCollision({ ...setup, responses: { default: 'ignore', camera: 'block' } }).mask,
    ).toEqual({});
  });
});

it.each([
  'BlockAll',
  'BlockAllDynamic',
  'InvisibleWall',
  'InvisibleWallDynamic',
  'PhysicsActor',
  'Destructible',
  'Pawn',
  'Vehicle',
] as const)('%s blocks the WheeledVehicle channel', (profile) => {
  expect(lowerCollision(profile)).toMatchObject({
    mask: { user4: true },
    flags: { sensor: false },
  });
});
it.each(['OverlapAll', 'OverlapAllDynamic', 'Trigger'] as const)(
  '%s keeps Vehicle overlaps as sensors',
  (profile) => {
    expect(lowerCollision(profile)).toMatchObject({
      mask: { user4: true },
      flags: { sensor: true },
    });
  },
);
