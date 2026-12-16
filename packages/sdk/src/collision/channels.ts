/**
 * Object and trace channels supported by the SDK.
 *
 * @example const channel: CollisionChannel = 'pawn';
 */
export type CollisionChannel =
  | 'worldStatic'
  | 'worldDynamic'
  | 'pawn'
  | 'visibility'
  | 'camera'
  | 'physicsBody'
  | 'vehicle'
  | 'destructible'
  | 'game0'
  | 'game1'
  | 'game2'
  | 'game3';
/**
 * Pair response, ordered ignore < overlap < block.
 *
 * @example const response: CollisionResponse = 'block';
 */
export type CollisionResponse = 'ignore' | 'overlap' | 'block';
/**
 * Sparse channel overrides with a required fallback.
 *
 * @example const responses: CollisionResponses = { default: 'block', pawn: 'overlap' };
 */
export type CollisionResponses = Partial<Record<CollisionChannel, CollisionResponse>> & {
  readonly default: CollisionResponse;
};
/**
 * Query and simulation participation, independent of body mobility.
 *
 * @example const enabled: CollisionEnabled = 'query';
 */
export type CollisionEnabled = 'none' | 'query' | 'physics' | 'queryAndPhysics';
/**
 * Complete per-component collision policy.
 *
 * @example const setup: CollisionSetup = { objectType: 'pawn', enabled: 'query', responses: { default: 'block' } };
 */
export interface CollisionSetup {
  objectType: CollisionChannel;
  enabled: CollisionEnabled;
  responses: CollisionResponses;
}
/**
 * Resolve the symmetric minimum response. Disabled components always ignore.
 *
 * @param a First component.
 * @param b Second component.
 * @returns The weaker response.
 * @example responseBetween(collisionProfile('Pawn'), collisionProfile('Trigger')); // overlap
 */
export function responseBetween(a: CollisionSetup, b: CollisionSetup): CollisionResponse {
  if (a.enabled === 'none' || b.enabled === 'none') return 'ignore';
  const ar = a.responses[b.objectType] ?? a.responses.default;
  const br = b.responses[a.objectType] ?? b.responses.default;
  if (ar === 'ignore' || br === 'ignore') return 'ignore';
  return ar === 'overlap' || br === 'overlap' ? 'overlap' : 'block';
}
