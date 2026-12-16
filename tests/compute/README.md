Run `npx playwright test -c tests/compute/surface-overrides.config.ts` after installing
Playwright's Chromium and its system libraries. This suite starts its own Vite server;
it needs no LFS assets or character packages.

Both production deformation paths run on the renderer's WebGPU device. Synthetic
rows check copied studio affine/shear inputs, centre and covariance results, reach
fade, transform order, and bit-identical default/identity/reset outputs.
