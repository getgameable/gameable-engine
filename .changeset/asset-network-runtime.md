---
'@gameable/assets': patch
'@gameable/core': patch
'@gameable/physics-jolt': patch
'@gameable/character': patch
'gameable': patch
---

Show the engine connection recovery card for character downloads even when a game supplies its own loading callback. Recognise Emscripten wasm download aborts as connection failures across loaders and physics boot, while preserving content and wasm execution errors as game failures.
