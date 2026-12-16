/**
 * `gameable/vfx`: GPU particles and the post-processing stack, the host side of the `vfx` feature.
 *
 * Game code never imports this; it calls `vfx` from `gameable`.
 */
export { createVfx } from './vfx.js';
export type { Vfx, VfxOptions } from './vfx.js';
export * from './particles/index.js';
export * from './post/index.js';
