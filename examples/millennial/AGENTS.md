# AGENTS.md

## What this is

Millennial: a complete third-person office day with seven studio characters (see README.md), and the first draft of
the social template (see GUIDE.md). You are here to change it, not to finish it.

## Where to change what

| File | What lives there |
| --- | --- |
| `src/day/script.json` | What people say, the choices, their conditions and effects |
| `src/day/day.ts` | The scenes: who walks where, what starts a conversation, timers, endings, saves |
| `src/day/rules.ts` | The day's state, conditions, effects, the notebook, the endings |
| `src/day/plan.json` | The place: walls, doors, furniture, routes, zones, things to use |
| `src/game.ts` | The game in the sandbox: the walkers and the HUD model |
| `src/main.ts`, `src/host/*` | The page: loading, the office's drawing, the screen, voices, director, sounds |

After changing a line's words in `script.json`, run `node scripts/lines.mjs` and have the line tool record it again:
a line is never played without its own face frames.

## Hard rules

1. **Everything `src/game.ts` imports runs inside the wasm guest** (`src/day/*`, `src/cast.ts`): no DOM, no `fetch`, no
   time, no `Math.random()`. The page (`src/main.ts`, `src/host/*`) owns the screen, the sound and the characters.
2. **Never edit `packages/*` or anything under `node_modules/@gameable/`.** A missing engine feature is reported,
   not worked round.
3. **Never edit a file inside a character's package** (`public/characters/`): the engine checks every file's
   fingerprint. The packages and the recorded lines are not committed.
4. **Never put a character's numbers in code**: framings from `entry.measures`, the head from `jointOf`.
5. **Import `three/webgpu`, never bare `three`.**
6. **Run `npm run check` at the repository's root before committing.**
