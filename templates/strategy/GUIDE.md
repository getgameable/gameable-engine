# Building a party command game

Start with `src/game.ts` for the game definition, initialization and system order.
The guest is split by concern:

- `src/party.ts`: Unit actor, cast spawning, shared unit state, selection and `rules`.
- `src/pointer.ts`: hover, click/Shift/box/double-click selection, touch and gamepad cursor.
- `src/orders.ts`: move/attack orders, movement clamping and projected path preview.
- `src/combat.ts`: enemy targeting, melee attacks, cooldowns and victory/defeat.
- `src/turns.ts`: seeded initiative, active unit, movement/action reset and end turn.
- `src/camera.ts`: top-down rig, human controller and unit projection for selection.
- `src/hudModel.ts`: reusable HUD data, reset and projected unit rows.

In `src/party.ts`, `Unit` composes CharacterActor's bundle contract with
the engine's CharacterPawn movement components. Each unit is possessed by an
AIController; command requests use `simpleMoveTo`/`orderMove` and `stepMoves`.
No manual AI walking input competes with an active command.

`createSelection` holds the party. The guest uses `hitUnderCursor` for clicks,
`screenRay` + `rayToGround` for destinations, `Selection.box` + `worldToScreen`
for drag selection, and projected visible candidates for double-click selection.
The camera uses `createTopDownCamera`; the human controller stores its pose and
selection, and never possesses a unit. The host never declares a player camera.

Change `rules` in `src/party.ts` for movement allowance, melee reach, damage, cooldown and formation
spacing. Real time permits simultaneous orders; turn mode gates commands and
combat to a seeded initiative slot, counts actual movement, clamps orders using
`previewPath`, and allows one melee action. `beginTurn` cancels old orders.

Place floors and cover with visible MeshActors in `src/level.json`; mirror every
cover collider in a NavigationModifier. Keep the navigation footprint inside
the floor. Add content through existing actors before inventing new systems.

Change personal characters through `src/cast.json` (three or four entries). Keep
`char.hero.*` ids and the host's package detection/sample fallback. No package
binaries belong in git. The host loads all party members rather than presenting
a single-hero selector. The HUD uses initials until a game supplies portraits.

The title Play button uses `onStart`/`startGame`. Capture/playtest can call
`window.__gameable.startGame({ reason: 'capture' })`; no pointer lock is requested.
Use the same guest for direct and wasm modes. Tests in `tests/` boot the guest
with a flat-floor physics mock; browser testing is needed for final visuals,
actual collision avoidance and personal character rendering.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
