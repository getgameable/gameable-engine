/**
 * Borrowed per-entity physics settings. Providers must allocate nothing when called.
 *
 * @example const settings: PhysicsModifiers = { gravityScale: 1, terminalVelocity: 55 };
 */
export interface PhysicsModifiers {
  gravityScale: number;
  terminalVelocity: number;
}

/**
 * Module-import providers, applied in registration order. Each returns borrowed
 * settings or null. Gravity scales multiply and terminal speeds take the minimum.
 * Empty means ordinary physics.
 *
 * @example physicsModifiers.push(entity => settingsFor(entity));
 */
export const physicsModifiers: ((entity: number) => PhysicsModifiers | null)[] = [];

/**
 * Character horizontal speed factors, multiplied in registration order.
 * Register at module import; return a number without allocating per move.
 *
 * @example characterSpeedModifiers.push(entity => isSlowed(entity) ? 0.5 : 1);
 */
export const characterSpeedModifiers: ((entity: number) => number)[] = [];
