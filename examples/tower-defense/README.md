# Tower defense

A fixed-camera script game demonstrating the public `gameable` navigation and
AI APIs. Arrow keys move the build cursor one 0.5 m cell per press; Space places
a tower. Defend ten lives against creeps arriving every 1.2 seconds.

The flat navigation grid contains three rocks. Forty pooled creeps share one
flow field towards the base. Up to 24 towers reshape the route; a placement
that closes it is rolled back. Towers share one behaviour tree, choosing the
nearest creep within four metres and dealing one damage every 0.6 seconds.
Creeps have three health. Kills earn score; reaching the base costs a life.

The copied CC0 cube and sphere placeholders use the template's Gameable colours.
There are no physics bodies, browser dependencies or random choices in game logic.

Check it from the repository root (it is not a workspace package, like
`examples/race-modular`):

```sh
npx vitest run examples/tower-defense
npx tsc -p examples/tower-defense --noEmit
```

To play it, scaffold a game from `templates/top-down` (the same shape) and copy
this example's `src/`, `public/` and `settings.json` over it.

Edit `src/game.ts` for gameplay and `settings.json` for world settings. The
headless tests drive the same guest runtime through the mock host and compare
per-frame Transform hashes. Named exports expose pooled ids and state for tests.
