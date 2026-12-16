# VR room instructions

Edit `src/game.ts` for room rules and `src/level.json` for placements. The first actor is the
person's cast character (`char.visit`, entity 1); keep it first. Read the root AGENTS.md.

`src/main.ts` calls the packaged host; `src/instance.ts` loads the person's published character through `visit.ts`.
`src/xr.ts` connects the reusable XR room controls to physics and sends discrete switch events.
`src/actors/Room.ts` composes the engine's box components and Lever; the door is SlidingDoor.
`src/levels/index.ts` validates the level. `src/style.css` and `index.html` hold the help and shell.

Keep game rules in the guest, hardware tracking in XR. Never add DOM, fetch, clocks or random
numbers to game code. No allocations in per-frame systems. Reset module state in init.
Use manifest string ids for assets, and SDK helpers for aiming and turning. Extend existing
premade actors before adding rules. New reusable locomotion or grab features belong in XR
with headless tests, not in this template. Follow STYLE.md for all surfaces.

Headset: life-size, left stick forward to aim, release to teleport, right stick snap turn,
either grip grabs, release throws, trigger presses, grip/pull lever opens door, A/X menu,
B/Y leave. Laptop: WASD, mouse look/drag, E use, G hold/release prop, R restart.
Gamepad: sticks move/look, A use, LT hold/release, Y restart. Phone: sticks and USE/GRAB;
View in your room places the room on a tapped floor, two fingers resize/turn, tap switches.

Change the walkable rectangle and clearance in `src/xr.ts` alongside room geometry. Teleport
must never accept a point inside furniture or a wall. Keep both hands exclusive per object.
Tests in `tests/room.test.ts` boot the real guest and drive switches through input/events.

The engine owns page boot, sandbox selection, start, readiness and failure handling through
`gameable/game-host`. `src/main.ts` calls `runHost`; extend `GameInstance` in
`src/instance.ts` for this template's modules, scene, HUD and view choices.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
