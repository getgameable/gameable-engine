# Empty level

`src/level.json` starts with `place: null` and one PlayerStart above the origin.
PlayerStart positions use the hero capsule centre. With `VITE_WORLD` unset,
`src/starterFloor.ts` adds a 40 × 40 m checker floor at y = 0 and a light blue
sky. Use WASD to walk, Shift to run, Space to jump, and the mouse to orbit.

Press F8 to fly. Look with the mouse, move with WASD, rise with E or Space,
descend with Q, and hold Shift to fly three times faster. Set `rules.flySpeed`
in `src/game.ts` to tune the fly speed in metres per second. Aim at the floor
and press P to start there. This moves PlayerStart and returns control to the
hero. In dev it also saves the new position and yaw to `src/level.json`.

Set `VITE_WORLD` to load a world package with splat and GLB collision. The
package supplies the scene and spawn. Solo play opens in fly mode if the
spawn has no ground beneath it. For a local package under `public/`, P saves
the ground position and facing to the package's `world.json` under `place.spawn` in dev.

[Load a made world](https://engine.gameable.com/recipes/load-a-made-world)

Register character assets in `src/assets.json` and place additional actors in
`src/level.json`.

Preview with `npm run dev` and test with `npm test`.
