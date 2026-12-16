# Gameable VR room

A life-size room with your character: teleport, grab and throw props, press a button to launch
a prop, and pull a lever to open a door. A floating menu restarts the room or leaves VR.
A laptop plays in first person; a supported phone offers View in your room.

Run `npm run dev` (port 5198). Build with `npm run build`; `npm test` runs the headless rules.
Pass `?visit=/published/lookup.json` or `?character=/characters/name/character.json` to cast
your own character. `level` selects a lighter package; the existing sample rig is the fallback.

| Device  | Controls                                                                                                                                                                |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Headset | Left stick forward: aim arc; release: teleport. Right stick: snap turn. Either grip: grab, release: throw. Trigger: press. Grip and pull: lever. A/X: menu; B/Y: leave. |
| Laptop  | WASD, mouse look (drag unlocked), E use, hold G grab/release throw, R restart.                                                                                          |
| Gamepad | Left stick move, right stick look, A use, LT grab/release, Y restart.                                                                                                   |
| Phone   | Sticks move/look, USE/GRAB. View in your room: tap floor to place, tap switches; two fingers resize/turn.                                                               |

Edit `src/game.ts` for rules, `src/level.json` for placements, and `src/actors/Room.ts` for
composed actors. `src/main.ts` calls `runHost`; `src/instance.ts` loads/casts the character for both sandbox modes;
`src/xr.ts` wires the engine's reusable arc and grips to host physics. `visit.ts` preserves the
publish lookup contract. `index.html`/`style.css` contain the help and controls. Tests live in
`tests/room.test.ts`.

The walkable floor and furniture clearance must match any room edits. No headset is needed
for unit tests. Real headset comfort, controller poses and phone placement still need device
playtesting. This starter supports one room and one player, with no climbing or finger tracking.

The engine owns page boot, sandbox selection, start, readiness and failure handling through
`gameable/game-host`. `src/main.ts` calls `runHost`; extend `GameInstance` in
`src/instance.ts` for this template's modules, scene, HUD and view choices.
