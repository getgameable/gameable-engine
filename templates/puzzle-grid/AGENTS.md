# Working on puzzle-grid

Read GUIDE.md and src/rules.ts first. This is a grid logic puzzle, with no
character movement. Keep rules in the pure module and test every rule change.
Use MeshActor and manifest mesh ids for visible tiles and tray, hitUnderCursor
for picking, and createTopDownCamera for the fixed angled view. Do not add
player.camera: it takes precedence over the game's camera. Keep pointer lock
disabled in the page. Preserve blank's CC0 assets; no new binary assets.

Controls must remain on the HUD: click/tap, arrows + Space, gamepad D-pad + A,
U/B undo and N/Y next. Pink/mint blocks provide touch Undo/Next. Bind through
SDK actions and pool scene entities and scratch records during init. No
allocations inside frame hooks. Seed generation from ctx.rng in init, never
from module-level randomness. Keep direct and wasm on the same rules.

This template uses the packaged host with pointer lock disabled. Preserve the standard onStart/startGame contract and optional audio.
Use public gameable subpaths. Follow repository STYLE.md for any added UI.
Keep template.json and templates/ROUTING.md honest about supported mechanics.
Run rule and guest tests on the final state and build the guest before delivery.
Do not add adventure NPCs, quests or a third-person controller to this starter.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
