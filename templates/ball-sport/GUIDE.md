# The ball-sport template: the guide for the agent

Read `docs/kit/GUIDE.md` first for engine standards. The README beside this file
says how to run the game. This guide says what to change.

## When a brief routes here

A ball, two teams or opposing sides, a goal or court, scoring and a clock.
Lantern Court demonstrates original 3v3 street football. Basketball, volleyball,
tennis, dodgeball, baseball, disc sports and car soccer route to this family
as adaptations, with their additional rules called out in the manifest.

## What it carries ready-made

- One human, two AI teammates and three opponents; defender, support and striker
  roles in a data table, with AIController navigation.
- Physics ball, pick-up, dribble, directional passes, charged shots and tackles.
- Goal and boundary triggers, kickoff resets, two halves, optional sudden death,
  full-time outcomes and R to restart a finished match.
- Broadcast ball tracking and C for follow view; Tab switches to the teammate
  nearest the ball. Score, half clock, shot meter, possession and GOAL banner.
- The base's page, assets, direct/wasm bridge, XR, badge and start contract.

## The one rule

**Place things in `src/level.json`; tune the match in `src/game.ts`.**
The file table and engine-piece table in AGENTS.md name each module's responsibility.
Keep all owner changes in `src/possession.ts`.

## What a game customises

Change `halfSeconds`, `kickoffSeconds`, `tieBreak` in the game rules. A goal
briefly freezes athletes and awards kickoff to the conceding team; the half's
running clock continues. The second half gives the visitors kickoff. There is
no side swap, offside, foul system or keeper hand catch in this street game.
The default full-time tie is a draw; `tieBreak: true` waits for the next goal.

For basketball, raise/reshape the goal trigger into a hoop, require downward
crossing in rules, add 2/3-point zones, rebounds, a shot clock and bounces.
For volleyball, replace possession with serve/rally contacts, add net and ground
faults, count touches and use lifted ball impulses. For dodgeball, replace goal
triggers with hit/catch and elimination rules, add safe spawns, and change ball
speed/mass. Each needs explicit tests; changing the title alone does not add a sport.
For car soccer, replace athletes with WheeledVehicle, use vehicleMovement and
bindVehicleInput; the demo does not already simulate vehicles.

## In a headset and in a room

The inherited third-person XR host offers the athlete's shoulder view and a
table view. Desktop uses the broadcast camera first. The shipping game is solo;
a room implementation must route additional seats through GameMode login and
replace the corresponding AI controller rather than spawning duplicate athletes.

## Starting play

The page uses `onStart` and `startGame({ reason: 'player' })`; the mode waits
for `ctx.started`. Pointer lock is optional and disabled for this broadcast
court. Capture/playtest can use the same start contract. No save is retained
between visits.

The engine owns page boot, sandbox selection, start, readiness and failure handling through
`gameable/game-host`. `src/main.ts` calls `runHost`; extend `GameInstance` in
`src/instance.ts` for this template's modules, scene, HUD and view choices.
