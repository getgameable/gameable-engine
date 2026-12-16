# Vendored OpenRigLogic

`riglogic.wasm` and its emscripten glue `riglogic.js` are vendored build output.

`riglogic.wasm` is identity-independent code: OpenRigLogic, Epic's MIT-licensed
release, fetched pinned by SHA and compiled with an embind surface. The build is
reproducible byte for byte; this repository carries the built wasm, not the recipe.

Two consequences that are load-bearing here:

- **The shipped wasm must export `getJointName`.** `bakeFromDna` reads it to write
  `jointNames` into a pack, and `shellDeform` binds the eye/teeth shells by those
  names — so a pack baked against a wasm without it drives the head fine and leaves
  the eyes and teeth at neutral.
- **`getJointOutputs` / `getBlendShapeOutputs` return ZERO-COPY VIEWS onto the wasm
  heap.** They are valid until the next `calculate()`, the build links
  `-sALLOW_MEMORY_GROWTH` so a heap grow DETACHES every existing view, and copying
  them allocated ~34 KB of garbage per call (measured 11.1 µs vs 0.25 µs). Never
  hold one across calls.

`.gitattributes` sends `**/*.wasm` to Git LFS; the `.js` glue is ordinary text and
is tracked in git proper. Do not edit either file — rebuild and
re-copy.
