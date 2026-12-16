/**
 * Create a lazy post stack for the engine's finished linear frame.
 *
 * @example
 * ```ts
 * import { createEngine } from 'gameable/core';
 * import { createPostStack } from 'gameable/vfx';
 * const engine = await createEngine({ canvas: document.createElement('canvas') });
 * const post = createPostStack(engine.renderer, engine.scene);
 * engine.setPost(post);
 * post.set({ reset: false, bloom: 0.5 });
 * engine.start();
 * ```
 */
export { createPostStack } from './stack.js';

/**
 * A caller-owned post processor with mutable commands and immutable settings.
 *
 * @example
 * ```ts
 * import { createEngine } from 'gameable/core';
 * import { createPostStack, type PostStack } from 'gameable/vfx';
 * const engine = await createEngine({ canvas: document.createElement('canvas') });
 * const post: PostStack = createPostStack(engine.renderer, engine.scene);
 * engine.setPost(post);
 * post.set({ reset: false, exposure: 1.2 });
 * ```
 */
export type { PostStack } from './stack.js';

/**
 * A partial look command; reset restores neutral before applying supplied fields.
 *
 * @example
 * ```ts
 * import { resolvePost, NEUTRAL_POST, type PostCommand } from 'gameable/vfx';
 * const command: PostCommand = { reset: true, exposure: 2 };
 * console.log(resolvePost(NEUTRAL_POST, command).exposure); // 2
 * ```
 */
export type { PostCommand } from './types.js';

/**
 * Resolved immutable settings with colours in linear RGB.
 *
 * @example
 * ```ts
 * import { NEUTRAL_POST, type PostSettings } from 'gameable/vfx';
 * const look: PostSettings = { ...NEUTRAL_POST, exposure: 2 };
 * console.log(look.exposure); // 2
 * ```
 */
export type { PostSettings } from './types.js';

/**
 * Neutral settings that bypass the post pass and disable fog.
 *
 * @example
 * ```ts
 * import { NEUTRAL_POST, needsPass } from 'gameable/vfx';
 * console.log(needsPass(NEUTRAL_POST)); // false
 * ```
 */
export { NEUTRAL_POST } from './types.js';

/**
 * Apply a command, copying colours and clamping bounded fields.
 *
 * @example
 * ```ts
 * import { resolvePost, NEUTRAL_POST } from 'gameable/vfx';
 * const look = resolvePost(NEUTRAL_POST, { reset: false, bloomThreshold: -1 });
 * console.log(look.bloomThreshold); // 0
 * ```
 */
export { resolvePost } from './settings.js';

/**
 * Check whether bloom or grading requires a full-screen pass.
 *
 * @example
 * ```ts
 * import { needsPass, resolvePost, NEUTRAL_POST } from 'gameable/vfx';
 * const look = resolvePost(NEUTRAL_POST, { reset: false, bloomThreshold: 2 });
 * console.log(needsPass(look)); // false: bloom strength is zero
 * ```
 */
export { needsPass } from './settings.js';

/**
 * Grade a linear RGB pixel into caller-owned output storage on the CPU.
 *
 * @example
 * ```ts
 * import { gradePixel, NEUTRAL_POST } from 'gameable/vfx';
 * const out = new Float32Array(3);
 * gradePixel([0.2, 0.3, 0.4], [0.5, 0.5], NEUTRAL_POST, out);
 * console.log(out[0]); // approximately 0.2
 * ```
 */
export { gradePixel } from './settings.js';
