/**
 * Bind Play to a test engine's event queue and frame clock; detach after each test.
 *
 * @example
 * ```ts
 * import { createEngine } from 'gameable/core';
 * import type { GameEvent } from 'gameable';
 * import { attachStart } from 'gameable/host/testing';
 * const events: GameEvent[] = [];
 * const engine = await createEngine({ canvas: document.createElement('canvas') });
 * const detach = attachStart(engine, events);
 * detach();
 * await engine.dispose();
 * ```
 */
export { attachStart } from '../start.js';

/**
 * Apply a local player's camera and HUD commands through a test view.
 *
 * @example
 * ```ts
 * import { PlayerCommands } from 'gameable/host/testing';
 * const players = new PlayerCommands({ localPlayer: 0, soloSaves: false }, () => {});
 * players.show({ setCamera: () => {}, setHud: () => {} });
 * players.beginStep();
 * players.methods.setPlayerHud(0, '{"lap":1}');
 * ```
 */
export { PlayerCommands } from '../adapter/PlayerCommands.js';
