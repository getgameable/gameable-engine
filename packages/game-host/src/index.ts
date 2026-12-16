/**
 * Engine-owned page runtime: runHost.
 *
 * @example
 * import { runHost } from 'gameable/game-host';
 * console.log(runHost);
 */
export { runHost } from './runHost';

/**
 * Engine-owned page runtime: GameInstance.
 *
 * @example
 * import { GameInstance } from 'gameable/game-host';
 * console.log(GameInstance);
 */
export { GameInstance } from './GameInstance';

/**
 * Configuration contract for the packaged host.
 *
 * @example
 * import type { RunHostOptions } from 'gameable/game-host';
 * function use(value: RunHostOptions) { console.log(value); }
 */
export type { RunHostOptions } from './types';

/**
 * Configuration contract for the packaged host.
 *
 * @example
 * import type { GameBootContext } from 'gameable/game-host';
 * function use(value: GameBootContext) { console.log(value); }
 */
export type { GameBootContext } from './types';

/**
 * Configuration contract for the packaged host.
 *
 * @example
 * import type { GameHostContext } from 'gameable/game-host';
 * function use(value: GameHostContext) { console.log(value); }
 */
export type { GameHostContext } from './types';

/**
 * Configuration contract for the packaged host.
 *
 * @example
 * import type { HostOnline } from 'gameable/game-host';
 * function use(value: HostOnline) { console.log(value); }
 */
export type { HostOnline } from './types';

/**
 * Configuration contract for the packaged host.
 *
 * @example
 * import type { HostXr } from 'gameable/game-host';
 * function use(value: HostXr) { console.log(value); }
 */
export type { HostXr } from './types';

/**
 * Repeatable menu and engine sessions using the packaged host.
 *
 * @example
 * import { runSessions } from 'gameable/game-host';
 * void runSessions({ async menu() { return false; } });
 */
export { runSessions } from './runSessions';

/**
 * Menu contract for repeatable engine sessions.
 *
 * @example
 * import type { RunSessionsOptions } from 'gameable/game-host';
 * const options: RunSessionsOptions = { async menu() { return false; } };
 */
export type { RunSessionsOptions } from './runSessions';
