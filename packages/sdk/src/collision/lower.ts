import type { BodyFlags, CollisionLayers } from '../types';
import type { CollisionChannel, CollisionSetup } from './channels';
import { collisionProfile, type ProfileName } from './profiles';

// Fixed channel -> existing WIT layer mapping. Pawn retains all legacy actors.
// Visibility/camera are trace channels; game0..game3 use user0..user3.
const layers = {
  worldStatic: ['staticGeometry'],
  worldDynamic: ['defaultLayer'],
  pawn: ['character', 'player', 'enemy'],
  physicsBody: ['debris'],
  vehicle: ['user4'],
  destructible: ['user5'],
  game0: ['user0'],
  game1: ['user1'],
  game2: ['user2'],
  game3: ['user3'],
  visibility: [],
  camera: [],
} as const satisfies Record<CollisionChannel, readonly (keyof CollisionLayers)[]>;

/**
 * Lowered body fields plus information the current body command cannot carry.
 *
 * @example const body: LoweredCollision = lowerCollision('Pawn');
 */
export interface LoweredCollision {
  layer: CollisionLayers;
  mask: CollisionLayers;
  flags: BodyFlags;
  overlapMask: CollisionLayers;
  queryOnly: boolean;
  physicsOnly: boolean;
}
/**
 * Map collision policy onto engine body fields. Prefab spawn carries the overlap
 * mask to a companion sensor when both block and overlap channels are present.
 *
 * @param input Named profile or custom setup.
 * @returns Body fields, overlap mask and query-only metadata.
 * @example const fields = lowerCollision('BlockAll');
 */
export function lowerCollision(input: ProfileName | CollisionSetup): LoweredCollision {
  const setup = typeof input === 'string' ? collisionProfile(input) : input;
  const layer: CollisionLayers = {};
  const mask: CollisionLayers = {};
  const overlapMask: CollisionLayers = {};
  for (const key of layers[setup.objectType]) layer[key] = true;
  let hasBlock = false,
    hasOverlap = false;
  if (setup.enabled !== 'none') {
    for (const channel of Object.keys(layers) as CollisionChannel[]) {
      const response = setup.responses[channel] ?? setup.responses.default;
      hasBlock ||= response === 'block' && layers[channel].length > 0;
      hasOverlap ||= response === 'overlap' && layers[channel].length > 0;
      const target = response === 'block' ? mask : response === 'overlap' ? overlapMask : undefined;
      if (target) for (const key of layers[channel]) target[key] = true;
    }
  }
  const overlapOnly = !hasBlock && hasOverlap;
  const sensor = setup.enabled === 'query' || (overlapOnly && setup.enabled !== 'none');
  return {
    layer,
    mask: overlapOnly ? { ...overlapMask } : mask,
    flags: {
      sensor,
      queryOnly: setup.enabled === 'query',
      physicsOnly: setup.enabled === 'physics' || setup.enabled === 'none',
    },
    overlapMask,
    queryOnly: setup.enabled === 'query',
    physicsOnly: setup.enabled === 'physics',
  };
}
/**
 * Build a trace mask from the policies of candidate bodies. A single response
 * container cannot describe which object types answer a trace; supply the registry
 * of setups used in the scene. Bodies sharing a layer still need post-filtering.
 *
 * @param responses Candidate body collision setups.
 * @param channel Trace channel to test.
 * @returns Layers whose bodies permit this query (block or overlap).
 * @example const mask = traceMask([collisionProfile('Pawn')], 'camera');
 */
export function traceMask(
  responses: readonly CollisionSetup[],
  channel: 'visibility' | 'camera',
): CollisionLayers {
  const mask: CollisionLayers = {};
  for (const setup of responses) {
    if (setup.enabled === 'none' || setup.enabled === 'physics') continue;
    if ((setup.responses[channel] ?? setup.responses.default) === 'ignore') continue;
    for (const key of layers[setup.objectType]) mask[key] = true;
  }
  return mask;
}
