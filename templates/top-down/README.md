# Top-down shooter

Use this API starting template for a script game. WASD moves, arrow keys aim,
Space fires. Sixteen enemies chase the player; shooting earns points, touching
an enemy costs one. The mint player, pink enemies and white bullets use original CC0 geometry.

Edit src/game.ts and settings.json together; read llms-script.txt for the exact
guest API and complete puzzle, platformer and multiplayer alternatives using
the same coloured unit cube and sphere assets. There is no page or index.html. The game API builds the
guest with gameable bundle and plays it in the shared player.

Both `top-down` and `blank` include `cube` (mint) and `cube-*` / `sphere-*`
variants in mint, pink, white, dark and muted colours. Use manifest IDs in
prefabs; visual scale and collider dimensions are independent. Regenerate the
assets with `node tools/generate-script-shapes.mjs`.
