# Blank

Edit `src/game.ts` and the allowlisted keys in `settings.json`. There is no page
or index.html: `gameable bundle --id my-game --version 1.0.0` compiles the script
for the common player in `examples/play`. The template supplies CC0 unit cubes and spheres in mint, pink, white, dark
and muted colours through `src/assets.json` (for example `cube-mint` and
`sphere-pink`). Add gameplay in the script using `gameable` exports.

The initial game sends a title HUD model and leaves the scene empty. Its camera
is fixed until the script sets a camera or declares a player.

`template.json` describes routing and editable bounds. Gravity is deliberately
not allowlisted because changing it requires keeping world and physics aligned.
