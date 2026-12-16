# VR room guide

Use this starter for a single-floor, life-size interactive room with one cast character.
It starts with teleport locomotion, snap turns, two-controller props, a big spring button,
a lever-linked sliding door and a floating restart/leave menu. Desktop uses a first-person
capsule and mouse; phones can place the room through the engine's room view.

Change placements in `src/level.json`, preserving the first character and prop names.
Change button effects, greeting and restart in `src/game.ts`. The engine's Lever supplies
switch events and timed reset; SlidingDoor reads the lever's named signal. Do not replace
them with local door animation. `src/actors/Room.ts` composes their visual variations.

The instance (`src/instance.ts`) casts a person's character using the visit export contract:
`?visit=/published/lookup.json` or `?character=/characters/name/character.json`;
`level` supplies a lighter package. Without a package, the existing sample rig is used.
No binary assets are added. The authored starter room is intentionally independent of a
published Visit place, quest or conversation relay.

Controls are listed on the page and in the headset caption. Play uses `onStart/startGame`;
capture starts without pointer lock. Physics props can be held with either controller;
release transfers the tracked velocity. Teleport previews mint for a valid landing and
pink otherwise, and only commits on stick release. The floor bounds and furniture clearance
live in `src/xr.ts`; keep these aligned with geometry when editing the room.

Limits: one authored flat floor, separate props per hand, no multiplayer, no finger tracking,
no climbing and no generic-player host parity. Phone AR placement requires a secure origin
and a supported browser. Validate with `npm test`, the guest build and app typechecking.

The engine owns page boot, sandbox selection, start, readiness and failure handling through
`gameable/game-host`. `src/main.ts` calls `runHost`; extend `GameInstance` in
`src/instance.ts` for this template's modules, scene, HUD and view choices.
