import type { CollisionSetup } from './channels';

// Ported data from CollisionProfile.BaseEngine.ini. Unspecified channels Block,
// including game channels, except in the all-overlap profiles (OverlapAll,
// OverlapAllDynamic, Trigger), whose game channels Overlap so they stay sensors.
const profiles = {
  NoCollision: {
    objectType: 'worldStatic',
    enabled: 'none',
    responses: { default: 'block', visibility: 'ignore', camera: 'ignore' },
  },
  BlockAll: {
    objectType: 'worldStatic',
    enabled: 'queryAndPhysics',
    responses: { default: 'block' },
  },
  OverlapAll: {
    objectType: 'worldStatic',
    enabled: 'query',
    responses: {
      default: 'overlap',
      worldStatic: 'overlap',
      pawn: 'overlap',
      visibility: 'overlap',
      worldDynamic: 'overlap',
      camera: 'overlap',
      physicsBody: 'overlap',
      vehicle: 'overlap',
      destructible: 'overlap',
    },
  },
  BlockAllDynamic: {
    objectType: 'worldDynamic',
    enabled: 'queryAndPhysics',
    responses: { default: 'block' },
  },
  OverlapAllDynamic: {
    objectType: 'worldDynamic',
    enabled: 'query',
    responses: {
      default: 'overlap',
      worldStatic: 'overlap',
      pawn: 'overlap',
      visibility: 'overlap',
      worldDynamic: 'overlap',
      camera: 'overlap',
      physicsBody: 'overlap',
      vehicle: 'overlap',
      destructible: 'overlap',
    },
  },
  IgnoreOnlyPawn: {
    objectType: 'worldDynamic',
    enabled: 'query',
    responses: { default: 'block', pawn: 'ignore', vehicle: 'ignore' },
  },
  OverlapOnlyPawn: {
    objectType: 'worldDynamic',
    enabled: 'query',
    responses: { default: 'block', pawn: 'overlap', vehicle: 'overlap', camera: 'ignore' },
  },
  Pawn: {
    objectType: 'pawn',
    enabled: 'queryAndPhysics',
    responses: { default: 'block', visibility: 'ignore' },
  },
  Spectator: {
    objectType: 'pawn',
    enabled: 'query',
    responses: {
      default: 'block',
      worldStatic: 'block',
      pawn: 'ignore',
      visibility: 'ignore',
      worldDynamic: 'ignore',
      camera: 'ignore',
      physicsBody: 'ignore',
      vehicle: 'ignore',
      destructible: 'ignore',
    },
  },
  CharacterMesh: {
    objectType: 'pawn',
    enabled: 'query',
    responses: { default: 'block', pawn: 'ignore', vehicle: 'ignore', visibility: 'ignore' },
  },
  PhysicsActor: {
    objectType: 'physicsBody',
    enabled: 'queryAndPhysics',
    responses: { default: 'block' },
  },
  Destructible: {
    objectType: 'destructible',
    enabled: 'queryAndPhysics',
    responses: { default: 'block' },
  },
  InvisibleWall: {
    objectType: 'worldStatic',
    enabled: 'queryAndPhysics',
    responses: { default: 'block', visibility: 'ignore' },
  },
  InvisibleWallDynamic: {
    objectType: 'worldDynamic',
    enabled: 'queryAndPhysics',
    responses: { default: 'block', visibility: 'ignore' },
  },
  Trigger: {
    objectType: 'worldDynamic',
    enabled: 'query',
    responses: {
      default: 'overlap',
      worldStatic: 'overlap',
      pawn: 'overlap',
      visibility: 'ignore',
      worldDynamic: 'overlap',
      camera: 'overlap',
      physicsBody: 'overlap',
      vehicle: 'overlap',
      destructible: 'overlap',
    },
  },
  Ragdoll: {
    objectType: 'physicsBody',
    enabled: 'queryAndPhysics',
    responses: { default: 'block', pawn: 'ignore', visibility: 'ignore' },
  },
  Vehicle: { objectType: 'vehicle', enabled: 'queryAndPhysics', responses: { default: 'block' } },
  UI: {
    objectType: 'worldDynamic',
    enabled: 'query',
    responses: {
      default: 'block',
      worldStatic: 'overlap',
      pawn: 'overlap',
      visibility: 'block',
      worldDynamic: 'overlap',
      camera: 'overlap',
      physicsBody: 'overlap',
      vehicle: 'overlap',
      destructible: 'overlap',
    },
  },
} as const satisfies Record<string, CollisionSetup>;

/**
 * Built-in collision profile names (deprecated redirects excluded).
 *
 * @example const name: ProfileName = 'Pawn';
 */
export type ProfileName = keyof typeof profiles;

/**
 * Return an independent, deeply frozen profile. Unknown names list valid choices.
 *
 * @param name Profile name from the default ini.
 * @returns A frozen collision setup and response container.
 * @example const pawn = collisionProfile('Pawn');
 */
export function collisionProfile(name: string): Readonly<CollisionSetup> {
  if (!Object.prototype.hasOwnProperty.call(profiles, name)) {
    throw new Error(
      `Unknown collision profile "${name}". Choose: ${Object.keys(profiles).join(', ')}`,
    );
  }
  const source = profiles[name as ProfileName];
  return Object.freeze({ ...source, responses: Object.freeze({ ...source.responses }) });
}
