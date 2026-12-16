# The platformer template: guide for the agent

## When a brief routes here

Use for third-person jumping challenges, floating islands, star hunts and timed
obstacle courses. This is single-player, with keyboard, gamepad and touch controls.

## Ready to play

A castable character on a collision-aware third-person camera can double jump,
air dash, wall slide and wall jump. The engine handles coyote time and buffered
jumps. The course includes moving and rotating platforms, a jump pad, four stars,
a checkpoint, a kill volume and a finish flag. The HUD gives controls and progress.

## Customize

Place the course in `src/level.json`. Tune speed, jump and camera in `src/game.ts`;
tune reusable abilities and finish rules in `src/course.ts`. Change star rewards
or the rotating platform composition in `src/actors/course.ts`. Update HUD copy in
`src/hud.ts` when controls change. Keep `char.hero` in `src/assets.json` for casting.
README lists the files and commands. Keep checkpoint centres above their floors.

## Controls

WASD/arrows and mouse; Space twice or beside a wall; Q air dash; R retry. Gamepad:
sticks, A jump, B dash, Y retry. Touch: sticks and Jump/Dash/Retry. The clock starts
with Play, continues through falls and stops at the flag with all stars collected.
Retry keeps the session best, restores stars and clears the checkpoint.

## Starting play and views

The inherited page uses onStart/startGame and gates guest play with ctx.started.
The host retains the base's headset shoulder view and phone table view. Capture
keeps pointer lock optional. Direct and wasm modes share all game rules.

## Limits

No combat, dialogue, multiplayer or persistent best times. Layout and abilities
are ready; Gizmo should add course content rather than replace the controller.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
