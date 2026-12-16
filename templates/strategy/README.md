# Gameable party strategy template

Command a party of three or four personal characters from a top-down camera.
All units have AIControllers; the human PlayerController owns the camera and
selection. The sample arena runs in real time, with optional initiative turns.

```sh
npm run dev          # http://localhost:5194
npm test
npm run build        # compile guest, then build the host page
```

Click a unit to select, Shift-click to add, drag a selection box, or double-click
a party member to select every visible party member. Click a portrait to select.
Left or right click ground with a selection to move in formation; either button
on an enemy orders a melee attack. Hover ground to see the route and destination.
WASD/arrows pan, Q/E rotate, wheel zooms, middle drag pans, Escape clears selection.

On touch, select portraits and tap ground/enemies to order; drag pans and pinch
zooms. On gamepad, left stick pans, right stick moves the visible cursor, A selects
or orders, X orders, LB adds, triggers zoom, B clears and Menu ends a turn.
Controls also appear in the HUD. The cursor is never locked.

Enable **Turn mode** in the HUD or set `turnBased: true` in `settings.json`.
Seeded initiative includes both sides, with one unit active at a time. Each turn
has six metres of movement and one melee action. The pink preview marker marks
the movement budget; long moves stop there. Space or End Turn advances a party
turn. Enemies finish their own turns. Switching modes cancels pending orders.

## Files to change

- `src/game.ts`: game definition, initialization and system order.
- `src/party.ts`: units, cast spawning, shared state, selection and tuning in `rules`.
- `src/pointer.ts`: hover, click/Shift/box/double-click selection, touch and gamepad cursor.
- `src/orders.ts`: move/attack orders, movement clamping and path preview.
- `src/combat.ts`: enemy targeting, melee attacks, cooldowns and victory/defeat.
- `src/turns.ts`: seeded initiative, active unit, movement/action reset and end turn.
- `src/camera.ts`: top-down rig, human controller and selection projection.
- `src/hudModel.ts`: reusable HUD data, reset and projected unit rows.
- `src/level.json`: visible floor/cover, colliders and matching navigation modifiers.
- `src/cast.json`: three or four personal characters and package folders under
  `public/characters/`; missing packages use the engine sample character.
- `settings.json`: default turn mode.
- `src/main.ts`: runHost configuration; `src/instance.ts`: page choices and character bridge; `src/hostAssets.ts`: manifest. No player camera override.
- `src/ui.ts`, `src/style.css`: portraits, projected rings, route, controls and settings.
- `src/assets.json`: mesh and character id inventory; keep ids aligned with the cast. The host resolves character packages or the sample fallback.
- `public/*.gltf`: two existing repository mesh assets, reused here.
- `tests/`: headless guest driven through keyboard, pointer, touch and gamepad input.

Every floor and cover mesh names a manifest asset. Keep navigation modifiers
aligned with colliders when editing the arena. Enemy units use the sample rig;
replace `char.soldier` in the host manifest to use your own enemy character.

This starter has one arena and melee combat. It has no spells, inventory,
campaign, multiplayer or XR host integration. Portraits show character initials.
Reload to restart after victory or defeat. Rendering still needs a browser
playtest; headless tests verify rules without rendering character packages.

For desktop/phone screenshots, start the dev server and run `node scripts/record.mjs` in an environment with Playwright and its browser dependencies. `PLAYWRIGHT_CHROMIUM_EXECUTABLE` can select an installed Chromium. Captures go under `build/`.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
