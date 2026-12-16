/**
 * `gameable/net/testing` — in-memory transports for tests.
 *
 * @example
 * ```ts
 * import { latencyPair, loopbackPair } from 'gameable/net/testing';
 * const [a, b] = loopbackPair();
 * const [slowA, slowB] = latencyPair({ ms: 80, loss: 0.05, seed: 3 });
 * ```
 */
export { latencyPair, loopbackPair, type LatencyOptions } from '../transport/index.js';

/**
 * A net service whose welcome, messages and frames are controlled by the test.
 *
 * @example
 * ```ts
 * import { ScriptedNet } from 'gameable/net/testing';
 * const net = new ScriptedNet();
 * net.welcome(0);
 * ```
 */
export { ScriptedNet } from '../client/scriptedNet.js';

/**
 * Forward a recording adapter's body commands to the test's physics world.
 *
 * @example
 * ```ts
 * import { createHeadlessEngine } from 'gameable/core/headless';
 * import { physics } from 'gameable/physics';
 * import { bodyAdapter } from 'gameable/net/testing';
 * const engine = await createHeadlessEngine({ modules: [physics({ maxBodies: 64 })] });
 * const adapter = bodyAdapter(() => engine.get('physics'));
 * console.log(adapter.adds);
 * await engine.dispose();
 * ```
 */
export { bodyAdapter } from '../client/predictTesting.js';

/**
 * A page input module whose keys can be held and released by a test.
 *
 * @example
 * ```ts
 * import { fakeInput } from 'gameable/net/testing';
 * const input = fakeInput();
 * input.hold('W');
 * input.hold('W', false);
 * ```
 */
export { fakeInput } from '../client/predictTesting.js';
