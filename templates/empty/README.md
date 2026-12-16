# Empty level

The empty level opens in third person on a 40 × 40 m checker floor under a
light blue sky. Use WASD to walk, Shift to run, Space to jump, and the mouse
to orbit.

Press F8 to fly. Use the mouse to look, WASD to fly, E or Space to rise,
Q to descend, and Shift to fly three times faster. Aim at a walkable surface
and press P to move PlayerStart there and take control of the hero.

Run `npm run dev` to preview. In dev, P saves the new start to `src/level.json`
or to the configured local world package's JSON. Set `VITE_WORLD` to a world
package with your splat and GLB collision to use its scene and spawn. If the
spawn has no ground beneath it, solo play opens in fly mode so you can pick
a new start. Put the package under `public/` to save its spawn from the game.

[Load a made world](https://engine.gameable.com/recipes/load-a-made-world)

To replace the hero, change `char.hero` in `src/assets.json`. To add characters,
register them in the manifest and place their actors in `src/level.json`.

[Use the sample character](https://engine.gameable.com/recipes/use-the-sample-character)
