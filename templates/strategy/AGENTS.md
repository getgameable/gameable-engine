# Strategy template editing rules

Read `GUIDE.md` and `README.md`. This is a party command game: the human owns
selection and a top-down camera; every party/enemy pawn belongs to an AIController.
Keep three or four characters in `src/cast.json`, using the existing package and
sample fallback contract in `src/hostAssets.ts`.

Guest file map:

- `src/game.ts`: game definition, initialization and system order.
- `src/party.ts`: Unit actor, cast spawning, shared unit state, selection and `rules`.
- `src/pointer.ts`: hover, click/Shift/box/double-click selection, touch and gamepad cursor.
- `src/orders.ts`: move/attack orders, movement clamping and projected path preview.
- `src/combat.ts`: enemy targeting, melee attacks, cooldowns and victory/defeat.
- `src/turns.ts`: seeded initiative, active unit, movement/action reset and end turn.
- `src/camera.ts`: top-down rig, human controller and unit projection for selection.
- `src/hudModel.ts`: reusable HUD data, reset and projected unit rows.

Edit tuning in `src/party.ts`, layout in `src/level.json`, default turn mode in
`settings.json`. Keep keyboard/mouse, touch and gamepad controls documented in the
HUD. Use the engine selection, cursor, top-down camera, formation and order APIs.
Never add `player.camera`, pointer lock, manual path following or quaternion math.

Gameplay runs in the guest: no DOM, network, clocks or unseeded randomness.
Reset module state in init, allocate scratch at setup, and reuse it each tick.
Every solid surface needs a named visible mesh. Cover also needs a matching
NavigationModifier. Assets cross the guest boundary as manifest ids only.

Do not change engine packages for game content. An engine API gap must be raised
explicitly. Do not add binary assets. Test the final state through `tests/`, run
app typechecking and the guest build, and report browser validation separately.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
