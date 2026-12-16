import type { GameContext, GameDefinition } from '../defineGame';

/**
 * Library hooks run after systems and velocity integration, before attachment updates.
 * Register once at module import; callbacks must allocate nothing per step.
 *
 * @example afterGameplayStep.push(ctx => checkBounds(ctx));
 */
export const afterGameplayStep: ((ctx: GameContext, definition: GameDefinition) => void)[] = [];

/**
 * Called before an entity id is recycled. Libraries can discard per-entity state.
 * Register once at module import; callbacks must allocate nothing on removal.
 *
 * @example entityRemoving.push((world, entity) => forgetEntity(world, entity));
 */
export const entityRemoving: ((world: object, entity: number) => void)[] = [];

/**
 * Libraries validate authored relationships after game init.
 *
 * @example afterGameplayInit.push(ctx => validateWorld(ctx));
 */
export const afterGameplayInit: ((ctx: GameContext, definition: GameDefinition) => void)[] = [];

/**
 * Run after a level has placed its actors.
 *
 * @example afterLevelLoad.push(ctx => refreshBounds(ctx));
 */
export const afterLevelLoad: ((ctx: GameContext) => void)[] = [];
