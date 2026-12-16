# Race

## What

A twelve-player obstacle race across a 74 m course above a void: gap jumps,
a spinning sweeper, two moving platforms, side pushers and a finish line.
Published Gameable characters, predicted walking and the room badge are included. Paste a published link in **Your character** or use `?look=`.

## When to use

Start here for a Fall Guys-style multiplayer round. Change course.ts first.

## Install

```sh
npm create gameable my-race -- --template race
cd my-race
npm install
npm run build:guest
npm run dev
```

## Minimal example

Open http://localhost:5199 for Play Solo and mark yourself ready.
For friends run `npx gameable serve --direct` and open
`http://localhost:5199/?room=new&rooms=http://localhost:8790`.
Once everyone is ready, racers load (up to 20 seconds), then a 1.5-second round card
and a three-second countdown lead into the race.
WASD walks at 4 m/s; Space jumps. Falling returns you to your last checkpoint.

## API

- `src/course.ts`: dimensions, spawn rows, checkpoint thresholds and tuning.
- `src/course.ts` mover options: deterministic poses, supported platform carry and knockback.
- `src/modules.ts`: configured SDK modules for round flow, placing, falls and walking.
- `createMatchHudModule`: phase, countdown, timer, results by player name and sounds.
- `src/main.ts`: packaged `runSessions` menu and session lifecycle.
- `src/instance.ts`, `session.ts`, `solo.ts`: race choices, presentation and rooms.

A scripted live player uses the existing exported test client:

```sh
node bot/race-bot.mjs ws://localhost:8790 ROOMCODE "https://your-published-look-link"
```

The optional look is passed as a room join look. The bot sends the required
origin header, steers toward the centre and jumps before the course's gap edges.

## Gotchas

Kinematic transform commands are discrete poses, not swept Jolt moves.
The character step does not add platform ground velocity, so this kit carries
supported feet explicitly and overrides walking briefly for obstacle knockback.
The tests check those game commands, not physical integration in Jolt.

The round ends when connected racers finish, 90 seconds after the first finish,
or at three minutes. Results last eight seconds before returning to the ready lobby.
Simultaneous finishes break ties by seat. Joins after loading spectate until the next round.
Play Solo allows one ready racer; online rooms require at least two.
The bot is intentionally simple and retries from checkpoints after falling;
completion against a live room still needs verification.

## Engine pieces

- `createMatchModule`: ready lobby, loading, countdown, race deadlines, results and new rounds.
- `createCheckpointModule`: course checkpoints, fall recovery and start resets.
- `createPlacingModule`: finish bounds, seat-order ties and frozen finishers.
- `createMatchHudModule`: private sound history, roster and race HUD publication.
- `createMoverModule`: course colliders, deterministic obstacles, platform carry and knockback.
- `createWalkJumpModule`: third-person walking, jumping and predicted player bodies.

The template uses these SDK modules with capsule and course prefabs; it currently
uses no premade actors. The page keeps character selection, rooms, scenery and HUD rendering.
Extend these; do not write your own checkpoints, places or round flow.
