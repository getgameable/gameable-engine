# The visit template: the guide for the agent

Read `docs/kit/GUIDE.md` first (the default standards and the rules); this page says what this template is for and
what it carries. The README beside this file says how to run it and what each file is.

## When a brief routes here

One character, a visitor without a body (chat, show) or a walker (hangout), talk, a place, a routine. The routing
questions are in `templates/ROUTING.md` (question 6: "otherwise, Visit").

## What it carries ready-made (the core's, on by default)

- The character as the studio exported it, in its place or the white world; the own idle and the life (it looks at
  the visitor by its Life setting); the light copy on phones (`rig.light`).
- Three modes: `chat`, `hangout`, `show`; the greeting; the floor tap and the thumb stick in hangout (the input
  package's touch); drag to orbit, pinch to zoom.
- The speech road: the relay with the character's native face frames, the microphone (press once), typed text.
- Loading by order, the wait (the studio stage's particles and ring, `src/wait/`) fed by real bytes; the drawing
  built before the first sight; the badge; the sound unlock.
- Publish's inputs (`visit.ts`): the studio fills them when a character is published.

## What a game customises

- `src/game.ts` only: the rules block (views, distances, the show routine, the life clips), reactions to words, a job
  for the character (a quest, a counter, a quiz).
- Moments (cutscenes): none by default; a game may name one in the rules when the core's cutscene player lands.

## In a headset and in a room

Life-size first: the character stands 1.8 m in front of you in its place (a soft floor under it when it has none),
or on your own floor in a phone's room with the place hidden and the character kept; table size second. The talk
button floats on the in-headset panel (Talk, then Stop); the brain is the published character's own, from the lookup. Change the
views in `src/xr.ts`, the `xr({ views })` line (the kit's guide, rule 12).

## What is not here

- Several characters, a world to walk with enemies, a round structure: route to another template.

## Starting play

A title or start screen registers its Play with `onStart` from `gameable/host` in
page code. Play calls `startGame({ reason: 'player' })`; gameplay starts only
through that contract. Guest latches accept the `start` event in `ctx.events`
or use the persistent `ctx.started`. The sandbox and playtest agent call
`window.__gameable.startGame({ reason: 'capture' })` or `{ reason: 'playtest' }`.
An `onStart(({ reason }) => ...)` callback must skip pointer lock for capture
and keep audio permission optional. See the engine recipe `start-a-game.md`.

The engine owns page boot through `runHost` from `gameable/game-host`. Keep page
choices in `src/instance.ts` (`VisitInstance`); keep gameplay in `src/game.ts`.
The same host runs `?thing=<same-origin splat>` with `game: false`: no character,
conversation, guest sandbox or host loop. Readiness and asset failure cards belong
to the engine on both paths. Do not copy host boot or failure handling into the game.
