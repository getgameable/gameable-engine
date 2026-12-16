# The action template: the guide for the agent

Read `docs/kit/GUIDE.md` first (the default standards and the rules); this page says what this template is for,
what it carries, and what the proof game inside it is. The README beside this file says how to run it and what each
file is; `AGENTS.md` the rules while editing.

## When a brief routes here

The player fights (hits, enemies, a boss, weapons, health), or chooses a hero from several. The routing questions
are in `templates/ROUTING.md` (question 2).

## What it carries ready-made

- **The selector as worked out on Hollow Reign**: the heroes in a row, every one on screen at full size when the
  screen is wide (the body framing from each hero's own measures; on a phone upright the hero in focus keeps its
  size), each on its turntable with the core's weighted curve (slow facing you, fast round the back), the own idle
  and the life on, one in focus, the camera gliding between them, a tap or Enter to choose, the chosen hero loaded
  first (the core's loading order).
- **The loading screen** fed by the core's real bytes; gone the moment the first hero stands.
- **The arrival**: a hero forms out of its own points (the studio's forming as a point hook).
- **A room with its physics**: meshes and static bodies in one file (the Drowned Gate: a flooded courtyard at night,
  the collapsed gatehouse, the broken walls, the arch, the toppled king, the facade with the broken doors); the
  walker never passes a wall.
- **The hero in play**: the core's standard locomotion set by speed, a jump, an attack with the shared pack's sword
  clip whose blow lands part way through the swing, a weapon hung on the hand by the core's `attach`.
- **The play camera** from the core's rule and the hero's measures: above and behind, the way ahead in frame.
- **Enemies**: rising at the fight's line, the chase, the strike on a cooldown; the sample character tinted until a
  game brings its own.
- **The hit hook**: every blow through `applyHit`: the damage, then the core's one command `character.hit` on the
  character's physics body (a flinch and back, or down and stays down; the core's `fell` event read); a character
  without a body (the sample character) is laid down by its turn, nothing more.
- **The moments**: `gate-cleared` when the fight is won, `level-end` through the doors; the page shows a card; a
  cutscene there only on request (`cutscene.play`), never by default.
- **The locomotion**: the core's locomotion group by the ground speed; the clips are locomotion packs supplied later
  (`locomotion: { set }` on the bridge), never picked from the shared library by the game; until then the package's
  own `idle` / `walk` / `run`. The attack clip named in the rules is the game's own choice.
- **The page**: the objective, the health bar, the enemies standing and fallen, the fell / won card with Again,
  the hint by screen, the badge; touch from the core (the left thumb walks, a tap attacks, a double tap jumps,
  a swipe moves the selector).

## What a game customises

- `src/cast.json`: the heroes and their packages.
- `src/level.json`: the route's PlayerStart, fight and exit triggers, soldier spawners, selector spacing and goal.
- `src/game.ts`'s rules: speeds, reach, damage, health, words and moments.
- `src/room.ts`: the room (or a studio place with its collider).
- The enemies' package and numbers; a boss as an actor with `'big'` blows.
- The cutscenes' prompts and clips.

## The proof: Hollow Reign's first room

Hollow Reign took 40,497 lines in its own repository. Its first room, the
Drowned Gate, with its hero selector, its walk, its first fight and its way through the doors, runs on this
template in 2,521 lines of source, template and game together (the room 259 of them, the cast 12, the game's rules
about 60: what a game writes on the template is about 330 lines). What the
template does not carry of the full game: the other four rooms, the enemy kinds' looks, the boss, the sounds made
in code, the heroes' four combat styles: each a game's own content on top of the same spine.

## In a headset and in a room

The table first: the heroes' row while choosing, then the room, small on a table 1.4 m ahead (3 % of its size);
life-size second. On a phone the same table on whatever you tap. Enter chooses the hero from inside the headset.
Change the views or the table's size in `src/xr.ts`, the `xr({ views, numbers })` lines (the kit's guide, rule 12).

## What is not here yet

- Locomotion clip packs (supplied later): the group plays the package's own three clips until they come.
- A cutscene at a moment: on request only.
- A boss, a second room, ranged attacks (a bow's shot): a game's own, on the recipes in `AGENTS.md`.

## Starting play

A title or start screen registers its Play with `onStart` from `gameable/host` in
page code. Play calls `startGame({ reason: 'player' })`; gameplay starts only
through that contract. Guest latches accept the `start` event in `ctx.events`
or use the persistent `ctx.started`. The sandbox and playtest agent call
`window.__gameable.startGame({ reason: 'capture' })` or `{ reason: 'playtest' }`.
An `onStart(({ reason }) => ...)` callback must skip pointer lock for capture
and keep audio permission optional. See the engine recipe `start-a-game.md`.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices in `src/instance.ts` (a `GameInstance` subclass), and keep asset configuration
in `src/hostAssets.ts` and `src/main.ts`. A game must not re-implement boot or error handling.
