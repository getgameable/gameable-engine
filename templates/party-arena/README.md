# Lantern Shuffle

An original solo party arena for your characters. Five AI rivals join five short
rounds, alternating **Rim Rush** and **Quiet Lights**.

Click the canvas to Play. WASD moves, the mouse turns the camera, Space jumps,
F shoves or tags, E lights a lantern. R starts a fresh match from the final podium.
Capture can use window.__gameable.startGame() without pointer lock.

Rim Rush removes the outer tile ring after eight seconds and the inner ring after
sixteen. Falling eliminates you until the next round. Last survivor wins; at the
24-second timeout all survivors tie for first. Elimination placement earns
5/3/2/1/0/0 points. Quiet Lights secretly chooses one seeker; the runners share
three distinct lantern goals. Complete all three to win; tagging all runners or
timing out favors the seeker. Every winning teammate earns five points.

Between rounds, see all six scores. After five rounds the podium sorts total
points, breaking display ties by roster order. Roles are private to each player's
HUD, with no public team or opponent-role lane.

## Files

| File                                | Purpose                                                      |
| ----------------------------------- | ------------------------------------------------------------ |
| src/game.ts                         | Compose the real guest loop and restart                      |
| src/mode.ts                         | GameMode phase and round hooks                               |
| src/roster.ts                       | Participants, points and the future room seat mapping        |
| src/content.ts                      | Rotation, difficulty, goals, collapse and points data tables |
| src/arena.ts / src/level.json       | Physics tiles, fall volume and lantern actors                |
| src/rules.ts                        | Placement, goal validation, shove and tag                    |
| src/bots.ts                         | AIController decisions for both games                        |
| src/hud.ts                          | Private role and public round/score/podium model             |
| index.html / src/main.ts            | runHost configuration, page choices in src/instance.ts       |
| src/assets.json / src/hostAssets.ts | Manifest character IDs and packaged asset URLs               |
| tests/                              | Headless guest-loop and routing acceptance checks            |
| GUIDE.md / AGENTS.md                | Customization and composition rules                          |

## Verify

The package scripts provide dev, build:guest, build and test.

Bots are a template roster; GameMode registers only the local seat in solo.
No cross-visit save is needed for this short match. Rooms, voting, disguises,
weapon roles, sports rules and other cameras need adaptations; routing metadata
identifies the family, while the shipped game is third-person and solo.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
