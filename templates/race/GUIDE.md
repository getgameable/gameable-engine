# Race template guide

Read `docs/kit/GUIDE.md` for the shared game standards. Change `src/course.ts`
for the layout and `src/modules.ts` for the SDK race modules; keep guest rules
in `src/game.ts`.

The engine owns repeatable page sessions through `runSessions` from
`gameable/game-host`. `src/main.ts` selects the menu hook; `src/instance.ts`
keeps the race's room choices, prediction, scenery and HUD wiring. Register
session resources with `GameInstance.use()` and call `leave()` to return to
the menu. Cleanup completes before rejoining or opening another session.
Do not copy engine boot, sandbox creation or page failure handlers.

Keep `startMenu.ts`, character selection and the room controls as page UI.
Play uses `startGame` from `gameable/host`; capture starts skip pointer lock.
Build the wasm authority with `npm run build:guest` before Play Solo, including
when the page client uses direct mode.
